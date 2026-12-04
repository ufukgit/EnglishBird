import * as THREE from 'three'

/** Procedural 16×16 pixel textures, so the app ships no image assets and works offline. */

export type RGB = [number, number, number]
type Painter = (px: Pixels, rnd: () => number) => void

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const S = 16

class Pixels {
  data = new Uint8ClampedArray(S * S * 4)
  set(x: number, y: number, c: RGB, a = 255) {
    if (x < 0 || y < 0 || x >= S || y >= S) return
    // DataTexture rows start at the bottom; painters think top-down
    const i = ((S - 1 - y) * S + x) * 4
    this.data[i] = c[0]
    this.data[i + 1] = c[1]
    this.data[i + 2] = c[2]
    this.data[i + 3] = a
  }
}

function shade(c: RGB, f: number): RGB {
  return [c[0] * f, c[1] * f, c[2] * f]
}

function hex(h: string): RGB {
  const n = parseInt(h.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function noise(base: RGB, amount = 0.12): Painter {
  return (px, r) => {
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) px.set(x, y, shade(base, 1 - amount + r() * amount * 2))
  }
}

function speckle(c: RGB, chance: number): Painter {
  return (px, r) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (r() < chance) px.set(x, y, shade(c, 0.9 + r() * 0.2))
  }
}

function both(...ps: Painter[]): Painter {
  return (px, r) => ps.forEach((p) => p(px, r))
}

const C = {
  grass: hex('#5fae3c'),
  grassDark: hex('#4a9230'),
  dirt: hex('#86603d'),
  dirtDark: hex('#6b4a2c'),
  stone: hex('#8c8c8c'),
  cobble: hex('#7d7d7d'),
  brick: hex('#a4533c'),
  mortar: hex('#b9ae9f'),
  plank: hex('#b8865a'),
  darkPlank: hex('#6e4a2c'),
  bark: hex('#6b4b2e'),
  darkBark: hex('#3f2c1b'),
  plaster: hex('#e8e0cc'),
  roof: hex('#a33b2e'),
  roofDark: hex('#4d4a5c'),
  roofBlue: hex('#3d5a8c'),
  leaves: hex('#3f8f2c'),
  moss: hex('#4f7d2a'),
  sand: hex('#e3d39a'),
  gravel: hex('#8a8279'),
  path: hex('#b79a62'),
  wheat: hex('#d9b94a'),
  water: hex('#3b7fd1'),
}

const grassTop = both(noise(C.grass, 0.1), speckle(C.grassDark, 0.18))
const dirt = both(noise(C.dirt, 0.12), speckle(C.dirtDark, 0.15))
const grassSide: Painter = (px, r) => {
  dirt(px, r)
  for (let x = 0; x < S; x++) {
    const h = 3 + Math.floor(r() * 2.4)
    for (let y = 0; y < h; y++) px.set(x, y, shade(C.grass, 0.88 + r() * 0.2))
  }
}

const stone = both(noise(C.stone, 0.1), speckle(hex('#727272'), 0.12))

const cobble: Painter = (px, r) => {
  // irregular stones: jittered cells with dark seams
  const pts = Array.from({ length: 11 }, () => [r() * S, r() * S, 0.75 + r() * 0.4] as const)
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      let d1 = 1e9,
        d2 = 1e9,
        k = 0
      for (let i = 0; i < pts.length; i++) {
        for (const ox of [-S, 0, S])
          for (const oy of [-S, 0, S]) {
            const d = (x - pts[i][0] - ox) ** 2 + (y - pts[i][1] - oy) ** 2
            if (d < d1) {
              d2 = d1
              d1 = d
              k = i
            } else if (d < d2) d2 = d
          }
      }
      const seam = Math.sqrt(d2) - Math.sqrt(d1) < 1.1
      px.set(x, y, seam ? shade(C.cobble, 0.55) : shade(C.cobble, pts[k][2] + r() * 0.08))
    }
}

