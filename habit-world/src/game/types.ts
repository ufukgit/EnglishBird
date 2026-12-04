export type Style = 'cottage' | 'tower' | 'library' | 'windmill' | 'farm'
export type Category = 'health' | 'skill' | 'chores'

/** 0 healthy · 1 weathered · 2 damaged · 3 ruined · 4 crumbled (rubble) */
export type Decay = 0 | 1 | 2 | 3 | 4

export interface Habit {
  id: string
  name: string
  style: Style
  category: Category
  /** total completed days that count toward construction; reset when the building crumbles */
  xp: number
  streak: number
  bestStreak: number
  decay: Decay
  doneToday: boolean
  /** state before today's check, so a mistaken tap can be undone */
  undo?: { xp: number; streak: number; decay: Decay }
  /** index of the plot on the island (stable while the habit lives) */
  plot: number
  createdDay: number
  /** last 14 days, newest last: true = done */
  history: boolean[]
}

export interface Settings {
  shadows: boolean
  sound: boolean
}

export interface WorldState {
  version: 1
  day: number
  /** local calendar date (YYYY-MM-DD) the world was last rolled over at */
  lastRealDate: string
  habits: Habit[]
  settings: Settings
}
