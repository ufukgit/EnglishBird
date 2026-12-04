// Önceden üretilmiş statik içerik (content/*.json), tiplenmiş olarak.
import wordsJson from '../../content/words.json';
import patternsJson from '../../content/patterns.json';
import curriculumJson from '../../content/curriculum.json';
import scenariosJson from '../../content/scenarios.speaking.json';
import type { CurriculumDay, PatternEntry, ScenarioSkeleton, WordEntry } from './types';

export const WORDS = wordsJson as WordEntry[];
export const PATTERNS = patternsJson as PatternEntry[];
export const CURRICULUM = curriculumJson as CurriculumDay[];
export const SPEAKING_SCENARIOS = scenariosJson as ScenarioSkeleton[];

const wordById = new Map(WORDS.map((w) => [w.id, w]));
const patternById = new Map(PATTERNS.map((p) => [p.id, p]));

const CEFR_RANK = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
/** Günün kalıbı sırası (content/build.mjs müfredatıyla aynı): önce ilk set CEFR sırasıyla, sonra genişleme seti. */
export const PATTERN_ORDER = [...PATTERNS].sort(
  (a, b) => (a.batch ? 1 : 0) - (b.batch ? 1 : 0) || CEFR_RANK.indexOf(a.cefr) - CEFR_RANK.indexOf(b.cefr),
);

export const getWord = (id: string) => wordById.get(id);
export const getPattern = (id: string) => patternById.get(id);

export const DOMAIN_TR: Record<string, string> = {
  food: 'Yeme-içme', shopping: 'Alışveriş', transport: 'Ulaşım', travel: 'Seyahat', health: 'Sağlık', home: 'Ev',
  services: 'Hizmetler', work: 'İş', social: 'Sosyal', phone: 'Telefon', conflict: 'Anlaşmazlık', opinion: 'Fikir',
};
