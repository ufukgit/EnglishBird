import * as THREE from 'three'
import { texture, type TextureName } from './textures'

export type BlockType =
  | 'grass' | 'dirt' | 'stone' | 'cobble' | 'mossyCobble' | 'stoneBrick' | 'mossyStoneBrick'
  | 'brick' | 'mossyBrick' | 'planks' | 'darkPlanks' | 'rottenPlanks' | 'log' | 'darkLog'
  | 'plaster' | 'roof' | 'roofDark' | 'roofBlue' | 'glass' | 'leaves' | 'lantern' | 'lanternOff'
  | 'bookshelf' | 'woolRed' | 'woolWhite' | 'woolPurple' | 'farmland' | 'wheat' | 'sprout'
  | 'flowerRed' | 'flowerYellow' | 'flowerBlue' | 'path' | 'sand' | 'gravel' | 'vine' | 'crack'
  | 'hay' | 'gold' | 'fence' | 'slabRoof' | 'slabRoofDark' | 'scaffold' | 'water'

export interface Block {
  x: number
  y: number
  z: number
  t: BlockType
}

interface Def {
  /** single texture or [side, top, bottom] */
  tex: TextureName | [TextureName, TextureName, TextureName]
  size?: [number, number, number]
  /** shift down so short blocks sit on the floor */
  sink?: boolean
  transparent?: boolean
  opacity?: number
  alphaTest?: number
  emissive?: boolean
  /** no shadow casting (overlays, plants) */
  noShadow?: boolean
  /** overlay blocks share a cell with another block */
  overlay?: boolean
}

export const DEFS: Record<BlockType, Def> = {
  grass: { tex: ['grassSide', 'grassTop', 'dirt'] },
  dirt: { tex: 'dirt' },
  stone: { tex: 'stone' },
  cobble: { tex: 'cobble' },
  mossyCobble: { tex: 'mossyCobble' },
  stoneBrick: { tex: 'stoneBrick' },
  mossyStoneBrick: { tex: 'mossyStoneBrick' },
  brick: { tex: 'brick' },
  mossyBrick: { tex: 'mossyBrick' },
  planks: { tex: 'planks' },
  darkPlanks: { tex: 'darkPlanks' },
  rottenPlanks: { tex: 'rottenPlanks' },
  log: { tex: ['logSide', 'logTop', 'logTop'] },
  darkLog: { tex: ['darkLogSide', 'darkLogTop', 'darkLogTop'] },
  plaster: { tex: 'plaster' },
  roof: { tex: 'roof' },
  roofDark: { tex: 'roofDark' },
  roofBlue: { tex: 'roofBlue' },
  slabRoof: { tex: 'roof', size: [1, 0.5, 1], sink: true },
  slabRoofDark: { tex: 'roofDark', size: [1, 0.5, 1], sink: true },
  glass: { tex: 'glass', transparent: true, noShadow: true },
  leaves: { tex: 'leaves', alphaTest: 0.5 },
  lantern: { tex: 'lantern', size: [0.45, 0.55, 0.45], emissive: true, noShadow: true },
  lanternOff: { tex: 'lanternOff', size: [0.45, 0.55, 0.45], noShadow: true },
  bookshelf: { tex: ['bookshelf', 'planks', 'planks'] },
  woolRed: { tex: 'woolRed' },
  woolWhite: { tex: 'woolWhite' },
  woolPurple: { tex: 'woolPurple' },
  farmland: { tex: ['dirt', 'farmlandTop', 'dirt'], size: [1, 0.9, 1], sink: true },
  wheat: { tex: 'wheat', size: [0.9, 0.9, 0.9], sink: true, alphaTest: 0.5, noShadow: true },
  sprout: { tex: 'sprout', size: [0.9, 0.6, 0.9], sink: true, alphaTest: 0.5, noShadow: true },
  flowerRed: { tex: 'flowerRed', size: [0.6, 0.6, 0.6], sink: true, alphaTest: 0.5, noShadow: true },
  flowerYellow: { tex: 'flowerYellow', size: [0.6, 0.6, 0.6], sink: true, alphaTest: 0.5, noShadow: true },
  flowerBlue: { tex: 'flowerBlue', size: [0.6, 0.6, 0.6], sink: true, alphaTest: 0.5, noShadow: true },
  path: { tex: ['dirt', 'pathTop', 'dirt'] },
  sand: { tex: 'sand' },
  gravel: { tex: 'gravel' },
  vine: { tex: 'vine', size: [1.04, 1.0, 1.04], alphaTest: 0.5, noShadow: true, overlay: true },
  crack: { tex: 'crack', size: [1.02, 1.02, 1.02], alphaTest: 0.5, noShadow: true, overlay: true },
  hay: { tex: ['haySide', 'hayTop', 'hayTop'] },
  gold: { tex: 'gold', emissive: true },
  fence: { tex: 'planks', size: [0.28, 1, 0.28] },
  water: { tex: 'water', size: [1, 0.8, 1], sink: true, transparent: true, opacity: 0.8, noShadow: true },
  scaffold: { tex: ['logSide', 'logTop', 'logTop'], size: [0.3, 1, 0.3] },
}

const geoCache = new Map<BlockType, THREE.BufferGeometry>()
export function geometryFor(t: BlockType): THREE.BufferGeometry {
  let g = geoCache.get(t)
  if (!g) {
    const [w, h, d] = DEFS[t].size ?? [1, 1, 1]
    g = new THREE.BoxGeometry(w, h, d)
    if (DEFS[t].sink) g.translate(0, -(1 - h) / 2, 0)
    geoCache.set(t, g)
  }
  return g
}

const matCache = new Map<BlockType, THREE.Material | THREE.Material[]>()
function makeMat(name: TextureName, def: Def): THREE.Material {
  const map = texture(name)
  const m = new THREE.MeshLambertMaterial({
    map,
    transparent: !!def.transparent,
    opacity: def.opacity ?? 1,
    alphaTest: def.alphaTest ?? 0,
    side: def.alphaTest ? THREE.DoubleSide : THREE.FrontSide,
    depthWrite: !def.transparent,
  })
  if (def.emissive) {
    m.emissive = new THREE.Color('#ffffff')
    m.emissiveMap = map
    m.emissiveIntensity = 0.9
  }
  return m
}

export function materialFor(t: BlockType): THREE.Material | THREE.Material[] {
  let m = matCache.get(t)
  if (!m) {
    const def = DEFS[t]
    if (Array.isArray(def.tex)) {
      const [side, top, bottom] = def.tex.map((n) => makeMat(n, def))
      // BoxGeometry face order: +x, -x, +y, -y, +z, -z
      m = [side, side, top, bottom, side, side]
    } else m = makeMat(def.tex, def)
    matCache.set(t, m)
  }
  return m
}

export const keyOf = (b: Block) => `${b.x},${b.y},${b.z},${b.t}`
