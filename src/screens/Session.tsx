import { useEffect, useRef, useState } from 'react';
import { getPattern, getWord, PATTERNS, WORDS } from '../lib/content';
import { allItems, allSessions, getMeta, getSettings, putSession, type ExerciseKind, type ItemState, type SessionRecord, type Settings } from '../lib/db';
import { formatDuration, sessionDay, shuffle } from '../lib/day';
import { applyReview, CUSTOM_MAX, reviewPools, type ReviewSource, blindTestItems, dueItems, dueTomorrowCount, ensureItem, isDurableEvidence, nextDueDate, saveBlindTest, getTodayPlan, markDayDone, markIntroduced, putItem, recordAttempt, scheduleFirstDay } from '../lib/srs';
import { backupToCloud, notifySessionDone, workerConfigured } from '../lib/api';
import { ensureDailyDrills, withTimeout } from '../lib/drills';
import { sfx } from '../lib/sfx';
import { getFocus, normalizeTag } from '../lib/weakness';
import { releaseMic } from '../lib/recorder';
import { stopSpeaking } from '../lib/voice';
import Bird from '../components/Bird';
import Icon from '../components/Icon';
import ScenarioPlay, { type ScenarioOutcome } from './ScenarioPlay';
import WriteStep, { type WriteMode } from './WriteStep';
import { CatchStep, IntroStep, PatternCardStep, PatternSceneStep, RecallStep, RecognizeStep, FixStep, UseStep, type StepResult } from './steps';
import {
  CollocationStep,
  ExplainStep,
  NaturalStep,
  OwnLifeStep,
  PatternErrorHuntStep,
  PatternGapStep,
  PatternShadowStep,
  PatternSituationStep,
  PatternTranslateStep,
  WordErrorHuntStep,
} from './drillSteps';

type Kind = 'quick' | 'deep' | 'extra' | 'review' | 'patterns' | 'writing';
const PRACTICE = new Set<Kind>(['review', 'patterns', 'writing']);

type StepType =
  | 'intro'
  | 'recognize'
  | 'recall'
  | 'catch'
  | 'use'
  | 'natural'
  | 'colloc'
  | 'errhunt'
  | 'ownlife'
  | 'explain'
  | 'blind'
  | 'fix'
  | 'p-scene'
  | 'p-card'
  | 'p-shadow'
  | 'p-situation'
  | 'p-gap'
  | 'p-translate'
  | 'p-error'
  | 'write'
  | 'scenario';

interface Step {
  t: StepType;
  id: string;
  id2?: string; // yazma: ikinci kelime
  mode?: WriteMode;
  variant?: number;
  review?: boolean; // vadesi gelen tekrar (FSRS güncellenir)
  retry?: number; // "öğrenene kadar" döngüsünde kaçıncı tekrar
  distractors?: string[];
}

/** Hangi adım hangi kanıt türüdür (basamak kuralları srs.ts'de) */
const LADDER: Partial<Record<StepType, ExerciseKind>> = {
  intro: 'say-word',
  recognize: 'recognize',
  natural: 'natural',
  colloc: 'collocation',
  recall: 'recall',
  catch: 'catch',
  use: 'use',
  errhunt: 'error-hunt',
  ownlife: 'own-life',
  explain: 'explain',
  write: 'write',
  'p-scene': 'recognize',
  'p-shadow': 'say-word',
  'p-situation': 'recall',
  'p-gap': 'catch',
  'p-translate': 'use',
  'p-error': 'use',
};

/** Yanlışta aynı oturumda farklı bir soruyla geri gelen adımlar */
const RETRYABLE = new Set<StepType>(['recall', 'use', 'errhunt', 'ownlife', 'p-situation', 'p-translate', 'p-gap']);
const MAX_RETRY = 2;
const PATTERN_STEPS = new Set<StepType>(['p-scene', 'p-card', 'p-shadow', 'p-situation', 'p-gap', 'p-translate', 'p-error']);

interface Built {
  steps: Step[];
  newIds: string[];
  patternId: string;
  domains: string[];
  todayIds: string[];
}

