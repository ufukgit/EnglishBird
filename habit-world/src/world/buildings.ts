import type { Decay, Style } from '../game/types'
import { DEFS, type Block, type BlockType } from './blocks'

/**
 * Buildings are generated, not modelled: each style writes a full blueprint on a 9×9 plot
 * (x,z in 0..8, ground at y=0, building from y=1). Every block carries a build phase; the blueprint
 * is sorted bottom-up per phase and the habit's progress reveals the first N blocks, so each completed
 * day visibly adds blocks. Decay is then applied deterministically per cell.
 */

export const PLOT = 9

interface Entry extends Block {
  phase: number
}

class Blueprint {
  list: Entry[] = []
  put(x: number, y: number, z: number, t: BlockType, phase: number) {
    if (x < -1 || z < -1 || x > PLOT || z > PLOT) return
    this.list.push({ x, y, z, t, phase })
  }
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, t: BlockType, phase: number) {
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) this.put(x, y, z, t, phase)
  }
  /** rectangular ring of walls; `corner` for the corner columns */
  ring(x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, t: BlockType, phase: number, corner?: BlockType) {
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++)
        for (let z = z0; z <= z1; z++) {
          if (x !== x0 && x !== x1 && z !== z0 && z !== z1) continue
          const isCorner = (x === x0 || x === x1) && (z === z0 || z === z1)
          this.put(x, y, z, isCorner && corner ? corner : t, phase)
        }
  }
}

export interface Extras {
  smoke?: [number, number, number]
  blades?: { pos: [number, number, number]; radius: number }
}

export interface BuildingModel {
  blocks: Block[]
  extras: Extras
  /** world-space height of the tallest block, for camera framing and labels */
  top: number
}

// ---------- blueprints ----------

type Variant = { roof: BlockType; slab: BlockType; wall: BlockType; accent: BlockType }

const VARIANTS: Variant[] = [
  { roof: 'roof', slab: 'slabRoof', wall: 'plaster', accent: 'woolRed' },
  { roof: 'roofBlue', slab: 'slabRoofDark', wall: 'planks', accent: 'woolPurple' },
  { roof: 'roofDark', slab: 'slabRoofDark', wall: 'plaster', accent: 'woolRed' },
]

function cottage(v: Variant): { bp: Blueprint; extras: Extras } {
  const b = new Blueprint()
  // 0 foundation
  b.box(1, 1, 2, 7, 1, 6, 'cobble', 0)
  b.put(4, 0, 7, 'path', 0)
  b.put(4, 0, 8, 'path', 0)
  // 1 walls: stone base row, timber frame above
  b.ring(1, 2, 7, 6, 2, 2, 'cobble', 1, 'log')
  b.ring(1, 2, 7, 6, 3, 4, v.wall, 1, 'log')
  for (const x of [4]) for (const y of [3, 4]) b.put(x, y, 2, 'log', 1)
  // door + windows
  b.put(4, 2, 6, 'darkPlanks', 1)
  b.put(4, 3, 6, 'darkPlanks', 1)
  for (const [x, z] of [
    [2, 6], [6, 6], [1, 4], [7, 4], [3, 2], [5, 2],
  ])
    b.put(x, 3, z, 'glass', 1)
  // 2 upper floor band
  b.ring(1, 2, 7, 6, 5, 5, 'darkLog', 2)
  // gable walls
  b.box(1, 6, 3, 1, 6, 5, v.wall, 2)
  b.box(7, 6, 3, 7, 6, 5, v.wall, 2)
  b.put(1, 7, 4, v.wall, 2)
  b.put(7, 7, 4, v.wall, 2)
  b.put(1, 6, 4, 'glass', 2)
  b.put(7, 6, 4, 'glass', 2)
  // 3 roof: gable along x, sloping toward ±z
  for (let i = 0; i < 4; i++) {
    const y = 5 + i
    for (let x = 0; x <= 8; x++) {
      if (i < 3) {
        b.put(x, y, 1 + i, v.roof, 3)
        b.put(x, y, 7 - i, v.roof, 3)
      } else b.put(x, y, 4, v.slab, 3)
    }
  }
  // 4 details: chimney, lanterns, flower beds, fence
  b.box(6, 6, 3, 6, 9, 3, 'cobble', 4)
  b.put(3, 3, 7, 'lantern', 4)
  b.put(5, 3, 7, 'lantern', 4)
  ;[1, 2, 6, 7].forEach((x, i) => b.put(x, 1, 7, i % 2 ? 'flowerRed' : 'flowerYellow', 4))
  for (const x of [0, 1, 2, 6, 7, 8]) b.put(x, 1, 8, 'fence', 4)
  // 5 garden + bushes
  b.put(0, 1, 1, 'leaves', 5)
  b.put(8, 1, 1, 'leaves', 5)
  b.put(0, 1, 6, 'leaves', 5)
  b.put(8, 1, 5, 'flowerBlue', 5)
  b.put(8, 1, 6, 'flowerRed', 5)
  return { bp: b, extras: { smoke: [6, 10.2, 3] } }
}

