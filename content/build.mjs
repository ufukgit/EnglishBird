// content/src/*.txt → content/*.json
// Kullanım: node content/build.mjs
// Kelime seviyeleri CEFR-J (A1–B2) ve Octanove (C1–C2) listelerinden alınır.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(join(here, p), 'utf8');
const write = (p, data) => writeFileSync(join(here, p), JSON.stringify(data, null, 1) + '\n');

const DOMAINS = ['food', 'shopping', 'transport', 'travel', 'health', 'home', 'services', 'work', 'social', 'phone', 'conflict', 'opinion'];
const CEFR_ORDER = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const errors = [];
const warn = [];

// ---------- CEFR sözlüğü ----------
const cefr = new Map();
for (const file of ['sources/cefrj-vocabulary-profile-1.5.csv', 'sources/octanove-vocabulary-profile-c1c2-1.0.csv']) {
  for (const line of read(file).split('\n').slice(1)) {
    const [head, , level] = line.split(',');
    if (!head || !CEFR_ORDER.includes(level)) continue;
    for (const h of head.split('/')) {
      const k = h.trim().toLowerCase();
      const prev = cefr.get(k);
      if (!prev || CEFR_ORDER.indexOf(level) < CEFR_ORDER.indexOf(prev)) cefr.set(k, level);
    }
  }
}

function lookupCefr(text) {
  const t = text.toLowerCase();
  const cands = [t, t.replace(/s$/, ''), t.replace(/es$/, ''), t.replace(/ed$/, ''), t.replace(/d$/, ''), t.replace(/er$/, ''), t.replace(/ier$/, 'y'), t.replace(/ations?$/, 'ate'), t.replace(/ions?$/, 'e')];
  for (const c of cands) if (cefr.has(c)) return cefr.get(c);
  return undefined;
}

const slug = (s) =>
  s.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// ---------- Kelimeler ----------
// Birden çok dosya: words.txt (ilk 300, müfredatın ilk 30 günü) ve words.2.txt, words.3.txt… (genişleme).
import { readdirSync as listDir } from 'node:fs';
const wordFiles = ['src/words.txt', ...listDir(join(here, 'src')).filter((f) => /^words\.\d+\.txt$/.test(f)).sort((a, b) => parseInt(a.split('.')[1]) - parseInt(b.split('.')[1])).map((f) => 'src/' + f)];
function buildWords() {
  const out = [];
  const seen = new Set();
  for (const file of wordFiles) {
  const fname = file.slice(4);
  let domain = null;
  read(file)
    .split('\n')
    .forEach((raw, i) => {
      const line = raw.trim();
      if (!line || line.startsWith('# ')) return;
      if (line.startsWith('## ')) {
        domain = line.slice(3).trim();
        if (!DOMAINS.includes(domain)) errors.push(`${fname}:${i + 1} bilinmeyen alan ${domain}`);
        return;
      }
      const parts = line.split(' | ').map((s) => s.trim());
      if (parts.length < 4) return errors.push(`${fname}:${i + 1} eksik alan: ${line}`);
      const [text, tr, examples, sayIt, override] = parts;
      const [sayTr, sayEn] = sayIt.split(' => ').map((s) => s.trim());
      if (!sayEn) errors.push(`${fname}:${i + 1} "=>" yok`);
      const kind = /\s/.test(text) ? 'chunk' : 'word';
      let level = override?.startsWith('@') ? override.slice(1) : lookupCefr(text);
      if (!level) {
        level = 'B1';
        warn.push(`${text}: CEFR bulunamadı → B1`);
      }
      if (!CEFR_ORDER.includes(level)) errors.push(`${fname}:${i + 1} geçersiz CEFR ${level}`);
      const id = `w-${slug(text)}`;
      if (seen.has(id)) errors.push(`${fname}:${i + 1} tekrar: ${text}`);
      seen.add(id);
      out.push({
        id,
        text,
        kind,
        cefr: level,
        domains: [domain],
        tr,
        examples: examples.split(' / ').map((s) => s.trim()),
        sayIt: [{ tr: sayTr, en: sayEn }],
        source: override?.startsWith('@') || kind === 'chunk' ? 'project' : 'cefr-j',
        ...(file === 'src/words.txt' ? {} : { batch: 2 }),
      });
    });
  }
  return out;
}