/** Öğenin basamağına ve deneme sayısına göre tekrar egzersizi: her seferinde başka bir yönden */
function reviewSteps(it: ItemState, ai: boolean, pool: (x: string) => string[]): Step[] {
  const n = it.attempts.length;
  const id = it.id;
  if (it.type === 'pattern') {
    if (it.rung <= 1) return [{ t: 'p-situation', id, variant: n, review: true }];
    if (it.rung === 2) return [{ t: 'p-gap', id, variant: n, review: true }];
    const rot: StepType[] = ['p-translate', 'p-error', 'p-situation', 'p-gap'];
    return [{ t: rot[n % rot.length], id, variant: n, review: true }];
  }
  // Takılan basamağın eksik kanıtı önce, ardından seçeneksiz sesli geri çağırma
  if (it.rung === 0) return [{ t: 'recognize', id, variant: n, distractors: pool(id) }, { t: 'recall', id, variant: n, review: true }];
  if (it.rung === 1) return [{ t: 'recall', id, variant: n, review: true }];
  if (it.rung === 2) return [{ t: 'catch', id, variant: n, distractors: pool(id) }, { t: 'use', id, variant: n, review: true }];
  const spoken: StepType[] = ai ? ['recall', 'errhunt', 'ownlife', 'use', 'explain'] : ['recall', 'errhunt', 'use'];
  return [{ t: spoken[n % spoken.length], id, variant: n, review: true }];
}

/** Kelime tekrarı: seçilen kelimeler üç turda, her tur başka bir yönden */
async function buildReview(source: ReviewSource): Promise<Built> {
  const ai = await workerConfigured();
  const pools = await reviewPools();
  const vocab = pools.due.filter((id) => id.startsWith('voc-')).slice(0, 8);
  const ids = pools[source].filter((id) => !id.startsWith('voc-')).slice(0, source === 'custom' ? CUSTOM_MAX.word : 10);
  const dueSet = new Set(pools.due);
  await withTimeout(ensureDailyDrills(ids, null), 6000);
  const pool = (exclude: string) => shuffle(WORDS.map((w) => w.id)).filter((x) => x !== exclude).slice(0, 6);
  const n = async (id: string) => (await ensureItem(id, 'word')).attempts.length;
  const steps: Step[] = [];
  // Hiç görmediğin kelime (Kütüphaneden seçtiysen): önce tanıt ve tanı
  const unseen: string[] = [];
  for (const id of ids) {
    const it = await ensureItem(id, 'word');
    if (!it.card && it.attempts.length === 0) unseen.push(id);
  }
  for (const id of unseen) {
    steps.push({ t: 'intro', id });
    steps.push({ t: 'recognize', id, distractors: pool(id) });
  }
  // Tur 1: Türkçeden söyle (vadesi gelenler burada tekrar takvimini günceller)
  for (const id of shuffle(ids)) steps.push({ t: 'recall', id, variant: await n(id), review: dueSet.has(id) });
  // Tur 2: tanıma ve dinleme yönü
  const r2: StepType[] = ['natural', 'colloc', 'catch', 'recognize'];
  for (const [i, id] of shuffle(ids).entries()) steps.push({ t: r2[(i + (await n(id))) % r2.length], id, variant: (await n(id)) + 1, distractors: pool(id) });
  // Tur 3: üretim yönü
  const r3: StepType[] = ai ? ['use', 'errhunt', 'ownlife', 'explain'] : ['use', 'errhunt'];
  for (const [i, id] of shuffle(ids).entries()) steps.push({ t: r3[(i + (await n(id))) % r3.length], id, variant: (await n(id)) + 2 });
  if (source === 'due') vocab.forEach((id) => steps.push({ t: 'fix', id }));
  return { steps, newIds: unseen, patternId: '', domains: [], todayIds: [] };
}

