import { useEffect, useState } from 'react'
import { useStore, useHabit } from '../game/store'
import { levelOf, MAX_XP, worldHealth } from '../game/logic'
import { t } from '../game/i18n'
import type { Category, Habit, Style } from '../game/types'
import { PixelIcon, STYLE_ICON, type IconName } from './icons'
import { sfx } from './sfx'
import { haptic } from './native'

const narrow = () => window.innerWidth < 700

export function Hud() {
  return (
    <div className="pointer-events-none fixed inset-0 select-none text-white">
      <Drawer />
      <TopRight />
      <Toast />
      <BottomBar />
      <AddHabitModal />
      <SettingsModal />
    </div>
  )
}

// ---------- drawer ----------

function Drawer() {
  const open = useStore((s) => s.drawerOpen)
  const habits = useStore((s) => s.habits)
  const setDrawer = useStore((s) => s.setDrawer)
  const [collapsed, setCollapsed] = useState(false)
  if (!open) return null
  const sorted = [...habits].sort((a, b) => a.plot - b.plot)
  return (
    <aside
      className="mc-panel pointer-events-auto absolute left-[max(8px,env(safe-area-inset-left))] top-[max(8px,env(safe-area-inset-top))] flex w-[min(330px,84vw)] flex-col"
      style={{ maxHeight: 'calc(100% - 190px - env(safe-area-inset-bottom))' }}
    >
      <div className="flex items-center justify-between border-b-2 border-black/50 px-3 py-2">
        <button
          className="flex items-center gap-2 text-[20px] tracking-wide text-shadow"
          onClick={() => setCollapsed((c) => !c)}
        >
          {t.habits}
          <span className="text-[14px] opacity-80">{collapsed ? '▼' : '▲'}</span>
        </button>
        <button className="mc-icon-btn" aria-label={t.close} onClick={() => setDrawer(false)}>
          <PixelIcon name="close" size={18} />
        </button>
      </div>
      {!collapsed && (
        <div className="flex flex-col gap-2 overflow-y-auto p-2">
          {sorted.length === 0 && <p className="p-2 text-[15px] leading-snug opacity-90">{t.noHabits}</p>}
          {sorted.map((h) => (
            <HabitRow key={h.id} h={h} />
          ))}
        </div>
      )}
    </aside>
  )
}

const STATE_COLOR = ['#7fe07a', '#e8c45a', '#f09a3e', '#f0603e', '#b0b0b0']

function statusIcon(h: Habit): IconName {
  if (h.decay >= 4) return 'skull'
  if (h.decay >= 2) return 'warn'
  return STYLE_ICON[h.style]
}

function HabitRow({ h }: { h: Habit }) {
  const selected = useStore((s) => s.selectedId === h.id)
  const select = useStore((s) => s.select)
  const toggle = useStore((s) => s.toggle)
  const setDrawer = useStore((s) => s.setDrawer)
  const lv = levelOf(h.xp)
  return (
    <div
      className={`mc-row flex items-center gap-2 px-2 py-1.5 ${selected ? 'mc-row-selected' : ''}`}
      onClick={() => {
        sfx.click()
        select(h.id)
        if (narrow()) setDrawer(false)
      }}
    >
      <div className="grid h-10 w-10 shrink-0 place-items-center">
        <PixelIcon name={statusIcon(h)} size={32} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1 text-[18px] leading-tight text-shadow">
          <span className="truncate">{h.name}</span>
          <PixelIcon name="fire" size={14} className={h.streak ? '' : 'opacity-30 grayscale'} />
          <span className="text-[15px] text-[#ffcf6b]">{h.streak}</span>
        </div>
        <div className="truncate text-[13px] leading-tight" style={{ color: STATE_COLOR[h.decay] }}>
          {h.decay > 0
            ? `${t.states[h.decay]}${h.decay < 4 ? ` · ${t.level} ${lv}` : ''}`
            : `${t.level} ${lv} ${t.styles[h.style]}${h.xp >= MAX_XP ? ' ★' : ''}`}
        </div>
        <History h={h} />
      </div>
      <CheckBox
        checked={h.doneToday}
        onChange={() => {
          toggle(h.id)
          ;(h.doneToday ? sfx.undo : sfx.complete)()
          haptic(!h.doneToday)
        }}
        label={t.completeToday}
      />
    </div>
  )
}