function tower(v: Variant): { bp: Blueprint; extras: Extras } {
  const b = new Blueprint()
  b.box(2, 1, 2, 6, 1, 6, 'cobble', 0)
  b.put(4, 0, 7, 'path', 0)
  b.put(4, 0, 8, 'path', 0)
  b.ring(2, 2, 6, 6, 2, 6, 'stoneBrick', 1, 'cobble')
  b.put(4, 2, 6, 'darkPlanks', 1)
  b.put(4, 3, 6, 'darkPlanks', 1)
  b.put(4, 4, 6, 'stoneBrick', 1)
  for (const y of [5]) for (const [x, z] of [[4, 2], [2, 4], [6, 4]]) b.put(x, y, z, 'glass', 1)
  b.ring(2, 2, 6, 6, 7, 11, 'stoneBrick', 2, 'cobble')
  for (const y of [8, 10]) for (const [x, z] of [[4, 6], [4, 2], [2, 4], [6, 4]]) b.put(x, y, z, 'glass', 2)
  // 3 overhanging walkway + crenellations
  b.ring(1, 1, 7, 7, 12, 12, 'stoneBrick', 3)
  b.box(2, 12, 2, 6, 12, 6, 'planks', 3)
  for (let x = 1; x <= 7; x++)
    for (let z = 1; z <= 7; z++) {
      const edge = x === 1 || x === 7 || z === 1 || z === 7
      if (edge && (x + z) % 2 === 0) b.put(x, 13, z, 'stoneBrick', 3)
    }
  // 4 banners + lanterns
  for (const x of [3, 5]) for (const y of [8, 9, 10]) b.put(x, y, 7, v.accent, 4)
  for (const z of [3, 5]) for (const y of [8, 9]) b.put(7, y, z, v.accent, 4)
  b.put(3, 3, 7, 'lantern', 4)
  b.put(5, 3, 7, 'lantern', 4)
  // 5 flag
  b.box(4, 13, 4, 4, 16, 4, 'fence', 5)
  b.put(5, 16, 4, v.accent, 5)
  b.put(6, 16, 4, v.accent, 5)
  b.put(5, 15, 4, v.accent, 5)
  b.put(4, 13, 4, 'gold', 5)
  return { bp: b, extras: {} }
}