/** Kalıp tekrarı: en fazla 5 kalıp, her biri dört farklı yönden */
async function buildPatternReview(source: ReviewSource): Promise<Built> {
  const pools = await reviewPools('pattern');
  const ids = pools[source].slice(0, source === 'custom' ? CUSTOM_MAX.pattern : 5);
  const dueSet = new Set(pools.due);
  const n = async (id: string) => (await ensureItem(id, 'pattern')).attempts.length;
  const steps: Step[] = [];
  // Hiç görmediğin kalıp: önce kart ve dinle-tekrar et
  const unseen: string[] = [];
  for (const id of ids) {
    const it = await ensureItem(id, 'pattern');
    if (!it.card && it.attempts.length === 0) unseen.push(id);
  }
  for (const id of unseen) {
    steps.push({ t: 'p-card', id });
    steps.push({ t: 'p-shadow', id });
  }
  // Tur 1: kalıbı hatırla — Türkçe durumda kur (vadesi gelenler takvimi burada günceller)
  for (const id of shuffle(ids)) steps.push({ t: 'p-situation', id, variant: await n(id), review: dueSet.has(id) });
  // Tur 2: dinle ve tekrar et ya da diyalogda cevap ver
  for (const [i, id] of shuffle(ids).entries()) steps.push({ t: (i + (await n(id))) % 2 ? 'p-shadow' : 'p-gap', id, variant: (await n(id)) + 1 });
  // Tur 3: Türkçeden çevir
  for (const id of shuffle(ids)) steps.push({ t: 'p-translate', id, variant: await n(id) });
  // Tur 4: Türk konuşucu hatasını düzelt ya da başka bir durumda kur
  for (const [i, id] of shuffle(ids).entries()) steps.push({ t: (i + (await n(id))) % 2 ? 'p-situation' : 'p-error', id, variant: (await n(id)) + 2 });
  return { steps, newIds: unseen, patternId: '', domains: [], todayIds: [] };
}

/** Cümle kurma (yazarak): öğrendiğin 6 kelime; serbest, durumlu ve iki kelimeli görevler */
async function buildWriting(): Promise<Built> {
  const pools = await reviewPools();
  const order = [...new Set([...pools.weak, ...pools.due, ...pools.mixed])].filter((id) => !id.startsWith('voc-'));
  const ids = order.slice(0, 6);
  await withTimeout(ensureDailyDrills(ids, null), 5000);
  const modes: WriteMode[] = ['free', 'situation', 'pair'];
  const steps: Step[] = shuffle(ids).map((id, i) => {
    const mode = modes[i % modes.length];
    // İkinci kelime: önce seçilmemiş öğrenilmiş kelimeler, yoksa listedeki başka biri
    const partner = mode === 'pair' ? (order.find((x) => !ids.includes(x)) ?? ids.find((x) => x !== id)) : undefined;
    return { t: 'write' as const, id, id2: mode === 'pair' && partner ? partner : undefined, mode: mode === 'pair' && !partner ? 'free' : mode, variant: i };
  });
  return { steps, newIds: [], patternId: '', domains: [], todayIds: [] };
}