const words = buildWords();
write('words.json', words);

// ---------- Kalıplar ----------
const srcFiles = (base) => [`src/${base}.txt`, ...listDir(join(here, 'src')).filter((f) => new RegExp(`^${base.replace('.', '\\.')}\\.\\d+\\.txt$`).test(f)).sort((a, b) => parseInt(a.split('.').at(-2)) - parseInt(b.split('.').at(-2))).map((f) => 'src/' + f)];
function buildPatterns() {
  const out = [];
  const seen = new Set();
  for (const file of srcFiles('patterns'))
  for (const b of read(file).split(/\n(?=@ )/).filter((b) => b.startsWith('@ '))) {
    const batch = file === 'src/patterns.txt' ? {} : { batch: 2 };
    const lines = b.split('\n').map((l) => l.trim()).filter(Boolean);
    const [text, fn, register, level] = lines[0].slice(2).split(' | ').map((s) => s.trim());
    const get = (k) => lines.find((l) => l.startsWith(k + ':'))?.slice(k.length + 1).trim();
    const v = get('var'), e = get('err'), sit = get('sit'), scene = get('scene');
    if (!v || !e || !sit || !scene) { errors.push(`kalıp eksik alan: ${text}`); continue; }
    const [wrongRight, why] = e.split(' :: ');
    const [wrong, right] = wrongRight.split(' -> ');
    if (!why || !right) errors.push(`kalıp err biçimi: ${text}`);
    if (!['casual', 'neutral', 'formal'].includes(register)) errors.push(`kalıp ortam: ${text}`);
    if (!CEFR_ORDER.includes(level)) errors.push(`kalıp CEFR: ${text}`);
    const id = `p-${slug(text)}`;
    if (seen.has(id)) errors.push(`kalıp tekrar: ${text}`);
    seen.add(id);
    const variations = v.split(' / ').map((s) => s.trim());
    const situations = sit.split(' / ').map((s) => s.trim());
    if (variations.length !== 3) errors.push(`kalıp varyasyon sayısı ${variations.length}: ${text}`);
    if (situations.length !== 3) errors.push(`kalıp durum sayısı ${situations.length}: ${text}`);
    out.push({
      id, text, function: fn, register, cefr: level, variations,
      turkishMistake: { wrong: wrong.trim(), right: right?.trim(), why: why?.trim() },
      situations,
      miniScene: scene.split(' / ').map((l) => { const m = l.match(/^([AB]):\s*(.*)$/); return { speaker: m?.[1] ?? '?', line: m?.[2] ?? l }; }),
      ...batch,
    });
  }
  return out;
}
const patterns = buildPatterns();
// Gerçek Türkçe karşılıklar (ayrı dosya: kalıp = Türkçesi)
{
  const trMap = new Map(read('src/patterns.tr.txt').split('\n').filter((l) => l.trim() && !l.startsWith('#')).map((l) => { const i = l.indexOf(' = '); return [l.slice(0, i).trim(), l.slice(i + 3).trim()]; }));
  for (const p of patterns) { const tr = trMap.get(p.text); if (!tr) errors.push(`kalıp Türkçesi yok: ${p.text}`); else p.tr = tr; trMap.delete(p.text); }
  for (const k of trMap.keys()) errors.push(`Türkçesi var, kalıp yok: ${k}`);
}
write('patterns.json', patterns);
console.log(`kalıp: ${patterns.length}`, Object.fromEntries(CEFR_ORDER.map((l) => [l, patterns.filter((p) => p.cefr === l).length])));