function library(): { bp: Blueprint; extras: Extras } {
  const b = new Blueprint()
  b.box(0, 1, 1, 8, 1, 7, 'stoneBrick', 0)
  b.put(4, 1, 8, 'cobble', 0)
  b.put(4, 0, 8, 'path', 0)
  b.ring(1, 2, 7, 6, 2, 5, 'brick', 1, 'stoneBrick')
  b.put(4, 2, 6, 'darkPlanks', 1)
  b.put(4, 3, 6, 'darkPlanks', 1)
  for (const x of [2, 6]) for (const y of [3, 4]) b.put(x, y, 6, 'glass', 1)
  for (const z of [3, 4, 5]) for (const y of [3, 4]) {
    b.put(1, y, z, z === 4 ? 'glass' : 'bookshelf', 1)
    b.put(7, y, z, z === 4 ? 'glass' : 'bookshelf', 1)
  }
  for (const x of [3, 5]) for (const y of [3, 4]) b.put(x, y, 2, 'bookshelf', 1)
  // 2 front columns + cornice
  for (const x of [1, 7]) b.box(x, 2, 7, x, 5, 7, 'stoneBrick', 2)
  b.ring(1, 2, 7, 6, 6, 6, 'stoneBrick', 2)
  // 3 stepped hip roof
  b.ring(0, 1, 8, 7, 7, 7, 'roofDark', 3)
  b.ring(1, 2, 7, 6, 8, 8, 'roofDark', 3)
  b.ring(2, 3, 6, 5, 9, 9, 'roofDark', 3)
  b.box(3, 10, 4, 5, 10, 4, 'slabRoofDark', 3)
  b.box(1, 7, 7, 7, 7, 7, 'roofDark', 3)
  // 4 lanterns, steps, bushes
  b.put(3, 4, 7, 'lantern', 4)
  b.put(5, 4, 7, 'lantern', 4)
  b.put(0, 2, 7, 'leaves', 4)
  b.put(8, 2, 7, 'leaves', 4)
  // 5 rooftop lantern + banners
  b.put(4, 11, 4, 'gold', 5)
  for (const y of [4, 5]) {
    b.put(2, y, 7, 'woolPurple', 5)
    b.put(6, y, 7, 'woolPurple', 5)
  }
  return { bp: b, extras: {} }
}

function windmill(): { bp: Blueprint; extras: Extras } {
  const b = new Blueprint()
  b.box(2, 1, 2, 6, 1, 6, 'cobble', 0)
  b.put(4, 0, 7, 'path', 0)
  b.put(4, 0, 8, 'path', 0)
  b.ring(2, 2, 6, 6, 2, 4, 'cobble', 1, 'stoneBrick')
  b.put(4, 2, 6, 'darkPlanks', 1)
  b.put(4, 3, 6, 'darkPlanks', 1)
  b.put(2, 3, 4, 'glass', 1)
  b.put(6, 3, 4, 'glass', 1)
  b.ring(2, 2, 6, 6, 5, 9, 'plaster', 2, 'darkLog')
  b.put(4, 6, 6, 'glass', 2)
  b.put(2, 7, 4, 'glass', 2)
  b.put(6, 7, 4, 'glass', 2)
  b.ring(1, 1, 7, 7, 5, 5, 'darkPlanks', 2)
  b.ring(2, 2, 6, 6, 10, 10, 'roofDark', 3)
  b.ring(1, 1, 7, 7, 10, 10, 'slabRoofDark', 3)
  b.ring(3, 3, 5, 5, 11, 11, 'roofDark', 3)
  b.put(4, 12, 4, 'roofDark', 3)
  b.box(4, 11, 4, 4, 11, 4, 'roofDark', 3)
  b.put(4, 8, 7, 'darkLog', 4)
  b.put(1, 1, 7, 'hay', 4)
  b.put(1, 2, 7, 'hay', 4)
  b.put(0, 1, 7, 'hay', 4)
  b.put(3, 3, 7, 'lantern', 4)
  for (const z of [0, 1, 2]) b.put(8, 1, z, 'fence', 5)
  for (const x of [6, 7]) b.put(x, 1, 0, 'fence', 5)
  b.put(7, 1, 1, 'flowerYellow', 5)
  return { bp: b, extras: { blades: { pos: [4, 8, 7.65], radius: 5.5 } } }
}