async function buildSession(kind: Kind, source: ReviewSource = 'due'): Promise<Built> {
  if (kind === 'writing') return buildWriting();
  if (kind === 'review') return buildReview(source);
  if (kind === 'patterns') return buildPatternReview(source);
  const plan = await getTodayPlan();
  const deep = kind === 'deep';
  const ai = await workerConfigured();
  const remaining = plan.newIds.filter((id) => !plan.introduced.includes(id));
  const newIds = remaining.slice(0, deep ? 10 : 4);
  const due = await dueItems();
  // Zayıf yön: zayıf alanın kelimeleri, telaffuzda zorlandığın kelimeler ve zayıf türdeki düzeltme kartları önce
  const focus = await getFocus();
  const pronWords = new Set(Object.keys((await getMeta('pronIssues')) ?? {}).map((w) => w.toLowerCase()));
  const wordPrio = (i: ItemState) => {
    const w = getWord(i.id);
    return (focus.domain && w?.domains.includes(focus.domain) ? 1 : 0) + (w && pronWords.has(w.text.toLowerCase()) ? 1 : 0);
  };
  const reviews = due
    .filter((i) => i.type === 'word')
    .map((i, k) => ({ i, k }))
    .sort((a, b) => wordPrio(b.i) - wordPrio(a.i) || a.k - b.k)
    .map((x) => x.i)
    .slice(0, deep ? 6 : 3);
  const patternReviews = due.filter((i) => i.type === 'pattern').slice(0, deep ? 2 : 1);
  const weakTag = (i: ItemState) => (focus.tags.includes(normalizeTag(i.error?.tag, i.error?.kind ?? '', i.error?.whyTr)) ? 1 : 0);
  const fixes = due
    .filter((i) => i.type === 'error' && i.error && i.error.kind !== 'vocab')
    .map((i, k) => ({ i, k }))
    .sort((a, b) => weakTag(b.i) - weakTag(a.i) || a.k - b.k)
    .map((x) => x.i)
    .slice(0, deep ? 3 : 2);

  // Günün taze alıştırmaları (yapay zekâ); en fazla 6 sn bekle, gerisi temel setten
  await withTimeout(ensureDailyDrills([...newIds, ...reviews.map((r) => r.id)], plan.patternId), 6000);

  const pool = (exclude: string) => {
    const same = plan.newIds.filter((x) => x !== exclude);
    const extra = shuffle(WORDS.map((w) => w.id)).filter((x) => x !== exclude && !same.includes(x));
    return shuffle([...same, ...extra.slice(0, 4)]);
  };

  const steps: Step[] = [];
  // 1. Isınma: vadesi gelen kelime ve kalıplar, her biri farklı bir yönden
  for (const r of reviews) steps.push(...reviewSteps(r, ai, pool));
  for (const r of patternReviews) steps.push(...reviewSteps(r, ai, pool));
  // Haftalık habersiz test (haftada bir, ipucusuz)
  const blind = kind === 'extra' ? [] : await blindTestItems();
  const reviewIds = new Set(reviews.map((r) => r.id));
  blind.filter((b) => !reviewIds.has(b.id)).forEach((b) => steps.push({ t: 'blind', id: b.id }));
  // Geçmiş senaryolardaki hatalar
  fixes.forEach((f) => steps.push({ t: 'fix', id: f.id }));
  // Kesit ve sohbetlerden eklenen kendi kelimelerin (kelime kartı)
  due
    .filter((i) => i.error?.kind === 'vocab')
    .slice(0, deep ? 4 : 2)
    .forEach((f) => steps.push({ t: 'fix', id: f.id }));

  // 2. Günün kalıbı: sahne → kart → dinle-tekrar et → durumlarda kur (değerlendirmeli) → diyalog, çeviri, hata avı
  const p = getPattern(plan.patternId)!;
  const sessionsToday = (await allSessions()).filter((s) => s.day === plan.day).length;
  if (sessionsToday === 0 || deep) {
    const others = shuffle([...new Set(PATTERNS.filter((x) => x.function !== p.function).map((x) => x.function))]);
    steps.push({ t: 'p-scene', id: p.id, distractors: others });
    steps.push({ t: 'p-card', id: p.id });
    steps.push({ t: 'p-shadow', id: p.id });
  }
  steps.push({ t: 'p-situation', id: p.id, variant: sessionsToday });
  if (deep) {
    steps.push({ t: 'p-gap', id: p.id, variant: 0 });
    steps.push({ t: 'p-translate', id: p.id, variant: 0 });
    steps.push({ t: 'p-situation', id: p.id, variant: sessionsToday + 1 });
    steps.push({ t: 'p-error', id: p.id, variant: 0 });
  }

  // 3. Yeni kelimeler, turlar halinde ve karışık sırayla:
  //    A tanıt (+ sen söyle) ve tanı → B Türkçeden söyle → C doğal mı / eşdizim / hızlıda yakala
  //    → D (derin) kullan / hata avı / kendi hayatından / söylemeden anlat
  for (const id of newIds) {
    steps.push({ t: 'intro', id });
    steps.push({ t: 'recognize', id, distractors: pool(id) });
  }
  shuffle(newIds).forEach((id) => steps.push({ t: 'recall', id, variant: 0 }));
  const roundC: StepType[] = ['natural', 'colloc', 'catch'];
  shuffle(newIds).forEach((id, i) => steps.push({ t: roundC[i % roundC.length], id, variant: 0, distractors: pool(id) }));
  if (deep) {
    const roundD: StepType[] = ai ? ['use', 'errhunt', 'ownlife', 'explain'] : ['use', 'errhunt'];
    shuffle(newIds).forEach((id, i) => steps.push({ t: roundD[i % roundD.length], id, variant: 1 }));
  }

  // Ekstra pratik ve yeni öğe kalmadıysa: bugünün kelimelerini başka yönlerden
  if (newIds.length === 0 && kind === 'extra') {
    const rot: StepType[] = ai ? ['recall', 'ownlife', 'errhunt', 'explain', 'natural', 'colloc'] : ['recall', 'errhunt', 'natural', 'colloc'];
    shuffle(plan.introduced)
      .slice(0, 8)
      .forEach((id, i) => steps.push({ t: rot[i % rot.length], id, variant: 2 + i, distractors: pool(id) }));
  }

  // 4. Senaryo: bugünün kelimeleriyle aynı alandan
  steps.push({ t: 'scenario', id: 'scenario' });
  const domains = [...new Set(plan.newIds.flatMap((id) => getWord(id)?.domains ?? []))];
  return { steps, newIds, patternId: p.id, domains, todayIds: plan.newIds };
}