function History({ h }: { h: Habit }) {
  const days = [...h.history.slice(-6), h.doneToday]
  return (
    <div className="mt-0.5 flex gap-[3px]">
      {days.map((d, i) => (
        <span
          key={i}
          className="h-[6px] w-[10px] border border-black/60"
          style={{ background: d ? '#5fae3c' : i === days.length - 1 ? '#3a3a3a' : '#8e3a2a' }}
        />
      ))}
    </div>
  )
}

function CheckBox({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
  return (
    <button
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      className={`mc-check grid h-11 w-11 shrink-0 place-items-center ${checked ? 'mc-check-on' : ''}`}
      onClick={(e) => {
        e.stopPropagation()
        onChange()
      }}
    >
      {checked && <PixelIcon name="check" size={26} />}
    </button>
  )
}

// ---------- top right: day + selected info ----------

function TopRight() {
  const day = useStore((s) => s.day)
  const drawerOpen = useStore((s) => s.drawerOpen)
  const setDrawer = useStore((s) => s.setDrawer)
  if (drawerOpen && narrow()) return null
  return (
    <div className="absolute right-[max(8px,env(safe-area-inset-right))] top-[max(8px,env(safe-area-inset-top))] flex items-center gap-2">
      {!drawerOpen && (
        <button className="mc-panel pointer-events-auto px-3 py-1.5 text-[18px] text-shadow" onClick={() => setDrawer(true)}>
          {t.habits}
        </button>
      )}
      <div className="mc-panel px-3 py-1.5 text-[20px] text-shadow">
        {t.day} <span className="text-[#ffe48a]">{day}</span>
      </div>
    </div>
  )
}

function Toast() {
  const toast = useStore((s) => s.toast)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (!toast) return
    setVisible(true)
    const id = setTimeout(() => setVisible(false), 2200)
    return () => clearTimeout(id)
  }, [toast])
  if (!toast) return null
  return (
    <div
      className={`absolute left-1/2 top-[calc(max(8px,env(safe-area-inset-top))+52px)] -translate-x-1/2 transition-opacity duration-500 ${visible ? 'opacity-100' : 'opacity-0'}`}
    >
      <div className="mc-label whitespace-nowrap px-4 py-2 text-[18px]">{toast.text}</div>
    </div>
  )
}

// ---------- bottom: selected card, hearts, xp bar, hotbar ----------

function BottomBar() {
  const selectedId = useStore((s) => s.selectedId)
  return (
    <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-1.5 px-2 pb-[max(10px,env(safe-area-inset-bottom))]">
      {selectedId && <SelectedCard id={selectedId} />}
      <StatusRow />
      <Hotbar />
    </div>
  )
}