function bricks(c: RGB, m: RGB, rowH: number, w: number): Painter {
  return (px, r) => {
    for (let y = 0; y < S; y++) {
      const row = Math.floor(y / rowH)
      const off = row % 2 ? w / 2 : 0
      for (let x = 0; x < S; x++) {
        const mortar = y % rowH === rowH - 1 || (x + off) % w === w - 1
        px.set(x, y, mortar ? shade(m, 0.92 + r() * 0.1) : shade(c, 0.85 + r() * 0.2 + (row % 3) * 0.03))
      }
    }
  }
}

function planks(c: RGB): Painter {
  return (px, r) => {
    for (let y = 0; y < S; y++) {
      const board = Math.floor(y / 4)
      const seamX = (board * 7 + 5) % S
      for (let x = 0; x < S; x++) {
        let f = 0.9 + r() * 0.1 + (board % 2) * 0.05
        if (y % 4 === 3) f = 0.62
        else if (x === seamX) f = 0.7
        else if (y % 4 === 1 && r() < 0.15) f *= 0.88
        px.set(x, y, shade(c, f))
      }
    }
  }
}

function logSide(c: RGB): Painter {
  return (px, r) => {
    for (let x = 0; x < S; x++) {
      const stripe = 0.8 + ((x * 5) % 3) * 0.1
      for (let y = 0; y < S; y++) px.set(x, y, shade(c, stripe + r() * 0.12 - (r() < 0.08 ? 0.25 : 0)))
    }
  }
}

function logTop(bark: RGB): Painter {
  return (px, r) => {
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5))
        if (d > 6.5) px.set(x, y, shade(bark, 0.9 + r() * 0.1))
        else px.set(x, y, shade(C.plank, Math.floor(d) % 2 ? 0.95 : 0.8))
      }
  }
}

function shingles(c: RGB): Painter {
  return (px, r) => {
    for (let y = 0; y < S; y++) {
      const row = Math.floor(y / 4)
      for (let x = 0; x < S; x++) {
        const edge = y % 4 === 3 || (x + row * 2) % 4 === 0
        px.set(x, y, shade(c, edge ? 0.68 : 0.9 + r() * 0.14 + (y % 4) * 0.03))
      }
    }
  }
}

const glass: Painter = (px) => {
  const frame = hex('#e9f6ff')
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const border = x === 0 || y === 0 || x === S - 1 || y === S - 1
      const cross = x === 7 || x === 8 || y === 7 || y === 8
      if (border) px.set(x, y, hex('#5b4630'))
      else if (cross) px.set(x, y, shade(hex('#5b4630'), 1.1))
      else if (x + y === 6 || x + y === 18 || x + y === 7) px.set(x, y, frame, 220)
      else px.set(x, y, hex('#9fd3f2'), 120)
    }
}

const leaves: Painter = (px, r) => {
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      if (r() < 0.12) px.set(x, y, [0, 0, 0], 0)
      else px.set(x, y, shade(C.leaves, 0.7 + r() * 0.45))
    }
}

const lantern = (lit: boolean): Painter => (px, r) => {
  const frame = hex('#2e2a26')
  const glow = lit ? hex('#ffd36b') : hex('#5a5048')
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const border = x < 2 || y < 2 || x > 13 || y > 13 || x === 7 || x === 8
      px.set(x, y, border ? shade(frame, 0.9 + r() * 0.2) : shade(glow, 0.85 + r() * 0.2))
    }
}