function farm(): { bp: Blueprint; extras: Extras } {
  const b = new Blueprint()
  // 0 tilled field with an irrigation row
  for (let x = 1; x <= 6; x++)
    for (let z = 1; z <= 5; z++) b.put(x, 0, z, z === 3 ? 'water' : 'farmland', 0)
  // 1 sprouts
  for (let x = 1; x <= 6; x++) for (const z of [1, 2, 4, 5]) b.put(x, 1, z, 'sprout', 1)
  // 2 barn walls
  b.ring(5, 6, 8, 8, 1, 3, 'darkPlanks', 2, 'log')
  b.put(6, 1, 6, 'darkPlanks', 2)
  b.put(7, 2, 6, 'glass', 2)
  // 3 barn roof
  for (let x = 4; x <= 8; x++) {
    b.put(x, 4, 6, 'roof', 3)
    b.put(x, 4, 8, 'roof', 3)
    b.put(x, 5, 7, 'slabRoof', 3)
  }
  b.put(5, 4, 7, 'planks', 3)
  b.put(8, 4, 7, 'planks', 3)
  // 4 ripe wheat (replaces sprouts), fence, hay
  for (let x = 1; x <= 6; x++) for (const z of [1, 2, 4, 5]) b.put(x, 1, z, 'wheat', 4)
  for (let x = 0; x <= 7; x++) b.put(x, 1, 0, 'fence', 4)
  for (let z = 1; z <= 6; z++) b.put(0, 1, z, 'fence', 4)
  b.put(3, 1, 7, 'hay', 4)
  b.put(2, 1, 7, 'hay', 4)
  b.put(3, 2, 7, 'hay', 4)
  // 5 scarecrow-ish post with lantern, flowers
  b.put(7, 1, 3, 'fence', 5)
  b.put(7, 2, 3, 'fence', 5)
  b.put(7, 3, 3, 'lantern', 5)
  b.put(1, 1, 7, 'flowerRed', 5)
  b.put(1, 1, 8, 'flowerYellow', 5)
  return { bp: b, extras: {} }
}

// ---------- helpers ----------

function hash(x: number, y: number, z: number, salt: number): number {
  let h = Math.imul(x * 73856093 ^ y * 19349663 ^ z * 83492791 ^ salt * 2654435761, 0x9e3779b1)
  h ^= h >>> 15
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  return ((h >>> 0) % 10000) / 10000
}

const cellKey = (x: number, y: number, z: number) => `${x},${y},${z}`

function ordered(bp: Blueprint): Entry[] {
  return bp.list
    .map((e, i) => ({ e, i }))
    .sort((a, b) => {
      const A = a.e
      const B = b.e
      if (A.phase !== B.phase) return A.phase - B.phase
      if (A.y !== B.y) return A.y - B.y
      // within a layer go around the centre, like someone walking the walls
      const ang = (e: Entry) => Math.atan2(e.z - 4, e.x - 4)
      const d = ang(A) - ang(B)
      return d !== 0 ? d : a.i - b.i
    })
    .map((x) => x.e)
}

/** Later entries for the same cell win (sprouts → wheat, wall → glass). */
function resolve(entries: Entry[]): Block[] {
  const m = new Map<string, Block>()
  for (const e of entries) m.set(cellKey(e.x, e.y, e.z), { x: e.x, y: e.y, z: e.z, t: e.t })
  return [...m.values()]
}

const MOSS: Partial<Record<BlockType, BlockType>> = {
  cobble: 'mossyCobble',
  stoneBrick: 'mossyStoneBrick',
  brick: 'mossyBrick',
  planks: 'rottenPlanks',
  darkPlanks: 'rottenPlanks',
}
const ROOFS = new Set<BlockType>(['roof', 'roofDark', 'roofBlue', 'slabRoof', 'slabRoofDark'])
const STONY = new Set<BlockType>([
  'cobble', 'mossyCobble', 'stoneBrick', 'mossyStoneBrick', 'brick', 'mossyBrick', 'plaster',
])
const FRAGILE = new Set<BlockType>(['flowerRed', 'flowerYellow', 'flowerBlue', 'woolRed', 'woolPurple', 'woolWhite', 'gold'])

