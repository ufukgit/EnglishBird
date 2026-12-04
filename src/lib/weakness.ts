// Zayıf yön motoru: son 3 haftanın kanıtından (senaryolar, düzeltme kartları, telaffuz, dinleme, seviye testi)
// zayıf yönleri çıkarır, sıralar ve her biri için somut bir eylem önerir.
// Günün odağı (getFocus) seçicilere gider: yarının kelimeleri, senaryosu ve dinlemesi buna göre seçilir.
import twistsJson from '../../content/twists.json';
import { DOMAIN_TR, getWord, loadScenarios } from './content';
import { allItems, getMeta, setMeta, type ItemState } from './db';
import { sessionDay } from './day';
import { daysBetween, listenHistory, REASON_TR, type ListeningItem, type MissReason } from './listening';
import { microStats, microTip, microTitle } from './micro';
import type { Domain, TwistInfo, TwistType } from './types';

export const WINDOW_DAYS = 21;
const TARGET = 0.75; // hedef başarı

export type WeakKind = 'domain' | 'twist' | 'grammar' | 'pron' | 'listen-reason' | 'listen-domain' | 'skill' | 'prosody' | 'micro' | 'clip';
export type ProsodyWeak = 'flat' | 'final-rise' | 'final-fall' | 'stress' | 'pace';

