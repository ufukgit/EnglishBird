import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import type { Category, Habit, Settings, Style, WorldState } from './types'
import {
  advanceDay,
  catchUpRealDays,
  createHabit,
  localDate,
  MAX_XP,
  sampleWorld,
  toggleToday,
} from './logic'
import { t } from './i18n'

export type Modal = null | 'add' | 'settings'

interface UiState {
  selectedId: string | null
  drawerOpen: boolean
  modal: Modal
  toast: { id: number; text: string } | null
  /** bump to ask the camera to fly somewhere */
  camera: { id: number; kind: 'overview' | 'focus'; habitId?: string }
}

interface Actions {
  addHabit: (name: string, style: Style, category: Category) => void
  removeHabit: (id: string) => void
  toggle: (id: string) => void
  nextDay: (forceMiss?: boolean) => void
  rollOverRealDays: () => void
  select: (id: string | null, focus?: boolean) => void
  overview: () => void
  setDrawer: (open: boolean) => void
  setModal: (m: Modal) => void
  setSetting: <K extends keyof Settings>(k: K, v: Settings[K]) => void
  loadSample: () => void
  clearAll: () => void
  showToast: (text: string) => void
}

export type Store = WorldState & UiState & Actions

const STORAGE_KEY = 'habit-world-v1'

export const useStore = create<Store>()(
  persist(
    (set, get) => ({
      ...sampleWorld(t.samples),
      selectedId: null,
      drawerOpen: typeof window !== 'undefined' ? window.innerWidth >= 700 : true,
      modal: null,
      toast: null,
      camera: { id: 0, kind: 'overview' },

      addHabit: (name, style, category) => {
        const h = createHabit(get().habits, name, style, category, get().day)
        set((s) => ({
          habits: [...s.habits, h],
          modal: null,
          selectedId: h.id,
          camera: { id: s.camera.id + 1, kind: 'focus', habitId: h.id },
        }))
      },
      removeHabit: (id) =>
        set((s) => ({
          habits: s.habits.filter((h) => h.id !== id),
          selectedId: s.selectedId === id ? null : s.selectedId,
        })),
      toggle: (id) => {
        const before = get().habits.find((h) => h.id === id)
        if (!before) return
        const after = toggleToday(before)
        set((s) => ({
          habits: s.habits.map((h) => (h.id === id ? after : h)),
          selectedId: id,
          camera: { id: s.camera.id + 1, kind: 'focus', habitId: id },
        }))
        if (after.doneToday) {
          const msg =
            after.decay < before.decay && before.decay < 4
              ? t.toastRepair(after.name)
              : after.xp === MAX_XP
                ? t.toastBuilt(after.name)
                : t.toastDone(after.name)
          get().showToast(msg)
        }
      },
      nextDay: (forceMiss = false) => {
        const w = advanceDay(get(), forceMiss)
        set({ day: w.day, habits: w.habits })
        get().showToast(forceMiss ? t.toastMiss(w.day) : t.toastDay(w.day))
      },
      rollOverRealDays: () => {
        const s = get()
        const w = catchUpRealDays(s, localDate())
        if (w !== s) set({ day: w.day, habits: w.habits, lastRealDate: w.lastRealDate })
      },
      select: (id, focus = true) =>
        set((s) => ({
          selectedId: id,
          camera: id && focus ? { id: s.camera.id + 1, kind: 'focus', habitId: id } : s.camera,
        })),
      overview: () => set((s) => ({ selectedId: null, camera: { id: s.camera.id + 1, kind: 'overview' } })),
      setDrawer: (open) => set({ drawerOpen: open }),
      setModal: (modal) => set({ modal }),
      setSetting: (k, v) => set((s) => ({ settings: { ...s.settings, [k]: v } })),
      loadSample: () =>
        set((s) => ({
          ...sampleWorld(t.samples),
          selectedId: null,
          modal: null,
          camera: { id: s.camera.id + 1, kind: 'overview' },
        })),
      clearAll: () =>
        set((s) => ({
          habits: [],
          day: 1,
          selectedId: null,
          modal: null,
          camera: { id: s.camera.id + 1, kind: 'overview' },
        })),
      showToast: (text) => set((s) => ({ toast: { id: (s.toast?.id ?? 0) + 1, text } })),
    }),
    {
      name: STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (s): WorldState => ({
        version: 1,
        day: s.day,
        lastRealDate: s.lastRealDate,
        habits: s.habits,
        settings: s.settings,
      }),
    },
  ),
)

export function useHabit(id: string | null | undefined): Habit | undefined {
  return useStore((s) => (id ? s.habits.find((h) => h.id === id) : undefined))
}