function applyDecay(blocks: Block[], decay: Decay, salt: number): Block[] {
  if (decay === 0) return blocks
  const maxY = blocks.reduce((m, b) => Math.max(m, b.y), 1)
  const mossP = [0, 0.25, 0.45, 0.65][decay]
  const roofP = [0, 0, 0.35, 0.8][decay]
  const glassP = [0, 0.1, 0.6, 1][decay]
  const crackP = [0, 0.06, 0.18, 0.3][decay]
  const vineP = [0, 0.1, 0.2, 0.32][decay]
  const out: Block[] = []
  for (const b of blocks) {
    const r = (k: number) => hash(b.x, b.y, b.z, salt * 7 + k)
    if (b.y <= 0) {
      out.push(b)
      continue
    }
    let t = b.t
    if (ROOFS.has(t) && r(1) < roofP) continue
    if (t === 'glass' && r(2) < glassP) continue
    if (FRAGILE.has(t) && r(3) < [0, 0.2, 0.6, 1][decay]) continue
    if (t === 'wheat' && decay >= 2) t = r(4) < 0.5 ? 'sprout' : t
    if ((t === 'wheat' || t === 'sprout') && r(5) < [0, 0, 0.3, 0.8][decay]) continue
    if (t === 'lantern' && decay >= 2) t = 'lanternOff'
    if (decay >= 3) {
      // the upper part collapses, the rest gets holes
      if (b.y > Math.max(3, maxY * 0.5) && r(6) < 0.7) continue
      if (b.y > 1 && r(7) < 0.15) continue
    }
    const moss = MOSS[t]
    if (moss && r(8) < mossP) t = moss
    out.push({ ...b, t })
    const def = DEFS[t]
    const solid = !def.size && !def.transparent && !def.alphaTest
    if (solid && STONY.has(t) && r(9) < crackP) out.push({ ...b, t: 'crack' })
    if (solid && !ROOFS.has(t) && b.y >= 2 && r(10) < vineP) out.push({ ...b, t: 'vine' })
  }
  // overgrowth around the base
  if (decay >= 2) {
    for (let x = 0; x < PLOT; x++)
      for (let z = 0; z < PLOT; z++) {
        if (hash(x, 1, z, salt + 99) < 0.07 * (decay - 1) && !out.some((b) => b.x === x && b.z === z && b.y === 1))
          out.push({ x, y: 1, z, t: 'leaves' })
      }
  }
  return out
}

function rubble(full: Block[], salt: number): Block[] {
  const foot = new Set<string>()
  for (const b of full) if (b.y >= 1 && b.y <= 3 && !DEFS[b.t].size) foot.add(`${b.x},${b.z}`)
  const out: Block[] = []
  const mats: BlockType[] = ['mossyCobble', 'gravel', 'cobble', 'mossyCobble', 'rottenPlanks']
  for (const k of foot) {
    const [x, z] = k.split(',').map(Number)
    const r1 = hash(x, 1, z, salt)
    if (r1 < 0.6) out.push({ x, y: 1, z, t: mats[Math.floor(hash(x, 2, z, salt) * mats.length)] })
    if (r1 < 0.18) out.push({ x, y: 2, z, t: mats[Math.floor(hash(x, 3, z, salt) * mats.length)] })
  }
  // one stubborn corner still standing
  const corner = [...foot].map((k) => k.split(',').map(Number)).sort((a, b) => a[0] + a[1] - (b[0] + b[1]))[0]
  if (corner) for (let y = 1; y <= 3; y++) out.push({ x: corner[0], y, z: corner[1], t: 'mossyCobble' })
  if (corner) out.push({ x: corner[0], y: 2, z: corner[1], t: 'vine' })
  for (let x = 0; x < PLOT; x++)
    for (let z = 0; z < PLOT; z++)
      if (!foot.has(`${x},${z}`) && hash(x, 9, z, salt) < 0.06) out.push({ x, y: 1, z, t: 'leaves' })
  return out
}