export interface Weakness {
  key: string; // "domain:food", "grammar:articles" …
  kind: WeakKind;
  title: string;
  evidence: string; // kanıt (Türkçe, sayılarla)
  action: string; // somut eylem
  examples: string[]; // örnek cümle / kelime
  severity: number; // 0..1
  n: number; // kanıt sayısı
  score: number; // sıralama: şiddet × güven
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const conf = (n: number, full: number) => Math.min(1, n / full);

// ---------------------------------------------------------------------------
// Hata türleri

export const TAGS = ['articles', 'tense', 'prepositions', 'word-order', 'questions', 'agreement', 'missing-word', 'word-choice', 'collocation', 'directness', 'register', 'pronunciation'] as const;
export type Tag = (typeof TAGS)[number] | 'meaning' | 'naturalness' | 'grammar' | 'writing';

export const TAG_TR: Record<Tag, { title: string; action: string }> = {
  articles: { title: 'Artikeller (a / an / the)', action: 'Türkçede artikel yok, o yüzden atlanıyor. Tekil sayılabilir ismin önüne a/an, bildiğin şeyin önüne the koy: "a table for two", "the bill".' },
  tense: { title: 'Zaman seçimi', action: 'Bitmiş olay için did/went ("I went yesterday"), bugüne kadar olan için have done ("I have never been"). Senaryoda dünü ve deneyimini anlat.' },
  prepositions: { title: 'Edatlar (in / on / at / to)', action: 'at + saat, on + gün, in + ay/yıl/şehir; "go to", "arrive at/in". Düzeltme kartlarını sesli söyle.' },
  'word-order': { title: 'Kelime sırası', action: 'Fiil sona değil, öznenin hemen arkasına: "I bought a ticket yesterday". Önce özne + fiil, sonra gerisi.' },
  questions: { title: 'Soru kurma', action: 'Do/Does/Did + özne + fiil: "Do you have…?", "Where did you…?". Her senaryoda en az iki soru sor.' },
  agreement: { title: 'Tekil / çoğul, -s eki', action: 'he/she/it ile fiile -s: "she works". Birden fazla şeyde isme -s: "two tickets".' },
  'missing-word': { title: 'Eksik kelime (özne, is / are)', action: 'Her cümlede özne ve fiil olsun: "Expensive" değil, "It is expensive"; "Is it far?".' },
  'word-choice': { title: 'Kelime seçimi', action: 'Türkçeden birebir çevirme. Düzeltme kartlarındaki doğal hâlini olduğu gibi ezberle ve kullan.' },
  collocation: { title: 'Kelime eşleri', action: 'Kelimeyi eşiyle öğren: "make a reservation", "take a photo", "do the shopping".' },
  directness: { title: 'Fazla doğrudan (kibarlık)', action: '"I want" yerine "Could I…?" ya da "I\'d like…"; hayır derken "I\'m afraid…".' },
  register: { title: 'Resmiyet ayarı', action: 'Arkadaşla kısa ve rahat; resmî yerde "Would you mind…?", "I was wondering if…".' },
  pronunciation: { title: 'Telaffuzdan kaynaklı yanlış anlaşılma', action: 'Zorlandığın kelimeleri yavaş dinle, üç kez tekrar et, sonra cümle içinde söyle.' },
  meaning: { title: 'Anlamı bozan hatalar', action: 'Önce ana fikri basit söyle, sonra ayrıntı ekle. Kısa ve net cümleler kur.' },
  naturalness: { title: 'Doğal olmayan ifadeler', action: 'Düzeltme kartlarındaki doğal hâli olduğu gibi tekrar et; kendi cümleni değil, kalıbı kullan.' },
  grammar: { title: 'Dil bilgisi (diğer)', action: 'Düzeltme kartlarını her gün tekrar et ve doğru hâlini sesli söyle.' },
  writing: { title: 'Yazarken yapılan hatalar', action: '"Cümle kur" etkinliğinde ilk denemede yanlış yaptıklarını tekrar yaz.' },
};

/** Eski serbest etiketleri ve türleri sabit listeye eşler. */
export function normalizeTag(tag: string | undefined, kind: string, why = ''): Tag {
  const t = `${tag ?? ''}`.toLowerCase();
  if ((TAGS as readonly string[]).includes(t)) return t as Tag;
  const rules: [RegExp, Tag][] = [
    [/article|\bthe\b|a\/an/, 'articles'],
    [/tense|perfect|past|present|future|continuous/, 'tense'],
    [/prep/, 'prepositions'],
    [/order/, 'word-order'],
    [/question|auxiliar|do-support/, 'questions'],
    [/agree|plural|third|-s\b/, 'agreement'],
    [/missing|omit|subject|to-be|copula/, 'missing-word'],
    [/collocat/, 'collocation'],
    [/direct|polite|rude/, 'directness'],
    [/register|formal|casual/, 'register'],
    [/literal|word-choice|vocab|wrong-word|translation/, 'word-choice'],
    [/pronun|sound/, 'pronunciation'],
  ];
  for (const [re, v] of rules) if (re.test(t)) return v;
  const w = why.toLowerCase();
  if (/artikel|\bthe\b|\ba\/an\b/.test(w)) return 'articles';
  if (/kibar|kaba/.test(w)) return 'directness';
  if (/edat/.test(w)) return 'prepositions';
  if (/zaman/.test(w)) return 'tense';
  if (kind === 'writing') return 'writing';
  if (kind === 'sound') return 'pronunciation';
  if (kind === 'meaning' || kind === 'naturalness' || kind === 'grammar') return kind;
  return 'grammar';
}

// ---------------------------------------------------------------------------
// Beklenmedik olay türleri

const TWISTS = twistsJson as TwistInfo[];
export const TWIST_ACTION: Record<TwistType, string> = {
  misunderstanding: 'Yanlış anlaşılınca hemen düzelt: "Sorry, I meant fifteen — one, five."',
  'plan-breaks': 'Plan çökünce seçenek iste: "What are my options?", "Is there any other way?"',
  'difficult-person': 'Kısa ve net ol, geri adım atma: "I understand, but I still need…"',
  'your-mistake': 'Hatanı kabul et ve çözüm öner: "Sorry, my mistake. Could we…?"',
  'cultural-trap': 'Emin değilsen sor: "Is it okay if I…?", "How does it usually work here?"',
  'saying-no': 'Kibarca hayır de, gerekçe ver: "I\'m afraid I can\'t, because…"',
  'topic-drift': 'Konuyu geri getir: "Anyway, going back to…"',
  'vague-answer': 'Netleştir: "Sorry, what exactly do you mean?", "So is that a yes?"',
  interruption: 'Sözünü geri al: "Sorry, can I just finish?"',
  'grey-area': 'Pazarlık et: "What if we…?", "Would it be possible to…?"',
  emotion: 'Önce duyguyu kabul et: "I can see you\'re upset. Let\'s sort it out."',
  'unexpected-request': 'Zaman kazan: "Let me think about that for a second."',
};
const twistTr = (t: string) => TWISTS.find((x) => x.type === t)?.tr ?? t;

// ---------------------------------------------------------------------------
// Konuşma becerileri (seviye testinden)

const SKILL_TR: Record<string, { title: string; action: string }> = {
  grammar: { title: 'Dil bilgisi doğruluğu', action: 'Kısa ve doğru cümleler kur; düzeltme kartlarını her gün sesli tekrar et.' },
  vocabulary: { title: 'Kelime çeşitliliği', action: 'Her senaryoda bugünün kelimelerinden en az ikisini kullanmaya çalış.' },
  fluency: { title: 'Akıcılık', action: 'Cevaplarını uzat: her cevapta en az iki cümle ve bir "because".' },
  coherence: { title: 'Fikirleri bağlama', action: 'Bağlaç kullan: "first… then…", "but", "so", "on the other hand".' },
  task: { title: 'Görevi tam yapma', action: 'Konuşmadan önce görevi bir kez daha oku; istenen her şeyi söyledin mi kontrol et.' },
};

// ---------------------------------------------------------------------------


function errorTagOf(it: ItemState): Tag {
  return normalizeTag(it.error?.tag, it.error?.kind ?? '', it.error?.whyTr);
}

export async function weaknesses(): Promise<Weakness[]> {
  const today = sessionDay();
  const recent = (d: string) => daysBetween(d.slice(0, 10), today) < WINDOW_DAYS;
  const out: Weakness[] = [];
  const push = (w: Omit<Weakness, 'score'>, full: number) => {
    if (w.severity <= 0.08) return;
    out.push({ ...w, score: +(w.severity * conf(w.n, full)).toFixed(3) });
  };

  // 1) Senaryolar: alan ve beklenmedik olay türü
  const SCN = new Map((await loadScenarios()).map((s) => [s.id, s]));
  const hist = ((await getMeta('scenarioHistory')) ?? []).filter((h) => recent(h.day) && SCN.has(h.id));
  const byDomain = new Map<string, { n: number; ok: number }>();
  const byTwist = new Map<string, { n: number; ok: number }>();
  for (const h of hist) {
    const s = SCN.get(h.id)!;
    const d = byDomain.get(s.domain) ?? { n: 0, ok: 0 };
    d.n++;
    if (h.success) d.ok++;
    byDomain.set(s.domain, d);
    if (s.twistType !== 'none') {
      const t = byTwist.get(s.twistType) ?? { n: 0, ok: 0 };
      t.n++;
      if (h.twistOk ?? h.success) t.ok++;
      byTwist.set(s.twistType, t);
    }
  }
  for (const [dom, v] of byDomain) {
    if (v.n < 2) continue;
    const rate = (v.ok + TARGET * 2) / (v.n + 2); // az veriyle aşırı tepki vermesin
    push(
      {
        key: `domain:${dom}`,
        kind: 'domain',
        title: `${DOMAIN_TR[dom] ?? dom} konuşmaları`,
        evidence: `Son 3 haftada ${v.n} senaryonun ${v.ok} tanesinde hedefe ulaştın.`,
        action: `Önümüzdeki günlerde bu alandan senaryo ve kelimeler öne alınacak. Senaryodan önce kartındaki hedefi bir kez sesli söyle.`,
        examples: [],
        severity: clamp01((TARGET - rate) / 0.5),
        n: v.n,
      },
      4,
    );
  }
  for (const [tw, v] of byTwist) {
    if (v.n < 2) continue;
    const rate = (v.ok + TARGET * 2) / (v.n + 2);
    push(
      {
        key: `twist:${tw}`,
        kind: 'twist',
        title: `Beklenmedik olay: ${twistTr(tw)}`,
        evidence: `Bu tür olayla ${v.n} kez karşılaştın, ${v.ok} kez toparladın.`,
        action: TWIST_ACTION[tw as TwistType] ?? 'Bu olay türünde yavaşla ve ne istediğini tekrar söyle.',
        examples: [],
        severity: clamp01((TARGET - rate) / 0.5),
        n: v.n,
      },
      3,
    );
  }

  // 2) Düzeltme kartları: türüne göre; tekrarda yine yanlış yapılanlar iki kat sayılır
  const errs = (await allItems()).filter((i) => i.type === 'error' && i.error && i.error.kind !== 'vocab');
  const byTag = new Map<Tag, { n: number; w: number; ex: string[] }>();
  for (const it of errs) {
    const fresh = recent(it.introducedOn);
    const fails = it.attempts.filter((a) => !a.correct && recent(a.at)).length;
    if (!fresh && !fails) continue;
    const tag = errorTagOf(it);
    const g = byTag.get(tag) ?? { n: 0, w: 0, ex: [] };
    g.n++;
    g.w += (fresh ? 1 : 0) + fails * 2;
    if (g.ex.length < 3) g.ex.push(`${it.error!.quote} → ${it.error!.better}`);
    byTag.set(tag, g);
  }
  for (const [tag, g] of byTag) {
    if (g.n < 2) continue;
    push(
      {
        key: `grammar:${tag}`,
        kind: 'grammar',
        title: TAG_TR[tag].title,
        evidence: `Son 3 haftada bu türden ${g.n} düzeltme kartı${g.w > g.n ? '; bir kısmını tekrarda yine kaçırdın' : ''}.`,
        action: TAG_TR[tag].action,
        examples: g.ex,
        severity: clamp01(g.w / 6),
        n: g.n,
      },
      3,
    );
  }

  // 3) Telaffuz
  const pron = Object.entries((await getMeta('pronIssues')) ?? {})
    .filter(([, v]) => recent(v.at) && v.count >= 2)
    .sort((a, b) => b[1].count - a[1].count);
  if (pron.length) {
    const total = pron.reduce((n, [, v]) => n + v.count, 0);
    push(
      {
        key: 'pron',
        kind: 'pron',
        title: 'Telaffuz',
        evidence: `${pron.length} kelimede tekrar tekrar zorlandın (toplam ${total} kez).`,
        action: `Bu kelimeleri yavaş dinle, üç kez tekrar et, sonra cümle içinde söyle: ${pron
          .slice(0, 4)
          .map(([w]) => w)
          .join(', ')}.`,
        examples: pron.slice(0, 4).map(([w, v]) => `${w} ${v.ipa ? `/${v.ipa}/` : ''} — duyulan: "${v.heard}"`),
        severity: clamp01(total / 8),
        n: pron.length,
      },
      2,
    );
  }

  // 4) Dinleme: kaçırma nedenleri ve alanlar
  const lh = (await listenHistory()).filter((r) => recent(r.day));
  const missed = lh.reduce((n, r) => n + r.dictMissed, 0);
  const reasons: Partial<Record<MissReason, number>> = {};
  for (const r of lh) for (const [k, v] of Object.entries(r.reasons)) reasons[k as MissReason] = (reasons[k as MissReason] ?? 0) + (v ?? 0);
  for (const [k, v] of Object.entries(reasons) as [MissReason, number][]) {
    if (k === 'other' || v < 3) continue;
    push(
      {
        key: `listen-reason:${k}`,
        kind: 'listen-reason',
        title: `Dinleme: ${REASON_TR[k].title}`,
        evidence: `Diktede kaçırdığın ${missed} kelimenin ${v} tanesi bu yüzden.`,
        action: REASON_TR[k].tip + ' Sıradaki dinlemeler bunu çalıştıracak.',
        examples: [
          ...new Set(
            lh
              .filter((r) => (r.reasons[k] ?? 0) > 0)
              .flatMap((r) => r.missed)
              .slice(0, 6),
          ),
        ],
        severity: clamp01((v / Math.max(1, missed)) * 1.5) * conf(missed, 8),
        n: v,
      },
      4,
    );
  }
  const byLDomain = new Map<string, { q: number; t: number; n: number }>();
  for (const r of lh) {
    if (r.src === 'clip') continue; // dizi/film kesitleri alan istatistiğine girmez
    const g = byLDomain.get(r.domain) ?? { q: 0, t: 0, n: 0 };
    g.q += r.qFirst;
    g.t += r.qTotal;
    g.n++;
    byLDomain.set(r.domain, g);
  }
  for (const [dom, g] of byLDomain) {
    if (g.t < 4) continue;
    const acc = (g.q + TARGET * 3) / (g.t + 3);
    push(
      {
        key: `listen-domain:${dom}`,
        kind: 'listen-domain',
        title: `Dinleme: ${DOMAIN_TR[dom] ?? dom}`,
        evidence: `${g.n} metinde soruların ${g.q}/${g.t} tanesini ilk dinleyişte bildin.`,
        action: 'Sıradaki dinlemelerde bu alan öne alınacak. Dinlemeden önce başlığa bakıp hangi kelimeleri duyabileceğini tahmin et.',
        examples: [],
        severity: clamp01((TARGET - acc) / 0.5),
        n: g.n,
      },
      3,
    );
  }

  // 4b) Gerçek konuşma (dizi/film kesitleri): ilk izleyişte soru doğruluğu
  const clipsR = lh.filter((r) => r.src === 'clip');
  if (clipsR.length >= 3) {
    const q = clipsR.reduce((n, r) => n + r.qFirst, 0);
    const t = clipsR.reduce((n, r) => n + r.qTotal, 0);
    const acc = (q + TARGET * 2) / (t + 2);
    if (t >= 4 && acc < TARGET)
      push(
        {
          key: 'clip:native',
          kind: 'clip',
          title: 'Gerçek konuşma (dizi/film)',
          evidence: `${clipsR.length} sahnede soruların ${q}/${t} tanesini ilk izleyişte bildin.`,
          action: 'Sahneyi önce 0.75× izle, sonra normal hızda bir daha. Kaçırdığın satıra dokunup tek başına tekrar dinle.',
          examples: [...new Set(clipsR.flatMap((r) => r.missed))].slice(0, 6),
          severity: clamp01((TARGET - acc) / 0.5) * conf(clipsR.length, 5),
          n: clipsR.length,
        },
        3,
      );
  }

  // 5) Tonlama ve ritim (taklit kayıtlarından)
  const sh = ((await getMeta('shadowHistory')) ?? []).filter((r) => recent(r.day) && r.prosody);
  const share = (xs: typeof sh, bad: (x: (typeof sh)[number]) => boolean) => (xs.length ? xs.filter(bad).length / xs.length : 0);
  const pw = (key: ProsodyWeak, n: number, sev: number, title: string, evidence: string, action: string, full = 4) =>
    push({ key: `prosody:${key}`, kind: 'prosody', title, evidence, action, examples: [], severity: clamp01(sev), n }, full);
  if (sh.length >= 4) {
    const flat = share(sh, (x) => x.prosody!.range < 3.5);
    if (flat >= 0.5)
      pw('flat', sh.length, flat, 'Tonlama: tekdüze ses', `Taklit ettiğin ${sh.length} cümlenin ${Math.round(flat * sh.length)} tanesinde ses aralığın dardı.`, 'Kalın yazılı kelimelerde sesini yükselt, aradaki küçük kelimeleri hızlı ve hafif geç. Taklitte eğriyi hedef şeride yaklaştır.');
    const hits = sh.reduce((n, x) => n + x.prosody!.stressHit, 0),
      tot = sh.reduce((n, x) => n + x.prosody!.stressTotal, 0);
    if (tot && hits / tot < 0.55)
      pw('stress', sh.length, (0.55 - hits / tot) / 0.4 + 0.3, 'Vurgu: önemli kelimeler', `Vurgulanması gereken ${tot} kelimenin ${hits} tanesini öne çıkardın.`, 'İsim, fiil, sıfat gibi anlam taşıyan kelimeleri biraz daha uzun ve yüksek söyle; the, a, to gibi kelimeleri yut.');
    const slow = share(sh, (x) => x.prosody!.pace === 'slow' || x.prosody!.pauses > 0);
    if (slow >= 0.5)
      pw('pace', sh.length, slow * 0.8, 'Ritim: yavaş ve kesik', `${sh.length} cümlenin ${Math.round(slow * sh.length)} tanesinde modelden çok yavaştın ya da cümle ortasında durdun.`, 'Cümleyi parçalara bölme: önce 0.75× dinle, sonra kelimeleri birbirine bağlayarak tek nefeste söyle.');
  }
  const yn = sh.filter((r) => r.type === 'yes-no');
  const ynBad = share(yn, (x) => !x.prosody!.finalOk);
  if (yn.length >= 2 && ynBad >= 0.5)
    pw('final-rise', yn.length, ynBad, 'Tonlama: soru sonu', `Evet/hayır sorularının ${yn.length} tanesinin ${Math.round(ynBad * yn.length)} tanesinde sonda sesin yükselmedi.`, '"Do you…?", "Is it…?" sorularında son kelimede sesini yukarı çek ↗. Taklitte bu tür sorular daha sık gelecek.', 2);
  const st = sh.filter((r) => r.type !== 'yes-no');
  const stBad = share(st, (x) => !x.prosody!.finalOk);
  if (st.length >= 3 && stBad >= 0.5)
    pw('final-fall', st.length, stBad * 0.9, 'Tonlama: cümle sonu', `${st.length} cümlenin ${Math.round(stBad * st.length)} tanesini düz ya da yükselerek bitirdin.`, 'Bildirme ve "what/where" sorularında son vurgulu kelimeden sonra sesini aşağı bırak ↘; yoksa cümle bitmemiş gibi duyulur.', 3);

  // 5b) Mikro beceriler (kulak eğitimi): 21 günde en az 4 deneme, %70 altı
  for (const [key, g] of await microStats()) {
    if (g.n < 4) continue;
    const acc = (g.ok + 0.85 * 2) / (g.n + 2);
    if (acc >= 0.7) continue;
    push({ key: `micro:${key}`, kind: 'micro', title: `Kulak: ${microTitle(key)}`, evidence: `Son denemelerde ${g.n} sorunun ${g.ok} tanesini doğru ayırdın.`, action: `${microTip(key)} Kulak eğitiminde bu tür daha sık gelecek.`, examples: [], severity: clamp01((0.85 - acc) / 0.45), n: g.n }, 6);
  }

  // 6) Seviye testi: konuşma becerileri (son 28 gün)
  const lt = ((await getMeta('levelTests')) ?? []).at(-1);
  if (lt && daysBetween(lt.day, today) < 28)
    lt.weak.forEach((w, i) => {
      const s = SKILL_TR[w];
      if (!s) return;
      push({ key: `skill:${w}`, kind: 'skill', title: s.title, evidence: `Seviye testinde (${lt.day}) en çok bunda zorlandın.`, action: s.action, examples: [], severity: 0.5 - i * 0.1, n: 1 }, 1);
    });

  return out.sort((a, b) => b.score - a.score);
}

// ---------------------------------------------------------------------------
// Günün odağı: seçicilere gider. Gün içinde sabit kalsın diye günlük önbelleğe alınır.

export interface Focus {
  day: string;
  domain?: Domain; // konuşmada zayıf alan → senaryo + yeni kelimeler
  twist?: TwistType; // zayıf olay türü → senaryo
  listenDomain?: Domain;
  listenReason?: MissReason;
  tags: Tag[]; // zayıf hata türleri → düzeltme kartları önce
  prosody?: ProsodyWeak; // tonlama zayıflığı → taklit cümleleri
  micro?: string[]; // zayıf kulak becerileri → mikro set
  top?: { title: string; action: string };
}

export async function getFocus(refresh = false): Promise<Focus> {
  const today = sessionDay();
  const cached = await getMeta('focus');
  if (!refresh && cached?.day === today) return cached;
  const ws = await weaknesses();
  const first = <K extends WeakKind>(k: K) => ws.find((w) => w.kind === k)?.key.split(':')[1];
  const f: Focus = {
    day: today,
    domain: (first('domain') as Domain) ?? undefined,
    twist: (first('twist') as TwistType) ?? undefined,
    listenDomain: (first('listen-domain') as Domain) ?? undefined,
    listenReason: (first('listen-reason') as MissReason) ?? undefined,
    tags: ws.filter((w) => w.kind === 'grammar').map((w) => w.key.split(':')[1] as Tag),
    prosody: (first('prosody') as ProsodyWeak) ?? undefined,
    micro: ws.filter((w) => w.kind === 'micro').map((w) => w.key.slice(6)),
    top: ws[0] ? { title: ws[0].title, action: ws[0].action } : undefined,
  };
  await setMeta('focus', f);
  return f;
}

const NUMBERS = /\d|\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|half past|quarter)\b/i;

/** Dinleme metni, zayıf kaçırma nedenini çalıştırıyor mu? */
export function trainsReason(x: ListeningItem, reason: MissReason, userAccent: string): boolean {
  switch (reason) {
    case 'number':
      return x.lines.filter((l) => NUMBERS.test(l.text)).length >= 2;
    case 'accent':
      return x.lines.some((l) => l.accent !== userAccent);
    case 'speed':
      return x.speed === 'fast';
    case 'linked':
      return x.speed !== 'slow' && ['dialogue', 'overheard', 'discussion', 'voicemail'].includes(x.format);
    case 'vocab':
      return Object.keys(x.vocab).length >= 4;
    default:
      return false;
  }
}

/** Yeni kelime kuyruğunu zayıf alan önce gelecek şekilde sıralar (sıra dışındakiler kaybolmaz). */
export function orderByDomain(ids: string[], domain: Domain | undefined): string[] {
  if (!domain) return ids;
  const hit = ids.filter((id) => getWord(id)?.domains.includes(domain));
  return [...hit, ...ids.filter((id) => !hit.includes(id))];
}