function SelectedCard({ id }: { id: string }) {
  const h = useHabit(id)
  const toggle = useStore((s) => s.toggle)
  const remove = useStore((s) => s.removeHabit)
  const select = useStore((s) => s.select)
  const drawerOpen = useStore((s) => s.drawerOpen)
  const [confirm, setConfirm] = useState(false)
  useEffect(() => setConfirm(false), [id])
  if (!h) return null
  // on phones the drawer already shows this; keep the world visible
  if (drawerOpen && narrow()) return null
  const lv = levelOf(h.xp)
  const pct = Math.round((Math.min(h.xp, MAX_XP) / MAX_XP) * 100)
  return (
    <div className="mc-panel pointer-events-auto w-[min(420px,96vw)] p-2.5">
      <div className="flex items-start gap-2">
        <PixelIcon name={statusIcon(h)} size={36} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[20px] leading-tight text-shadow">{h.name}</div>
          <div className="text-[14px] leading-tight" style={{ color: STATE_COLOR[h.decay] }}>
            {t.states[h.decay]} · {t.styles[h.style]} · {t.level} {lv}
          </div>
          <div className="mt-0.5 flex items-center gap-1 text-[14px] text-[#ffcf6b]">
            <PixelIcon name="fire" size={13} /> {h.streak} {t.streak}
            <span className="ml-2 text-white/70">
              {t.best}: {h.bestStreak}
            </span>
          </div>
        </div>
        <button className="mc-icon-btn" aria-label={t.close} onClick={() => select(null, false)}>
          <PixelIcon name="close" size={18} />
        </button>
      </div>
      <div className="mt-2 h-3 w-full border-2 border-black bg-[#2a2a2a]">
        <div className="h-full bg-[#7ec850]" style={{ width: `${pct}%`, boxShadow: 'inset 0 -3px 0 #4f8f2c' }} />
      </div>
      <div className="mt-2 flex gap-2">
        <button
          className={`mc-btn flex-1 py-2 text-[18px] ${h.doneToday ? '' : 'mc-btn-green'}`}
          onClick={() => {
            toggle(h.id)
            ;(h.doneToday ? sfx.undo : sfx.complete)()
            haptic(!h.doneToday)
          }}
        >
          {h.doneToday ? `✔ ${t.doneToday}` : h.decay >= 4 ? t.rubble : t.completeToday}
        </button>
        {confirm ? (
          <>
            <button className="mc-btn mc-btn-red px-3 text-[16px]" onClick={() => remove(h.id)}>
              {t.yes}
            </button>
            <button className="mc-btn px-3 text-[16px]" onClick={() => setConfirm(false)}>
              {t.no}
            </button>
          </>
        ) : (
          <button className="mc-btn px-3 text-[16px]" onClick={() => setConfirm(true)}>
            {t.delete}
          </button>
        )}
      </div>
    </div>
  )
}

function StatusRow() {
  const habits = useStore((s) => s.habits)
  const health = worldHealth(habits)
  const done = habits.filter((h) => h.doneToday).length
  const total = habits.length
  const points = Math.round(health * 10) // 10 half-hearts
  return (
    <div className="flex w-[min(420px,96vw)] flex-col gap-1">
      <div className="flex items-end justify-between">
        <div className="flex gap-[2px]" aria-label="world health">
          {Array.from({ length: 5 }, (_, i) => {
            const v = points - i * 2
            return <PixelIcon key={i} name={v >= 2 ? 'heart' : v === 1 ? 'heartHalf' : 'heartEmpty'} size={20} />
          })}
        </div>
        <div className="text-[16px] text-[#b8f07a] text-shadow">
          {done}/{total}
        </div>
      </div>
      <div className="relative h-[10px] border-2 border-black bg-[#1d2a12]">
        <div
          className="h-full bg-[#7ee05a] transition-[width] duration-500"
          style={{ width: total ? `${(done / total) * 100}%` : 0, boxShadow: 'inset 0 -3px 0 #4caa2c' }}
        />
      </div>
    </div>
  )
}