function ground(decay: Decay, salt: number): Block[] {
  const out: Block[] = []
  for (let x = 0; x < PLOT; x++)
    for (let z = 0; z < PLOT; z++) {
      let t: BlockType = 'grass'
      if (decay >= 3 && hash(x, 0, z, salt + 5) < (decay - 2) * 0.25) t = hash(x, 0, z, salt + 6) < 0.5 ? 'dirt' : 'gravel'
      out.push({ x, y: 0, z, t })
    }
  return out
}

function scaffolding(visible: Block[]): Block[] {
  const solids = visible.filter((b) => b.y >= 1 && !DEFS[b.t].size)
  if (!solids.length) return []
  let x0 = 99, x1 = -99, z0 = 99, z1 = -99, top = 1
  for (const b of solids) {
    x0 = Math.min(x0, b.x); x1 = Math.max(x1, b.x)
    z0 = Math.min(z0, b.z); z1 = Math.max(z1, b.z)
    top = Math.max(top, b.y)
  }
  const out: Block[] = []
  const occupied = new Set(visible.map((b) => cellKey(b.x, b.y, b.z)))
  for (const [x, z] of [[x0 - 1, z0 - 1], [x1 + 1, z0 - 1], [x0 - 1, z1 + 1], [x1 + 1, z1 + 1]]) {
    const cx = Math.max(0, Math.min(PLOT - 1, x))
    const cz = Math.max(0, Math.min(PLOT - 1, z))
    for (let y = 1; y <= top; y++) if (!occupied.has(cellKey(cx, y, cz))) out.push({ x: cx, y, z: cz, t: 'scaffold' })
  }
  return out
}

const GENERATORS: Record<Style, (v: Variant) => { bp: Blueprint; extras: Extras }> = {
  cottage,
  tower,
  library: () => library(),
  windmill: () => windmill(),
  farm: () => farm(),
}

const fullCache = new Map<string, { order: Entry[]; extras: Extras }>()
function blueprintFor(style: Style, variant: number) {
  const k = `${style}:${variant}`
  let v = fullCache.get(k)
  if (!v) {
    const { bp, extras } = GENERATORS[style](VARIANTS[variant % VARIANTS.length])
    v = { order: ordered(bp), extras }
    fullCache.set(k, v)
  }
  return v
}

/** Number of blueprint blocks for a style (for tests / stats). */
export function blueprintSize(style: Style): number {
  return blueprintFor(style, 0).order.length
}

export function buildModel(style: Style, progress: number, decay: Decay, seed: number): BuildingModel {
  const variant = Math.abs(seed) % VARIANTS.length
  const { order, extras } = blueprintFor(style, variant)
  let blocks: Block[]
  const showExtras: Extras = {}
  if (decay >= 4) {
    blocks = [...ground(decay, seed), ...rubble(resolve(order), seed)]
  } else {
    const n = Math.round(order.length * Math.max(0, Math.min(1, progress)))
    const visible = resolve(order.slice(0, n))
    const decayed = applyDecay(visible, decay, seed)
    const covered = new Set(decayed.filter((b) => b.y === 0).map((b) => `${b.x},${b.z}`))
    blocks = [...ground(decay, seed).filter((b) => !covered.has(`${b.x},${b.z}`)), ...decayed]
    if (progress > 0 && progress < 1 && decay < 3) blocks.push(...scaffolding(visible))
    // an empty plot is staked out so a brand-new habit is visible on the island
    if (n === 0) for (const [x, z] of [[0, 0], [8, 0], [0, 8], [8, 8]]) blocks.push({ x, y: 1, z, t: 'fence' })
    const has = (x: number, y: number, z: number) => visible.some((b) => b.x === x && b.y === y && b.z === z)
    if (extras.smoke && decay < 2 && has(extras.smoke[0], Math.floor(extras.smoke[1]) - 1, extras.smoke[2]))
      showExtras.smoke = extras.smoke
    if (extras.blades && decay < 3 && progress >= 0.85) showExtras.blades = extras.blades
  }
  const top = blocks.reduce((m, b) => Math.max(m, b.y), 1)
  return { blocks, extras: showExtras, top }
}