// ---------- Senaryolar ----------
const TWISTS = ['misunderstanding', 'plan-breaks', 'difficult-person', 'your-mistake', 'cultural-trap', 'saying-no', 'topic-drift', 'vague-answer', 'interruption', 'grey-area', 'emotion', 'unexpected-request', 'none'];
const DOMAIN_CODE = { food: 'FOD', shopping: 'SHP', transport: 'TRN', travel: 'TRV', health: 'HLT', home: 'HOM', services: 'SRV', work: 'WRK', social: 'SOC', phone: 'PHN', conflict: 'CNF', opinion: 'OPN' };
// Birden çok dosya: scenarios.speaking.txt, scenarios.speaking.2.txt, … Temel durum numarası alan başına
// dosyalar arasında devam eder (mevcut kimlikler değişmez).
function buildScenarios(files, modality) {
  const out = [];
  const baseCount = {};
  const seenBase = new Set();
  for (const file of files) out.push(...buildScenarioFile(file, modality, baseCount, seenBase));
  const ids = new Set();
  for (const s of out) {
    if (ids.has(s.id)) errors.push(`senaryo kimliği tekrar: ${s.id}`);
    ids.add(s.id);
  }
  return out;
}
function buildScenarioFile(file, modality, baseCount, seenBase) {
  const out = [];
  let domain = null, base = null, baseNo = 0, variant = 0;
  read(file).split('\n').forEach((raw, i) => {
    const line = raw.trim();
    const at = `${file}:${i + 1}`;
    if (!line || line.startsWith('# ')) return;
    if (line.startsWith('## ')) { domain = line.slice(3).trim(); if (!DOMAINS.includes(domain)) errors.push(`${at} alan ${domain}`); return; }
    if (line.startsWith('= ')) {
      const [situation, userRole, aiRole, goal, functions] = line.slice(2).split(' | ').map((s) => s.trim());
      if (!functions) errors.push(`${at} temel durum eksik`);
      base = { situation, userRole, aiRole, goal, functions: functions.split(',').map((s) => s.trim()) };
      const key = `${domain}|${situation.toLowerCase()}`;
      if (seenBase.has(key)) errors.push(`${at} aynı temel durum tekrar: ${situation}`);
      seenBase.add(key);
      baseCount[domain] = (baseCount[domain] ?? 0) + 1;
      baseNo = baseCount[domain]; variant = 0;
      return;
    }
    if (line.startsWith('- ')) {
      const [twistType, level, length, twist, speed, mood, accent] = line.slice(2).split(' | ').map((s) => s.trim());
      if (!TWISTS.includes(twistType)) errors.push(`${at} olay türü ${twistType}`);
      if (!CEFR_ORDER.includes(level)) errors.push(`${at} CEFR ${level}`);
      if (!['quick', 'deep'].includes(length)) errors.push(`${at} uzunluk ${length}`);
      if (!['slow', 'normal', 'fast'].includes(speed)) errors.push(`${at} hız ${speed}`);
      if (!['en-US', 'en-GB', 'en-AU', 'en-IN'].includes(accent)) errors.push(`${at} aksan ${accent}`);
      const v = String.fromCharCode(97 + variant++);
      const id = `${modality === 'speaking' ? 'SPK' : 'LST'}-${DOMAIN_CODE[domain]}-${String(baseNo).padStart(3, '0')}-${level}-${v}`;
      out.push({ id, modality, domain, ...base, twist, twistType, cefr: level, persona: { speed, mood, accent }, length });
      return;
    }
    errors.push(`${at} tanınmayan satır`);
  });
  return out;
}
const speakingFiles = ['src/scenarios.speaking.txt', ...readdirSync(join(here, 'src')).filter((f) => /^scenarios\.speaking\.\d+\.txt$/.test(f)).sort((a, b) => parseInt(a.split('.')[2]) - parseInt(b.split('.')[2])).map((f) => 'src/' + f)];
const speaking = buildScenarios(speakingFiles, 'speaking');
write('scenarios.speaking.json', speaking);
console.log(`konuşma senaryosu: ${speaking.length}`, Object.fromEntries(CEFR_ORDER.map((l) => [l, speaking.filter((s) => s.cefr === l).length])));
console.log('  olay:', Object.fromEntries(TWISTS.map((t) => [t, speaking.filter((s) => s.twistType === t).length])));