const bookshelf: Painter = (px, r) => {
  planks(C.plank)(px, r)
  const books = ['#8e2f2f', '#2f5c8e', '#3b7a3b', '#c49a3a', '#6b3f8e', '#2e2e2e', '#b36b2f']
  for (const top of [2, 9]) {
    for (let x = 1; x < S - 1; ) {
      const w = 1 + Math.floor(r() * 2)
      const h = 4 + Math.floor(r() * 2)
      const c = hex(books[Math.floor(r() * books.length)])
      for (let bx = x; bx < Math.min(S - 1, x + w); bx++)
        for (let y = top + (5 - h); y < top + 5; y++) px.set(bx, y, shade(c, bx === x ? 1.1 : 0.9))
      x += w
    }
  }
}

function wool(c: RGB): Painter {
  return (px, r) => {
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) px.set(x, y, shade(c, 0.9 + r() * 0.12 + ((x + y) % 4 === 0 ? -0.06 : 0)))
  }
}

const farmlandTop: Painter = (px, r) => {
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) px.set(x, y, shade(hex('#553a22'), y % 4 === 0 ? 0.65 : 0.85 + r() * 0.2))
}

function plant(stem: RGB, head: RGB, tall: boolean): Painter {
  return (px, r) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) px.set(x, y, [0, 0, 0], 0)
    for (let x = 1; x < S; x += 3) {
      const top = tall ? 2 + Math.floor(r() * 4) : 6 + Math.floor(r() * 4)
      for (let y = top; y < S; y++) px.set(x, y, shade(stem, 0.8 + r() * 0.3))
      for (let y = top; y < top + 4; y++) {
        px.set(x, y, shade(head, 0.85 + r() * 0.25))
        if (r() < 0.5) px.set(x + 1, y, shade(head, 0.8))
      }
    }
  }
}

function flower(petal: RGB): Painter {
  return (px) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) px.set(x, y, [0, 0, 0], 0)
    for (let y = 7; y < S; y++) px.set(7, y, hex('#3c7d25'))
    px.set(6, 11, hex('#3c7d25'))
    px.set(5, 10, hex('#3c7d25'))
    for (const [dx, dy] of [
      [0, -1],
      [1, 0],
      [-1, 0],
      [0, 1],
      [1, -1],
      [-1, -1],
      [1, 1],
      [-1, 1],
    ])
      px.set(7 + dx, 5 + dy, shade(petal, dx && dy ? 0.8 : 1))
    px.set(7, 5, hex('#f5d742'))
  }
}

const vineOverlay: Painter = (px, r) => {
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) px.set(x, y, [0, 0, 0], 0)
  for (let k = 0; k < 4; k++) {
    let x = Math.floor(r() * S)
    const len = 6 + Math.floor(r() * 10)
    for (let y = 0; y < len; y++) {
      px.set(x, y, shade(hex('#3d7a1f'), 0.8 + r() * 0.4))
      if (r() < 0.35) px.set(x + (r() < 0.5 ? 1 : -1), y, shade(hex('#56a02c'), 0.9))
      if (r() < 0.25) x += r() < 0.5 ? 1 : -1
    }
  }
}

const crackOverlay: Painter = (px, r) => {
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) px.set(x, y, [0, 0, 0], 0)
  for (let k = 0; k < 3; k++) {
    let x = 2 + Math.floor(r() * 12)
    let y = Math.floor(r() * 4)
    for (let i = 0; i < 12; i++) {
      px.set(x, y, hex('#1d1a17'), 230)
      y++
      x += Math.floor(r() * 3) - 1
    }
  }
}

function mossify(base: Painter, amount: number): Painter {
  return (px, r) => {
    base(px, r)
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        // moss grows from the top and in blotches
        const chance = amount * (1.3 - y / S) + (r() < 0.05 ? 0.4 : 0)
        if (r() < chance) px.set(x, y, shade(C.moss, 0.8 + r() * 0.35))
      }
  }
}

const water: Painter = (px, r) => {
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) px.set(x, y, shade(C.water, 0.9 + r() * 0.15 + ((x + y * 2) % 7 === 0 ? 0.15 : 0)))
}

const smoke: Painter = (px, r) => {
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) px.set(x, y, shade(hex('#d8d8d8'), 0.85 + r() * 0.2))
}