function Hotbar() {
  const setModal = useStore((s) => s.setModal)
  const overview = useStore((s) => s.overview)
  const nextDay = useStore((s) => s.nextDay)
  const drawerOpen = useStore((s) => s.drawerOpen)
  const setDrawer = useStore((s) => s.setDrawer)
  const [active, setActive] = useState(-1)

  const slots: { icon: IconName; label: string; short: string; badge?: string; run: () => void }[] = [
    { icon: 'plus', label: t.addHabit, short: t.hot.add, run: () => setModal('add') },
    { icon: 'map', label: t.worldOverview, short: t.hot.world, run: overview },
    { icon: 'book', label: t.drawer, short: t.hot.list, run: () => setDrawer(!drawerOpen) },
    {
      icon: 'sun',
      label: t.nextDay,
      short: t.hot.next,
      badge: '+1',
      run: () => {
        nextDay(false)
        sfx.day()
      },
    },
    {
      icon: 'miss',
      label: t.missDay,
      short: t.hot.miss,
      badge: '−1',
      run: () => {
        nextDay(true)
        sfx.miss()
        haptic(false)
      },
    },
    { icon: 'gear', label: t.settings, short: t.hot.settings, run: () => setModal('settings') },
  ]
  return (
    <div className="pointer-events-auto flex flex-col items-center">
      <div className="mb-[-3px] flex gap-[2px] border-[3px] border-b-0 border-[#0a0a0a] bg-[rgb(20_20_20/0.7)] px-[3px] pb-[3px] pt-[2px]">
        {slots.map((s, i) => (
          <div key={i} className="flex w-[54px] items-end justify-center text-center text-[11px] leading-[1.05] text-shadow sm:w-[62px] sm:text-[13px]">
            {s.short}
          </div>
        ))}
      </div>
      <div className="mc-hotbar flex gap-[2px] p-[3px]">
        {slots.map((s, i) => (
          <button
            key={i}
            aria-label={s.label}
            className={`mc-slot relative grid h-[54px] w-[54px] place-items-center sm:h-[62px] sm:w-[62px] ${active === i ? 'mc-slot-active' : ''}`}
            onClick={() => {
              setActive(i)
              sfx.click()
              s.run()
            }}
          >
            <PixelIcon name={s.icon} size={34} />
            {s.badge && (
              <span className="absolute bottom-0 right-1 text-[15px] leading-none text-white text-shadow">{s.badge}</span>
            )}
          </button>
        ))}
      </div>
    </div>
  )
}

// ---------- modals ----------

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div
      className="pointer-events-auto absolute inset-0 flex items-start justify-center overflow-y-auto bg-black/40 px-3 pb-6 pt-[max(16px,env(safe-area-inset-top))] sm:items-center"
      onClick={onClose}
    >
      <div className="mc-wood w-[min(440px,100%)]" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-3 py-2">
          <h2 className="text-[24px] tracking-wider text-[#fff3d6] text-shadow">{title}</h2>
          <button className="mc-icon-btn" aria-label={t.close} onClick={onClose}>
            <PixelIcon name="close" size={20} />
          </button>
        </div>
        <div className="mc-parchment m-2 mt-0 p-3">{children}</div>
      </div>
    </div>
  )
}

const CATEGORIES: Category[] = ['health', 'skill', 'chores']
const STYLES: Style[] = ['cottage', 'tower', 'library', 'windmill', 'farm']