// ---------- Varsayılan müfredat: 30 gün × 10 öğe + 1 kalıp ----------
// Alanlar sırayla döner; her alanın öğeleri kolaydan zora 10'arlı paketlere bölünür.
// Çalışma anında seçici bu sırayı zayıf yönlere göre değiştirebilir.
function buildCurriculum() {
  const base = words.filter((w) => !w.batch);
  const sorted = (d) => base.filter((w) => w.domains[0] === d).sort((a, b) => CEFR_ORDER.indexOf(a.cefr) - CEFR_ORDER.indexOf(b.cefr));
  const packs = [[], [], []];
  for (const d of DOMAINS) {
    const q = sorted(d);
    packs[0].push({ domains: [d], items: q.slice(0, 10) });
    packs[1].push({ domains: [d], items: q.slice(10, 20) });
    packs[2].push({ domains: [d], items: q.slice(20) });
  }
  // Üçüncü turdaki 5'erlik paketler ikişer ikişer birleştirilir.
  const merged = [];
  for (let i = 0; i < packs[2].length; i += 2) {
    const a = packs[2][i], b = packs[2][i + 1];
    merged.push(b ? { domains: [...a.domains, ...b.domains], items: [...a.items, ...b.items] } : a);
  }
  // Genişleme (31. günden sonra): ilk 30 gün değişmez. Her alanın yeni öğeleri kolaydan zora; alanlar sırayla, günde 10 öğe.
  const extra = [];
  const queues = DOMAINS.map((d) => words.filter((w) => w.batch && w.domains[0] === d).sort((a, b) => CEFR_ORDER.indexOf(a.cefr) - CEFR_ORDER.indexOf(b.cefr)));
  for (let k = 0; queues.some((q) => q.length); k++) {
    const di = k % DOMAINS.length;
    if (!queues[di].length) continue;
    extra.push({ domains: [DOMAINS[di]], items: queues[di].splice(0, 10) });
  }
  // Günün kalıbı sırası: önce ilk set (CEFR sırasıyla; ilk günler değişmez), sonra genişleme seti. src/lib/content.ts PATTERN_ORDER ile aynı.
  const pats = [...patterns].sort((a, b) => (a.batch ? 1 : 0) - (b.batch ? 1 : 0) || CEFR_ORDER.indexOf(a.cefr) - CEFR_ORDER.indexOf(b.cefr));
  return [...packs[0], ...packs[1], ...merged, ...extra].map((p, i) => ({
    day: i + 1,
    domains: p.domains,
    items: p.items.map((w) => w.id),
    pattern: pats[i % pats.length].id,
  }));
}
const curriculum = buildCurriculum();
write('curriculum.json', curriculum);
console.log(`müfredat: ${curriculum.length} gün, ${curriculum.reduce((n, d) => n + d.items.length, 0)} öğe`);

// ---------- Alıştırma temel seti (kelime) ----------
import { readdirSync } from 'node:fs';
function buildWordDrills() {
  const byText = new Map(words.map((w) => [w.text.toLowerCase(), w.id]));
  const out = {};
  const files = readdirSync(join(here, 'src')).filter((f) => /^drills\.words\.\d+\.txt$/.test(f)).sort();
  for (const f of files) {
    read('src/' + f).split('\n').forEach((raw, i) => {
      const line = raw.trim();
      if (!line || line.startsWith('#')) return;
      const at = `${f}:${i + 1}`;
      const [head, ...fields] = line.split(' || ').map((x) => x.trim());
      const id = byText.get(head.toLowerCase());
      if (!id) return errors.push(`${at} bilinmeyen kelime: ${head}`);
      if (out[id]) errors.push(`${at} tekrar: ${head}`);
      const d = { sayIt: [], natural: [], collocation: [], errorHunt: [] };
      for (const fld of fields) {
        const [tag, rest] = [fld.slice(0, 2), fld.slice(2).trim()];
        const parts = rest.split(' ## ').map((x) => x.trim());
        if (tag === 's:') {
          const [tr, en] = rest.split(' => ').map((x) => x.trim());
          if (!en) errors.push(`${at} s: biçimi`);
          d.sayIt.push({ tr, en });
        } else if (tag === 'n:') {
          if (parts.length !== 3) errors.push(`${at} n: 3 parça olmalı`);
          d.natural.push({ good: parts[0], bad: parts[1], whyTr: parts[2] });
        } else if (tag === 'c:') {
          const options = (parts[1] ?? '').split(' / ').map((x) => x.trim());
          if (parts.length < 3 || !options.includes(parts[2]) || !parts[0].includes('___')) errors.push(`${at} c: biçimi (${parts[2]} seçeneklerde yok ya da ___ yok)`);
          d.collocation.push({ prompt: parts[0], options, answer: parts[2], whyTr: parts[3] ?? '' });
        } else if (tag === 'e:') {
          if (parts.length !== 3) errors.push(`${at} e: 3 parça olmalı`);
          d.errorHunt.push({ wrong: parts[0], right: parts[1], whyTr: parts[2] });
        } else errors.push(`${at} bilinmeyen alan ${tag}`);
      }
      out[id] = d;
    });
  }
  return out;
}
const wordDrills = buildWordDrills();
write('drills.words.json', wordDrills);
console.log(`kelime alıştırması: ${Object.keys(wordDrills).length}/${words.length} kelime`);