const pathTop = both(noise(C.path, 0.1), speckle(hex('#8f7547'), 0.2), speckle(hex('#cbb385'), 0.1))
const gravel = (px: Pixels, r: () => number) => {
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const v = r()
      px.set(x, y, v < 0.3 ? hex('#6e675f') : v < 0.6 ? hex('#9a928a') : v < 0.85 ? C.gravel : hex('#b3aca4'))
    }
}

export const PAINTERS = {
  grassTop,
  grassSide,
  dirt,
  stone,
  cobble,
  mossyCobble: mossify(cobble, 0.35),
  stoneBrick: bricks(hex('#929292'), hex('#5d5d5d'), 8, 16),
  mossyStoneBrick: mossify(bricks(hex('#929292'), hex('#5d5d5d'), 8, 16), 0.35),
  brick: bricks(C.brick, C.mortar, 4, 8),
  mossyBrick: mossify(bricks(C.brick, C.mortar, 4, 8), 0.3),
  planks: planks(C.plank),
  darkPlanks: planks(C.darkPlank),
  rottenPlanks: mossify(planks(shade(C.darkPlank, 0.9)), 0.25),
  logSide: logSide(C.bark),
  logTop: logTop(C.bark),
  darkLogSide: logSide(C.darkBark),
  darkLogTop: logTop(C.darkBark),
  plaster: both(noise(C.plaster, 0.06), speckle(hex('#d6ccb4'), 0.1)),
  roof: shingles(C.roof),
  roofDark: shingles(C.roofDark),
  roofBlue: shingles(C.roofBlue),
  glass,
  leaves,
  lantern: lantern(true),
  lanternOff: lantern(false),
  bookshelf,
  woolRed: wool(hex('#b3312c')),
  woolWhite: wool(hex('#ececec')),
  woolPurple: wool(hex('#6c3a99')),
  farmlandTop,
  wheat: plant(hex('#5c8f2e'), C.wheat, true),
  sprout: plant(hex('#4c9a2a'), hex('#76c043'), false),
  flowerRed: flower(hex('#d63a3a')),
  flowerYellow: flower(hex('#f2c230')),
  flowerBlue: flower(hex('#4a7fe0')),
  pathTop,
  sand: both(noise(C.sand, 0.08), speckle(hex('#cfbf86'), 0.15)),
  gravel,
  water,
  vine: vineOverlay,
  crack: crackOverlay,
  hayTop: both(noise(hex('#c9a43b'), 0.1), speckle(hex('#8f6f1f'), 0.1)),
  haySide: (px: Pixels, r: () => number) => {
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++)
        px.set(x, y, y === 4 || y === 11 ? hex('#7a4f1d') : shade(hex('#c9a43b'), x % 2 ? 0.85 + r() * 0.1 : 1 + r() * 0.1))
  },
  gold: both(noise(hex('#f0c63c'), 0.1), speckle(hex('#fff09a'), 0.1)),
  smoke,
} satisfies Record<string, Painter>

export type TextureName = keyof typeof PAINTERS

const cache = new Map<TextureName, THREE.Texture>()

export function texture(name: TextureName): THREE.Texture {
  let tex = cache.get(name)
  if (tex) return tex
  const px = new Pixels()
  let seed = 0
  for (const ch of name) seed = (seed * 31 + ch.charCodeAt(0)) | 0
  PAINTERS[name](px, mulberry32(seed))
  const tx = new THREE.DataTexture(px.data, S, S, THREE.RGBAFormat)
  tx.magFilter = THREE.NearestFilter
  tx.minFilter = THREE.NearestMipmapLinearFilter
  tx.generateMipmaps = true
  tx.colorSpace = THREE.SRGBColorSpace
  tx.anisotropy = 4
  tx.needsUpdate = true
  tex = tx
  cache.set(name, tex)
  return tex
}
