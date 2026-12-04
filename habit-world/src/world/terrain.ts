import type { Block, BlockType } from './blocks'
import { PLOT } from './buildings'

/** Distance between plot centres: 9-block plot + 4-block gap for roads. */
export const CELL = 13
const HALF = (PLOT - 1) / 2 // 4
const MARGIN = 6

/** Grid cells in spiral order: centre, then ring 1, ring 2 … so plots never move when the island grows. */
const CELLS: [number, number][] = (() => {
  const out: [number, number][] = []
  for (let ring = 0; ring <= 6; ring++) {
    const ringCells: [number, number][] = []
    for (let i = -ring; i <= ring; i++)
      for (let j = -ring; j <= ring; j++) if (Math.max(Math.abs(i), Math.abs(j)) === ring) ringCells.push([i, j])
    // start in front (+z), go round
    ringCells.sort((a, b) => {
      const aa = Math.atan2(a[0], a[1])
      const bb = Math.atan2(b[0], b[1])
      return Math.abs(aa) - Math.abs(bb) || aa - bb
    })
    out.push(...ringCells)
  }
  return out
})()

export function plotCell(index: number): [number, number] {
  return CELLS[index % CELLS.length]
}

/** World position of the plot's (0,0) corner block. */
export function plotOrigin(index: number): [number, number] {
  const [i, j] = plotCell(index)
  return [i * CELL - HALF, j * CELL - HALF]
}

export function plotCenter(index: number): [number, number] {
  const [i, j] = plotCell(index)
  return [i * CELL, j * CELL]
}

export interface Bounds {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

export function islandBounds(plots: number[]): Bounds {
  let imin = -1, imax = 1, jmin = -1, jmax = 1
  for (const p of plots) {
    const [i, j] = plotCell(p)
    imin = Math.min(imin, i); imax = Math.max(imax, i)
    jmin = Math.min(jmin, j); jmax = Math.max(jmax, j)
  }
  return {
    minX: imin * CELL - HALF - 2,
    maxX: imax * CELL + HALF + 2,
    minZ: jmin * CELL - HALF - 2,
    maxZ: jmax * CELL + HALF + 4,
  }
}

function hash2(x: number, z: number, salt: number): number {
  let h = Math.imul(x * 374761393 + z * 668265263 + salt * 2246822519, 0x27d4eb2d)
  h ^= h >>> 15
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  return ((h >>> 0) % 100000) / 100000
}

/** Smooth-ish value noise for coastline wobble. */
function vnoise(x: number, z: number, scale: number, salt: number): number {
  const fx = x / scale, fz = z / scale
  const x0 = Math.floor(fx), z0 = Math.floor(fz)
  const tx = fx - x0, tz = fz - z0
  const s = (t: number) => t * t * (3 - 2 * t)
  const a = hash2(x0, z0, salt), b = hash2(x0 + 1, z0, salt)
  const c = hash2(x0, z0 + 1, salt), d = hash2(x0 + 1, z0 + 1, salt)
  return a + (b - a) * s(tx) + (c - a) * s(tz) + (a - b - c + d) * s(tx) * s(tz)
}

export interface Terrain {
  blocks: Block[]
  bounds: Bounds
  /** outer land limits incl. coast, for camera bounds and shadows */
  extent: Bounds
}

export function buildTerrain(usedPlots: number[]): Terrain {
  const inner = islandBounds(usedPlots)
  const extent: Bounds = {
    minX: inner.minX - MARGIN - 2,
    maxX: inner.maxX + MARGIN + 2,
    minZ: inner.minZ - MARGIN - 2,
    maxZ: inner.maxZ + MARGIN + 2,
  }
  const used = new Set(usedPlots.map((p) => plotCell(p).join(',')))

  const land = (x: number, z: number) => {
    const dx = Math.max(0, inner.minX - x, x - inner.maxX)
    const dz = Math.max(0, inner.minZ - z, z - inner.maxZ)
    const d = Math.sqrt(dx * dx + dz * dz)
    return d < MARGIN - 1.5 + vnoise(x, z, 5, 3) * 3
  }

  // which cells belong to a used plot (their ground is drawn by the building)
  const inPlot = (x: number, z: number) => {
    const i = Math.round(x / CELL), j = Math.round(z / CELL)
    return used.has(`${i},${j}`) && Math.abs(x - i * CELL) <= HALF && Math.abs(z - j * CELL) <= HALF
  }
  // roads run in the gaps between plots
  const road = (x: number, z: number) => {
    if (x < inner.minX + 1 || x > inner.maxX - 1 || z < inner.minZ + 1 || z > inner.maxZ - 1) return false
    const mx = ((x % CELL) + CELL) % CELL
    const mz = ((z % CELL) + CELL) % CELL
    const onRoadZ = mz === 6 || mz === 7
    const onRoadX = mx === 6 || mx === 7
    // short driveway from each plot's front door to the road
    const drive = mx === 0 && mz === 5
    return onRoadZ || onRoadX || drive
  }
  const nearPlot = (x: number, z: number) => {
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]])
      if (inPlot(x + dx, z + dz)) return true
    return false
  }

  const blocks: Block[] = []
  const trees: [number, number][] = []
  for (let x = extent.minX; x <= extent.maxX; x++)
    for (let z = extent.minZ; z <= extent.maxZ; z++) {
      if (!land(x, z)) continue
      const edge = !land(x + 1, z) || !land(x - 1, z) || !land(x, z + 1) || !land(x, z - 1)
      if (inPlot(x, z)) continue
      const shore = edge || !land(x + 2, z) || !land(x - 2, z) || !land(x, z + 2) || !land(x, z - 2)
      let top: BlockType = 'grass'
      if (road(x, z)) top = hash2(x, z, 7) < 0.15 ? 'gravel' : 'path'
      else if (shore && vnoise(x, z, 4, 11) > 0.55) top = 'sand'
      blocks.push({ x, y: 0, z, t: top })
      if (edge) {
        blocks.push({ x, y: -1, z, t: top === 'sand' ? 'sand' : 'dirt' })
        blocks.push({ x, y: -2, z, t: 'dirt' })
        blocks.push({ x, y: -3, z, t: 'stone' })
      }
      if (top !== 'grass' || shore || nearPlot(x, z) || inPlot(x, z)) continue
      const r = hash2(x, z, 21)
      if (r < 0.035 && !trees.some(([tx, tz]) => Math.abs(tx - x) < 4 && Math.abs(tz - z) < 4)) trees.push([x, z])
      else if (r > 0.975) blocks.push({ x, y: 1, z, t: r > 0.99 ? 'flowerRed' : r > 0.982 ? 'flowerYellow' : 'flowerBlue' })
    }

  for (const [x, z] of trees) {
    const h = 3 + Math.floor(hash2(x, z, 5) * 3)
    for (let y = 1; y <= h; y++) blocks.push({ x, y, z, t: 'log' })
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -2; dx <= 2; dx++)
        for (let dz = -2; dz <= 2; dz++) {
          const rr = Math.abs(dx) + Math.abs(dz) + Math.max(0, dy) * 2
          if (rr > 3 || (dx === 0 && dz === 0 && dy < 0)) continue
          if (rr === 3 && hash2(x + dx * 7, z + dz * 5 + dy, 9) < 0.5) continue
          blocks.push({ x: x + dx, y: h + dy + 1, z: z + dz, t: 'leaves' })
        }
    blocks.push({ x, y: h + 2, z, t: 'leaves' })
  }
  return { blocks, bounds: inner, extent }
}