interface Stats {
  speakingMs: number;
  recallCorrect: number;
  recallTotal: number;
  rungUps: number;
  helpUsed: number;
  answered: number;
  reviewed: number;
  firstRecall: Record<string, boolean>; // yeni öğe → ilk denemede yardımsız hatırladı mı
  retried: Set<string>; // oturumda tekrar edilmesi gereken öğeler
  mastered: Set<string>; // tekrarlardan sonra sonunda doğru söylenenler
  patternUsed: boolean;
  scenario: ScenarioOutcome | null;
  blindTotal: number;
  blindCorrect: number;
  skipped: number;
  writeErrors: number;
}

export default function Session({ kind, source, onExit }: { kind: Kind; source?: ReviewSource; onExit: () => void }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [built, setBuilt] = useState<Built | null>(null);
  const [steps, setSteps] = useState<Step[]>([]);
  const [index, setIndex] = useState(0);
  const [report, setReport] = useState<{ lines: string[]; talk: string; recall: string; up: number } | null>(null);
  const stats = useRef<Stats>({
    speakingMs: 0,
    recallCorrect: 0,
    recallTotal: 0,
    rungUps: 0,
    helpUsed: 0,
    answered: 0,
    reviewed: 0,
    firstRecall: {},
    retried: new Set(),
    mastered: new Set(),
    patternUsed: false,
    scenario: null,
    blindTotal: 0,
    blindCorrect: 0,
    skipped: 0,
    writeErrors: 0,
  });
  const items = useRef(new Map<string, ItemState>());
  const retries = useRef(new Map<string, number>());
  const startedAt = useRef(new Date().toISOString());

  // Oturumdan çıkınca mikrofonu kapat
  useEffect(() => () => releaseMic(), []);

  useEffect(() => {
    void (async () => {
      setSettings(await getSettings());
      const b = await buildSession(kind, source);
      setBuilt(b);
      setSteps(b.steps);
    })();
  }, [kind, source]);

  if (!settings || !built)
    return (
      <main className="session" style={{ justifyContent: 'center', alignItems: 'center' }}>
        <Bird mood="think" size={120} say="Hazırlıyorum…" side="below" />
      </main>
    );

  const step = steps[index];
  if (!step)
    return (
      <main className="session" style={{ justifyContent: 'center' }}>
        <Bird mood="think" size={100} say="Önce birkaç kelime öğren!" side="below" />
        <p className="muted center">Bu etkinlik öğrendiğin kelimelerle çalışır. Önce bir günlük oturum yap.</p>
        <div className="footer">
          <button className="primary" onClick={onExit}>
            Geri
          </button>
        </div>
      </main>
    );

  async function item(id: string, type: ItemState['type']) {
    const cached = items.current.get(id);
    if (cached) return cached;
    const it = await ensureItem(id, type);
    items.current.set(id, it);
    return it;
  }

  async function record(id: string, type: ItemState['type'], kindOf: ExerciseKind, r: StepResult) {
    const it = await item(id, type);
    if (recordAttempt(it, { kind: kindOf, correct: !!r.correct, helped: !!r.helped })) stats.current.rungUps++;
    stats.current.answered++;
    if (r.helped) stats.current.helpUsed++;
  }

  /** "Öğrenene kadar": yanlışta aynı öğe birkaç adım sonra farklı bir soruyla geri gelir */
  function scheduleRetry(st: Step) {
    const key = `${st.t}:${st.id}`;
    const n = retries.current.get(key) ?? 0;
    if (n >= MAX_RETRY) return;
    retries.current.set(key, n + 1);
    stats.current.retried.add(st.id);
    // Kelimede yeniden deneme hep "Türkçeden söyle" (başka bir durum), kalıpta aynı tür başka varyant
    const again: Step = { ...st, t: PATTERN_STEPS.has(st.t) ? st.t : 'recall', variant: (st.variant ?? 0) + 1 + n, retry: n + 1, review: false };
    setSteps((list) => {
      const copy = [...list];
      const at = Math.min(index + 3, copy.length - 1); // senaryodan önce
      copy.splice(at, 0, again);
      return copy;
    });
  }

  /** Adımı geç: kayıt yok, basamak/tekrar etkisi yok; senaryoda oturumu bitirir */
  function skip() {
    stopSpeaking();
    if (step.t === 'scenario') {
      stats.current.scenario = null;
      void finish();
      return;
    }
    void next({ skipped: true });
  }

  async function next(r: StepResult) {
    const s = stats.current;
    s.speakingMs += r.speakingMs ?? 0;
    const st = step;
    if (r.skipped) {
      s.skipped++;
      if (index + 1 < steps.length) setIndex(index + 1);
      else await finish();
      return;
    }
    const isPattern = PATTERN_STEPS.has(st.t);
    const type: ItemState['type'] = isPattern ? 'pattern' : 'word';
    switch (st.t) {
      case 'scenario':
      case 'p-card':
        break;
      case 'blind': {
        const it = await item(st.id, 'word');
        applyReview(it, !!r.correct, false);
        if (r.correct && isDurableEvidence(it) && recordAttempt(it, { kind: 'blind', correct: true, helped: false })) s.rungUps++;
        s.blindTotal++;
        if (r.correct) s.blindCorrect++;
        break;
      }
      case 'fix': {
        const it = await item(st.id, 'error');
        applyReview(it, !!r.correct, !!r.helped);
        await record(st.id, 'error', 'review', r);
        s.reviewed++;
        break;
      }
      default: {
        if (st.review) {
          const it = await item(st.id, type);
          applyReview(it, !!r.correct, !!r.helped);
          s.reviewed++;
        }
        const ladder = LADDER[st.t];
        if (ladder) await record(st.id, type, ladder, r);
        if (st.t === 'recall' || (st.review && !isPattern)) {
          s.recallTotal++;
          if (r.correct && !r.helped) s.recallCorrect++;
        }
        if (st.t === 'recall' && !st.retry && !st.review && built!.newIds.includes(st.id)) s.firstRecall[st.id] = !!r.correct && !r.helped;
        if (st.retry && r.correct) s.mastered.add(st.id);
        if (isPattern && r.correct && st.t !== 'p-scene' && st.t !== 'p-shadow') s.patternUsed = true;
        if (RETRYABLE.has(st.t) && r.correct === false) scheduleRetry(st);
        if (st.t === 'write') {
          s.recallTotal++;
          if (r.correct) s.recallCorrect++;
          if (st.id2) await record(st.id2, 'word', 'write', r);
          if (r.writeError) {
            const e = r.writeError;
            const eid = `err-${e.better.toLowerCase().replace(/[^a-z]+/g, '-').slice(0, 40)}`;
            const it = await item(eid, 'error');
            it.error = { quote: e.quote, better: e.better, whyTr: e.whyTr, kind: 'writing', tag: e.tag };
            s.writeErrors++;
          }
        }
      }
    }
    if (index + 1 < steps.length) setIndex(index + 1);
    else await finish();
  }

  async function finish() {
    const s = stats.current;
    // Yeni öğelerin ilk tekrar tarihi
    for (const id of built!.newIds) {
      const isWord = !!getWord(id);
      const it = await item(id, isWord ? 'word' : 'pattern');
      if (!it.card) scheduleFirstDay(it, isWord ? (s.firstRecall[id] ?? false) : s.patternUsed);
    }
    if (built!.patternId) {
      const pat = await item(built!.patternId, 'pattern');
      if (!pat.card) scheduleFirstDay(pat, s.patternUsed);
    }
    for (const it of items.current.values()) await putItem(it);
    // Senaryodan gelen yeni hata kartları ertesi gün tekrar
    for (const e of (await allItems()).filter((x) => x.type === 'error' && !x.card)) {
      scheduleFirstDay(e, false);
      await putItem(e);
    }
    if (!PRACTICE.has(kind)) await markIntroduced([...built!.newIds]);

    const day = sessionDay();
    const sessions = await allSessions();
    const prevDays = [...new Set(sessions.map((x) => x.day).filter((d) => d < day))].sort();
    const prevDay = prevDays[prevDays.length - 1];
    const prevMs = sessions.filter((x) => x.day === prevDay).reduce((n, x) => n + x.speakingMs, 0);
    const todayMs = sessions.filter((x) => x.day === day).reduce((n, x) => n + x.speakingMs, 0) + s.speakingMs;
    const dueTomorrow = await dueTomorrowCount();

    const sc = s.scenario;
    if (s.blindTotal) await saveBlindTest(s.blindTotal, s.blindCorrect);
    const lines: string[] = [];
    if (s.blindTotal) lines.push(`Habersiz test: ${s.blindCorrect}/${s.blindTotal} (%${Math.round((s.blindCorrect / s.blindTotal) * 100)}) — gerçek akılda tutma.`);
    lines.push(`Bugün ${formatDuration(todayMs)} konuştun${prevDay ? ` (önceki gün ${formatDuration(prevMs)})` : ''}.`);
    if (s.recallTotal) lines.push(`${s.recallTotal} öğenin ${s.recallCorrect} tanesini yardımsız söyledin.`);
    if (s.skipped >= 3) lines.push(`${s.skipped} adımı geçtin; bunlar sayılmadı.`);
    if (s.retried.size) lines.push(`Tekrar gereken ${s.retried.size} öğeden ${[...s.retried].filter((x) => s.mastered.has(x)).length} tanesini oturumda oturttun.`);
    if (kind === 'review') {
      const studied = new Set(steps.map((x) => x.id));
      lines.push(`${studied.size} kelimeyi üç farklı yönden tekrar ettin.`);
    } else if (kind === 'writing') {
      lines.push(`${steps.length} cümle yazdın; ${s.recallCorrect} tanesi ilk denemede doğruydu.`);
      if (s.writeErrors) lines.push(`${s.writeErrors} düzeltme tekrar kuyruğuna eklendi.`);
    } else if (kind === 'patterns') {
      const studied = new Set(steps.map((x) => x.id));
      lines.push(`${studied.size} kalıbı dört farklı yönden tekrar ettin.`);
    } else if (!sc?.played) lines.push('Bugün konuşmadın: senaryo yapılmadı.');
    else if (sc.spontaneous.length) lines.push(`Senaryoda kendiliğinden: ${sc.spontaneous.slice(0, 3).join(', ')}.`);
    else if (sc.userTurns && sc.helpTurns / sc.userTurns > 0.4) lines.push(`Senaryoda çoğu turda yardım aldın (${sc.helpTurns}/${sc.userTurns}).`);
    else lines.push(sc.success ? 'Senaryonun amacına ulaştın.' : 'Senaryonun amacına ulaşamadın.');
    const missed = built!.newIds.filter((id) => s.firstRecall[id] === false).map((id) => getWord(id)?.text);
    const nextDue = await nextDueDate();
    lines.push(
      missed.length
        ? `Yarın önce: ${missed.slice(0, 3).join(', ')}.`
        : dueTomorrow > 0
          ? `Yarın ${dueTomorrow} tekrar seni bekliyor.`
          : `Yarın yeni öğeler; ilk tekrar ${nextDue ? nextDue.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' }) : '—'}.`,
    );

    const rec: SessionRecord = {
      id: `${day}-${Date.now()}`,
      day,
      kind,
      startedAt: startedAt.current,
      endedAt: new Date().toISOString(),
      speakingMs: s.speakingMs,
      newItems: built!.newIds,
      reviewed: s.reviewed,
      recallCorrect: s.recallCorrect,
      recallTotal: s.recallTotal,
      rungUps: s.rungUps + (sc?.rungUps ?? 0),
      scenarioSkipped: !sc?.played,
      scenarioId: sc?.scenarioId,
      scenarioSuccess: sc?.success,
      spontaneous: sc?.spontaneous,
      helpUsed: s.helpUsed,
      reportLines: lines.slice(0, 5),
    };
    await putSession(rec);
    // Kelime tekrarı günlük oturumun yerine geçmez: günü bitmiş saymaz, hatırlatmayı durdurmaz
    if (!PRACTICE.has(kind)) {
      await markDayDone();
      void notifySessionDone(day);
    } else void backupToCloud().catch(() => undefined);
    sfx.finish();
    setReport({
      lines: lines.filter((l) => !l.endsWith('konuştun.') && !/konuştun \(önceki gün/.test(l) && !/öğenin .* yardımsız/.test(l)).slice(0, 3),
      talk: formatDuration(todayMs),
      recall: s.recallTotal ? `${s.recallCorrect}/${s.recallTotal}` : '—',
      up: s.rungUps + (sc?.rungUps ?? 0),
    });
  }

  if (report) {
    return (
      <main className="session">
        <div className="hero">
          <Bird mood="happy" size={130} say="Bitti!" side="below" />
        </div>
        <div className="stats">
          <div className="stat blue">
            <Icon name="mic" size={26} />
            <span className="v">{report.talk}</span>
            <span className="k">konuştun</span>
          </div>
          <div className="stat mint">
            <Icon name="brain" size={26} />
            <span className="v">{report.recall}</span>
            <span className="k">yardımsız hatırladın</span>
          </div>
          <div className="stat sun">
            <Icon name="up" size={26} />
            <span className="v">{report.up}</span>
            <span className="k">basamak çıktı</span>
          </div>
        </div>
        <div className="card report">
          {report.lines.map((l) => (
            <p key={l}>{l}</p>
          ))}
        </div>
        <div className="footer">
          <button className="primary go" onClick={onExit}>
            Tamam
          </button>
        </div>
      </main>
    );
  }

  const common = { micMode: settings.micMode, accent: settings.accent, onDone: (r: StepResult) => void next(r) };
  const key = `${index}-${step.t}-${step.id}-${step.retry ?? 0}`;
  const v = step.variant ?? 0;
  return (
    <main className="session">
      <div className="topbar">
        <button className="ghost" onClick={onExit} aria-label="Çık">
          <Icon name="close" size={26} />
        </button>
        <div className="progress">
          <div style={{ width: `${Math.round((index / steps.length) * 100)}%` }} />
        </div>
        <button className="chip skip" onClick={skip} aria-label="Bu adımı geç">
          Geç ›
        </button>
      </div>
      {index === 0 && <p className="muted small center">🔇 Ses yoksa sessiz modu kapat</p>}
      {step.retry ? <p className="round-tag">Tekrar · öğrenene kadar</p> : null}
      {step.t === 'intro' && <IntroStep key={key} id={step.id} {...common} />}
      {step.t === 'recognize' && <RecognizeStep key={key} id={step.id} distractors={step.distractors ?? []} variant={v} {...common} />}
      {step.t === 'recall' && <RecallStep key={key} id={step.id} review={step.review || !!step.retry} variant={v} {...common} />}
      {step.t === 'catch' && <CatchStep key={key} id={step.id} distractors={step.distractors ?? []} variant={v} {...common} />}
      {step.t === 'use' && <UseStep key={key} id={step.id} variant={v} {...common} />}
      {step.t === 'natural' && <NaturalStep key={key} id={step.id} variant={v} {...common} />}
      {step.t === 'colloc' && <CollocationStep key={key} id={step.id} variant={v} {...common} />}
      {step.t === 'errhunt' && <WordErrorHuntStep key={key} id={step.id} variant={v} {...common} />}
      {step.t === 'ownlife' && <OwnLifeStep key={key} id={step.id} {...common} />}
      {step.t === 'explain' && <ExplainStep key={key} id={step.id} {...common} />}
      {step.t === 'blind' && <RecallStep key={key} id={step.id} blind variant={v + 1} {...common} />}
      {step.t === 'fix' && <FixStep key={key} id={step.id} {...common} />}
      {step.t === 'p-scene' && <PatternSceneStep key={key} patternId={step.id} distractors={step.distractors ?? []} {...common} />}
      {step.t === 'p-card' && <PatternCardStep key={key} patternId={step.id} {...common} />}
      {step.t === 'p-shadow' && <PatternShadowStep key={key} patternId={step.id} {...common} />}
      {step.t === 'p-situation' && <PatternSituationStep key={key} patternId={step.id} variant={v} {...common} />}
      {step.t === 'p-gap' && <PatternGapStep key={key} patternId={step.id} variant={v} {...common} />}
      {step.t === 'p-translate' && <PatternTranslateStep key={key} patternId={step.id} variant={v} {...common} />}
      {step.t === 'p-error' && <PatternErrorHuntStep key={key} patternId={step.id} variant={v} {...common} />}
      {step.t === 'write' && <WriteStep key={key} id={step.id} id2={step.id2} mode={step.mode ?? 'free'} variant={v} accent={settings.accent} onDone={common.onDone} />}
      {step.t === 'scenario' && (
        <ScenarioPlay
          key={key}
          level={settings.level}
          micMode={settings.micMode}
          domains={built.domains}
          todayIds={built.todayIds}
          patternId={built.patternId}
          length={kind === 'deep' ? 'deep' : 'quick'}
          onDone={(o) => {
            stats.current.scenario = o;
            stats.current.speakingMs += o.speakingMs;
            void finish();
          }}
        />
      )}
    </main>
  );
}
