import type { Decay, Habit, Style, Category, WorldState } from './types'

/** Days of construction for a building to be fully built (≈ 3 weeks to form a habit). */
export const MAX_XP = 21
/** XP needed for each level label (Lv1..Lv5). */
export const LEVEL_XP = [1, 4, 8, 13, 21] as const
export const HISTORY_LEN = 14

export function levelOf(xp: number): number {
  let lv = 0
  for (const need of LEVEL_XP) if (xp >= need) lv++
  return lv
}

/** 0..1 share of the blueprint that is built. */
export function progressOf(xp: number): number {
  return Math.max(0, Math.min(1, xp / MAX_XP))
}

export function isRubble(h: Pick<Habit, 'decay'>): boolean {
  return h.decay >= 4
}

/** Check / un-check today. Growth is applied immediately so the building animates right away. */
export function toggleToday(h: Habit): Habit {
  if (h.doneToday) {
    if (!h.undo) return { ...h, doneToday: false }
    return { ...h, ...h.undo, doneToday: false, undo: undefined }
  }
  const undo = { xp: h.xp, streak: h.streak, decay: h.decay }
  const streak = h.streak + 1
  // A crumbled building starts again from a fresh foundation; otherwise each completion repairs one step.
  const decay: Decay = h.decay >= 4 ? 0 : (Math.max(0, h.decay - 1) as Decay)
  return {
    ...h,
    undo,
    doneToday: true,
    xp: h.xp + 1,
    streak,
    bestStreak: Math.max(h.bestStreak, streak),
    decay,
  }
}

/** Close the current day for one habit. `forceMiss` reverts today's check first (debug "Miss Day"). */
export function closeDay(h: Habit, forceMiss = false): Habit {
  let cur = h
  if (forceMiss && cur.doneToday) cur = toggleToday(cur)
  const done = cur.doneToday
  const history = [...cur.history, done].slice(-HISTORY_LEN)
  if (done) return { ...cur, doneToday: false, undo: undefined, history }
  const decay = Math.min(4, cur.decay + 1) as Decay
  return {
    ...cur,
    doneToday: false,
    undo: undefined,
    history,
    streak: 0,
    decay,
    // crumbling demolishes the construction progress
    xp: decay >= 4 ? 0 : cur.xp,
  }
}

export function advanceDay(w: WorldState, forceMiss = false): WorldState {
  return { ...w, day: w.day + 1, habits: w.habits.map((h) => closeDay(h, forceMiss)) }
}

export function localDate(d = new Date()): string {
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

export function daysBetween(a: string, b: string): number {
  const pa = Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))
  const pb = Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10))
  return Math.round((pb - pa) / 86_400_000)
}

/** Apply every real calendar day that passed since the app was last open. */
export function catchUpRealDays(w: WorldState, today = localDate()): WorldState {
  const n = daysBetween(w.lastRealDate, today)
  if (n <= 0) return n < 0 ? { ...w, lastRealDate: today } : w
  let cur = w
  // more than a few weeks away: everything is rubble anyway, no need to loop forever
  for (let i = 0; i < Math.min(n, 30); i++) cur = advanceDay(cur)
  return { ...cur, lastRealDate: today }
}

export function freePlot(habits: Habit[]): number {
  const used = new Set(habits.map((h) => h.plot))
  let i = 0
  while (used.has(i)) i++
  return i
}

let idCounter = 0
export function newId(): string {
  idCounter++
  return `${Date.now().toString(36)}-${idCounter.toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

export function createHabit(
  habits: Habit[],
  name: string,
  style: Style,
  category: Category,
  day: number,
): Habit {
  return {
    id: newId(),
    name: name.trim().slice(0, 40) || 'Habit',
    style,
    category,
    xp: 0,
    streak: 0,
    bestStreak: 0,
    decay: 0,
    doneToday: false,
    plot: freePlot(habits),
    createdDay: day,
    history: [],
  }
}

/** Overall world health 0..1 (used for the hearts in the HUD). */
export function worldHealth(habits: Habit[]): number {
  if (!habits.length) return 1
  return habits.reduce((s, h) => s + (1 - h.decay / 4), 0) / habits.length
}

function sample(
  name: string,
  style: Style,
  category: Category,
  plot: number,
  xp: number,
  streak: number,
  decay: Decay,
): Habit {
  const history = Array.from({ length: HISTORY_LEN }, (_, i) =>
    decay > 0 ? i < HISTORY_LEN - decay && i % 3 !== 0 : i >= HISTORY_LEN - streak || i % 4 !== 0,
  )
  return {
    id: `sample-${plot}`,
    name,
    style,
    category,
    xp,
    streak,
    bestStreak: Math.max(streak, Math.round(xp * 0.6)),
    decay,
    doneToday: false,
    plot,
    createdDay: 1,
    history,
  }
}

export function sampleWorld(names: Record<string, string>): WorldState {
  return {
    version: 1,
    day: 22,
    lastRealDate: localDate(),
    settings: { shadows: true, sound: true },
    habits: [
      sample(names.read, 'cottage', 'skill', 0, 21, 12, 0),
      sample(names.water, 'tower', 'health', 1, 14, 5, 0),
      sample(names.workout, 'library', 'health', 2, 18, 0, 2),
      sample(names.meditate, 'windmill', 'health', 3, 7, 3, 0),
      sample(names.garden, 'farm', 'chores', 4, 11, 0, 1),
      sample(names.language, 'cottage', 'skill', 5, 16, 0, 3),
      sample(names.sleep, 'tower', 'health', 6, 0, 0, 4),
    ],
  }
}