// ---------- Alıştırma temel seti (kalıp) ----------
function buildPatternDrills() {
  const byText = new Map(patterns.map((p) => [p.text, p]));
  const out = {};
  const blocks = srcFiles('drills.patterns').flatMap((f) => read(f).split(/\n(?=@ )/).filter((b) => b.startsWith('@ ')));
  for (const b of blocks) {
    const lines = b.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    const head = lines[0].slice(2).trim();
    const p = byText.get(head);
    if (!p) { errors.push(`kalıp alıştırması: bilinmeyen kalıp ${head}`); continue; }
    const d = { situations: [], translate: [], gap: [], errorHunt: [] };
    for (const l of lines.slice(1)) {
      const tag = l.slice(0, 2), rest = l.slice(2).trim();
      if (tag === 'm:') {
        const models = rest.split(' / ').map((x) => x.trim());
        if (models.length !== p.situations.length) errors.push(`kalıp ${head}: ${models.length} örnek, ${p.situations.length} durum`);
        models.forEach((m, i) => p.situations[i] && d.situations.push({ tr: p.situations[i], model: m }));
      } else if (tag === 't:') {
        const [tr, en] = rest.split(' => ').map((x) => x.trim());
        if (!en) errors.push(`kalıp ${head}: t: biçimi`);
        d.translate.push({ tr, en });
      } else if (tag === 'g:') {
        const [a, bb] = rest.split(' ## ').map((x) => x.trim());
        if (!bb) errors.push(`kalıp ${head}: g: biçimi`);
        d.gap.push({ a, b: bb });
      } else if (tag === 'e:') {
        const [wrong, right, whyTr] = rest.split(' ## ').map((x) => x.trim());
        if (!whyTr) errors.push(`kalıp ${head}: e: biçimi`);
        d.errorHunt.push({ wrong, right, whyTr });
      } else errors.push(`kalıp ${head}: bilinmeyen alan ${tag}`);
    }
    out[p.id] = d;
  }
  return out;
}
const patternDrillsOut = buildPatternDrills();
write('drills.patterns.json', patternDrillsOut);
console.log(`kalıp alıştırması: ${Object.keys(patternDrillsOut).length}/${patterns.length} kalıp`);

// ---------- Dinleme metinleri ----------
// ## alan
// @ CEFR | biçim | başlık (Türkçe) | ne yakalanacak (Türkçe) | aksan | hız | ortam
// A: replik            (konuşmacı harfi; farklı aksan için  B(en-IN): replik)
// ? soru (Türkçe) | doğru | yanlış | yanlış
// ! 3                  (dikte satırı, 1'den; yoksa uygun bir satır seçilir)
const LIS_FORMATS = ['dialogue', 'announcement', 'voicemail', 'instructions', 'phone-menu', 'story', 'discussion', 'overheard', 'meeting'];
const LIS_NOISE = ['none', 'cafe', 'street', 'station', 'office'];
const ACCENTS = ['en-US', 'en-GB', 'en-AU', 'en-IN'];