function AddHabitModal() {
  const open = useStore((s) => s.modal === 'add')
  const setModal = useStore((s) => s.setModal)
  const add = useStore((s) => s.addHabit)
  const [name, setName] = useState('')
  const [cat, setCat] = useState<Category>('health')
  const [style, setStyle] = useState<Style>('cottage')
  useEffect(() => {
    if (open) {
      setName('')
      setCat('health')
      setStyle('cottage')
    }
  }, [open])
  if (!open) return null
  const valid = name.trim().length > 0
  return (
    <Modal title={t.addHabit.toUpperCase()} onClose={() => setModal(null)}>
      <h3 className="mb-1.5 text-[18px]">{t.chooseType}</h3>
      <div className="grid grid-cols-3 gap-2">
        {CATEGORIES.map((c) => (
          <button
            key={c}
            className={`mc-choice px-1 py-2 text-[15px] leading-tight ${cat === c ? 'mc-choice-on' : ''}`}
            onClick={() => setCat(c)}
          >
            <span className="mx-auto mb-1 grid h-5 w-5 place-items-center border-2 border-[#3b2a1a] bg-[#7a6a55]">
              {cat === c && <PixelIcon name="check" size={16} />}
            </span>
            {t.categories[c]}
          </button>
        ))}
      </div>
      <label className="mt-3 block">
        <span className="mb-1 block text-[18px]">{t.habitName}</span>
        <input
          className="mc-input w-full px-3 py-2.5 text-[18px]"
          value={name}
          maxLength={40}
          placeholder={t.namePlaceholder}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && valid) add(name, style, cat)
          }}
        />
      </label>
      <h3 className="mb-1.5 mt-3 text-[18px]">{t.chooseStyle}</h3>
      <div className="grid grid-cols-3 gap-2">
        {STYLES.map((s) => (
          <button
            key={s}
            className={`mc-choice flex flex-col items-center gap-1 px-1 py-2 text-[14px] ${style === s ? 'mc-choice-on' : ''}`}
            onClick={() => setStyle(s)}
          >
            <PixelIcon name={STYLE_ICON[s]} size={44} />
            {t.styles[s]}
          </button>
        ))}
      </div>
      <button
        disabled={!valid}
        className="mc-btn mc-btn-green mt-4 w-full py-3 text-[22px] tracking-wider disabled:opacity-50"
        onClick={() => {
          add(name, style, cat)
          sfx.complete()
        }}
      >
        {t.build}
      </button>
    </Modal>
  )
}

function SettingsModal() {
  const open = useStore((s) => s.modal === 'settings')
  const setModal = useStore((s) => s.setModal)
  const settings = useStore((s) => s.settings)
  const setSetting = useStore((s) => s.setSetting)
  const loadSample = useStore((s) => s.loadSample)
  const clearAll = useStore((s) => s.clearAll)
  const nextDay = useStore((s) => s.nextDay)
  const [confirm, setConfirm] = useState(false)
  useEffect(() => setConfirm(false), [open])
  if (!open) return null
  const Toggle = ({ k, label }: { k: 'shadows' | 'sound'; label: string }) => (
    <button className="mc-choice flex w-full items-center justify-between px-3 py-2 text-[18px]" onClick={() => setSetting(k, !settings[k])}>
      <span>{label}</span>
      <span className={settings[k] ? 'text-[#2f7a1f]' : 'text-[#8e2a20]'}>{settings[k] ? t.on : t.off}</span>
    </button>
  )
  return (
    <Modal title={t.settings.toUpperCase()} onClose={() => setModal(null)}>
      <div className="flex flex-col gap-2">
        <Toggle k="shadows" label={t.shadows} />
        <Toggle k="sound" label={t.sound} />
        <h3 className="mt-2 text-[18px]">{t.debug}</h3>
        <button className="mc-btn py-2 text-[17px]" onClick={() => nextDay(false)}>
          ☀ {t.nextDay} <span className="block text-[12px] opacity-80">{t.nextDayHint}</span>
        </button>
        <button className="mc-btn py-2 text-[17px]" onClick={() => nextDay(true)}>
          ✖ {t.missDay} <span className="block text-[12px] opacity-80">{t.missDayHint}</span>
        </button>
        <button className="mc-btn py-2 text-[17px]" onClick={loadSample}>
          {t.resetSample}
        </button>
        {confirm ? (
          <div className="flex flex-col gap-2">
            <p className="text-[15px]">{t.clearConfirm}</p>
            <div className="flex gap-2">
              <button className="mc-btn mc-btn-red flex-1 py-2 text-[17px]" onClick={clearAll}>
                {t.yes}
              </button>
              <button className="mc-btn flex-1 py-2 text-[17px]" onClick={() => setConfirm(false)}>
                {t.no}
              </button>
            </div>
          </div>
        ) : (
          <button className="mc-btn mc-btn-red py-2 text-[17px]" onClick={() => setConfirm(true)}>
            {t.clearAll}
          </button>
        )}
      </div>
    </Modal>
  )
}