const IRREG = Object.fromEntries(
  'got:get went:go gone:go bought:buy brought:bring thought:think told:tell said:say made:make took:take taken:take came:come gave:give given:give left:leave felt:feel kept:keep met:meet paid:pay sent:send spent:spend sold:sell found:find lost:lose ran:run sat:sit stood:stand wrote:write written:write ate:eat eaten:eat drank:drink began:begin broke:break broken:break chose:choose fell:fall forgot:forget heard:hear knew:know known:know meant:mean saw:see seen:see done:do did:do been:be was:be were:be had:have spoke:speak spoken:speak woke:wake wore:wear worn:wear held:hold built:build caught:catch taught:teach fought:fight hung:hang led:lead lent:lend slept:sleep understood:understand children:child people:person women:woman men:man feet:foot teeth:tooth'
    .split(' ')
    .map((p) => p.split(':')),
);
function listeningVocab(lines) {
  const out = {};
  for (const l of lines)
    l.text.split(/\s+/).forEach((raw, i) => {
      const w = raw.replace(/[^A-Za-z'-]/g, '');
      if (w.length < 3 || /\d/.test(raw)) return;
      if (i > 0 && /^[A-Z]/.test(w)) return; // özel isim
      const k = w.toLowerCase().replace(/'s$/, '');
      if (k.includes("'")) return;
      const parts = (k.includes('-') ? k.split('-') : [k]).map((x) => IRREG[x] ?? x);
      const one = (x) => lookupCefr(x) ?? lookupCefr(x.replace(/ing$/, '')) ?? lookupCefr(x.replace(/ing$/, 'e')) ?? lookupCefr(x.replace(/ly$/, '')) ?? lookupCefr(x.replace(/r$/, '')) ?? lookupCefr(x.replace(/st$/, '')) ?? lookupCefr(x.replace(/est$/, '')) ?? lookupCefr(x.replace(/ies$/, 'y')) ?? lookupCefr(x.replace(/ves$/, 'f')) ?? lookupCefr(x.replace(/n't$/, ''));
      const lv = parts.map((x) => one(x) ?? one(x.replace(/([bdgklmnprt])\1(ed|ing)$/, '$1')) ?? one(x.replace(/ied$/, 'y')));
      const lvl = lv.includes(undefined) ? undefined : lv.sort((a, b) => CEFR_ORDER.indexOf(b) - CEFR_ORDER.indexOf(a))[0];
      if (!lvl) out[k] = '?';
      else if (CEFR_ORDER.indexOf(lvl) >= 2) out[k] = lvl;
    });
  return out;
}

function buildListening(files) {
  const out = [];
  const lisTitles = new Set();
  let longDict = 0;
  const count = {};
  for (const file of files) {
    let domain = null;
    let cur = null;
    const finish = () => {
      if (!cur) return;
      const where = `${file} ${cur.id}`;
      if (cur.lines.length < 2) errors.push(`${where}: en az 2 satır`);
      if (cur.questions.length < 1) errors.push(`${where}: soru yok`);
      if (cur.dictation === -1) {
        // 6–14 kelimelik en uzun satır
        let best = 0, bestLen = 0;
        cur.lines.forEach((l, i) => {
          const n = l.text.split(/\s+/).length;
          if (n >= 6 && n <= 14 && n > bestLen) (best = i), (bestLen = n);
        });
        cur.dictation = best;
      }
      if (!cur.lines[cur.dictation]) errors.push(`${where}: dikte satırı yok`);
      else if (cur.lines[cur.dictation].text.split(/\s+/).length > 16) {
        // İşaretli satır dikte için fazla uzun: 6–14 kelimelik en yakın satıra kay (yoksa olduğu gibi kalır).
        const words = (i) => cur.lines[i].text.split(/\s+/).length;
        let best = -1;
        cur.lines.forEach((_, i) => {
          if (words(i) < 6 || words(i) > 14) return;
          if (best === -1 || Math.abs(i - cur.dictation) < Math.abs(best - cur.dictation)) best = i;
        });
        if (best !== -1) cur.dictation = best;
        else longDict++;
      }
      cur.vocab = listeningVocab(cur.lines);
      out.push(cur);
      cur = null;
    };
    read(file)
      .split('\n')
      .forEach((raw, i) => {
        const line = raw.trim();
        const at = `${file}:${i + 1}`;
        if (!line || line.startsWith('# ')) return;
        if (line.startsWith('## ')) {
          finish();
          domain = line.slice(3).trim();
          if (!DOMAINS.includes(domain)) errors.push(`${at} bilinmeyen alan ${domain}`);
          return;
        }
        if (line.startsWith('@ ')) {
          finish();
          const [cefrL, format, title, task, accent, speed, noise] = line.slice(2).split(' | ').map((s) => s.trim());
          if (!CEFR_ORDER.includes(cefrL)) errors.push(`${at} CEFR: ${cefrL}`);
          if (!LIS_FORMATS.includes(format)) errors.push(`${at} biçim: ${format}`);
          if (!ACCENTS.includes(accent)) errors.push(`${at} aksan: ${accent}`);
          if (!['slow', 'normal', 'fast'].includes(speed)) errors.push(`${at} hız: ${speed}`);
          if (!LIS_NOISE.includes(noise ?? 'none')) errors.push(`${at} ortam: ${noise}`);
          const tk = `${domain}|${title}`;
          if (lisTitles.has(tk)) errors.push(`${at} aynı başlık alanda zaten var: ${title}`);
          lisTitles.add(tk);
          count[domain] = (count[domain] ?? 0) + 1;
          const id = `LIS-${DOMAIN_CODE[domain]}-${String(count[domain]).padStart(3, '0')}`;
          cur = { id, domain, cefr: cefrL, format, title, task, accent, speed, noise: noise ?? 'none', lines: [], questions: [], dictation: -1 };
          return;
        }
        if (!cur) return errors.push(`${at} başlıksız satır: ${line}`);
        if (line.startsWith('? ')) {
          const [q, ...opts] = line.slice(2).split(' | ').map((s) => s.trim());
          if (opts.length < 2) errors.push(`${at} en az 2 seçenek`);
          cur.questions.push({ q, options: opts });
          return;
        }
        if (line.startsWith('! ')) {
          cur.dictation = parseInt(line.slice(2), 10) - 1;
          return;
        }
        const m = line.match(/^([A-Z])(?:\((en-[A-Z]{2})\))?:\s*(.+)$/);
        if (!m) return errors.push(`${at} anlaşılmayan satır: ${line}`);
        if (m[2] && !ACCENTS.includes(m[2])) errors.push(`${at} aksan: ${m[2]}`);
        cur.lines.push({ s: m[1], accent: m[2] ?? cur.accent, text: m[3] });
      });
    finish();
  }
  if (longDict) console.log(`dinleme: ${longDict} metinde dikteye uygun kısa satır yok (uzun satır kaldı)`);
  return out;
}
const listeningFiles = readdirSync(join(here, 'src')).filter((f) => /^listening\.\d+\.txt$/.test(f)).sort((a, b) => parseInt(a.split('.')[1]) - parseInt(b.split('.')[1])).map((f) => 'src/' + f);
const listening = buildListening(listeningFiles);
write('listening.json', listening);
console.log(`dinleme metni: ${listening.length}`, Object.fromEntries(CEFR_ORDER.map((l) => [l, listening.filter((s) => s.cefr === l).length])));
console.log('  dinleme alan:', Object.fromEntries(DOMAINS.map((d) => [d, listening.filter((s) => s.domain === d).length])));

// ---------- Rapor ----------
const byDomain = Object.fromEntries(DOMAINS.map((d) => [d, words.filter((w) => w.domains[0] === d).length]));
const byLevel = Object.fromEntries(CEFR_ORDER.map((l) => [l, words.filter((w) => w.cefr === l).length]));
console.log(`kelime: ${words.length}  (tek kelime ${words.filter((w) => w.kind === 'word').length}, öbek ${words.filter((w) => w.kind === 'chunk').length})`);
console.log('alan:', byDomain);
console.log('seviye:', byLevel);
if (warn.length) console.log('uyarı:\n  ' + warn.join('\n  '));
if (errors.length) {
  console.error('HATA:\n  ' + errors.join('\n  '));
  process.exit(1);
}
