import { useFrame } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { DEFS, geometryFor, keyOf, materialFor, type Block, type BlockType } from './blocks'
import { spawnDust } from './Particles'
import { sfx } from '../ui/sfx'

const ENTER_MS = 420
const EXIT_MS = 380

interface Anim {
  b: Block
  start: number
  /** 0 stable · 1 entering · 2 leaving */
  mode: 0 | 1 | 2
  mesh?: THREE.InstancedMesh
  idx: number
  shade: number
}

const tmpM = new THREE.Matrix4()
const tmpQ = new THREE.Quaternion()
const tmpE = new THREE.Euler()
const tmpP = new THREE.Vector3()
const tmpS = new THREE.Vector3()
const tmpC = new THREE.Color()

function shadeOf(b: Block): number {
  const h = Math.sin(b.x * 12.9898 + b.y * 78.233 + b.z * 37.719) * 43758.5453
  return 0.9 + (h - Math.floor(h)) * 0.12
}

const easeOutBack = (t: number) => {
  const c1 = 1.70158
  const c3 = c1 + 1
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2
}

/** Writes the instance matrix for an entry at time `now`; returns true while it still animates. */
function writeMatrix(a: Anim, now: number): boolean {
  const { b } = a
  let s = 1
  let dy = 0
  let rot = 0
  let busy = false
  if (a.mode === 1) {
    const t = (now - a.start) / ENTER_MS
    if (t < 0) s = 0
    else if (t < 1) {
      s = Math.max(0.001, Math.min(1, t * 1.6))
      dy = (1 - easeOutBack(t)) * 1.6
    }
    busy = t < 1
  } else if (a.mode === 2) {
    const t = Math.max(0, (now - a.start) / EXIT_MS)
    s = Math.max(0.001, 1 - t)
    dy = -t * t * 1.2
    rot = t * 0.9
    busy = t < 1
  }
  tmpP.set(b.x, b.y + dy, b.z)
  tmpE.set(rot * 0.6, rot, 0)
  tmpQ.setFromEuler(tmpE)
  tmpS.set(s, s, s)
  tmpM.compose(tmpP, tmpQ, tmpS)
  a.mesh!.setMatrixAt(a.idx, tmpM)
  return busy
}

interface Props {
  blocks: Block[]
  /** animate additions/removals (buildings); terrain does not */
  animate?: boolean
  shadows?: boolean
  /** world offset of this set, for particle effects */
  origin?: [number, number, number]
}

export function VoxelSet({ blocks, animate = false, shadows = true, origin = [0, 0, 0] }: Props) {
  const entries = useRef(new Map<string, Anim>())
  const [groups, setGroups] = useState<[BlockType, Anim[]][]>([])
  const busy = useRef(false)
  const first = useRef(true)

  const regroup = () => {
    const by = new Map<BlockType, Anim[]>()
    for (const a of entries.current.values()) {
      let l = by.get(a.b.t)
      if (!l) by.set(a.b.t, (l = []))
      l.push(a)
    }
    setGroups([...by.entries()])
  }

  useLayoutEffect(() => {
    const m = entries.current
    const now = performance.now()
    const live = animate && !first.current
    first.current = false
    const next = new Set<string>()
    const added: Block[] = []
    for (const b of blocks) {
      const k = keyOf(b)
      next.add(k)
      const e = m.get(k)
      if (!e) {
        added.push(b)
        m.set(k, { b, start: now, mode: live ? 1 : 0, idx: 0, shade: shadeOf(b) })
      } else if (e.mode === 2) {
        e.mode = 1
        e.start = now
      }
    }
    // stagger new blocks in their given (build) order, capped so big changes still finish quickly
    if (live && added.length) {
      const step = Math.min(70, 1400 / added.length)
      added.forEach((b, i) => {
        m.get(keyOf(b))!.start = now + i * step
      })
    }
    let exitI = 0
    const exitStep = live ? Math.min(40, 900 / Math.max(1, m.size - next.size)) : 0
    for (const [k, e] of m) {
      if (next.has(k) || e.mode === 2) continue
      if (live) {
        e.mode = 2
        e.start = now + exitI++ * exitStep
      } else m.delete(k)
    }
    busy.current = live
    regroup()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocks, animate])

  useFrame(() => {
    if (!busy.current) return
    const now = performance.now()
    let any = false
    let finishedExit = false
    const dirty = new Set<THREE.InstancedMesh>()
    for (const [k, a] of entries.current) {
      if (a.mode === 0 || !a.mesh) continue
      const still = writeMatrix(a, now)
      dirty.add(a.mesh)
      if (still) any = true
      else if (a.mode === 1) {
        a.mode = 0
        const def = DEFS[a.b.t]
        if (!def.overlay && Math.random() < 0.5) {
          spawnDust(origin[0] + a.b.x, origin[1] + a.b.y - 0.4, origin[2] + a.b.z, 3)
          sfx.place()
        }
      } else if (a.mode === 2) {
        entries.current.delete(k)
        finishedExit = true
      }
    }
    for (const mesh of dirty) mesh.instanceMatrix.needsUpdate = true
    if (finishedExit) regroup()
    busy.current = any || finishedExit
  })

  return (
    <>
      {groups.map(([t, list]) => (
        <TypeMesh key={t} type={t} list={list} shadows={shadows} />
      ))}
    </>
  )
}

function TypeMesh({ type, list, shadows }: { type: BlockType; list: Anim[]; shadows: boolean }) {
  const capacity = useMemo(() => Math.max(16, 2 ** Math.ceil(Math.log2(list.length || 1))), [list.length])
  const ref = useRef<THREE.InstancedMesh>(null)
  const def = DEFS[type]

  useLayoutEffect(() => {
    const mesh = ref.current
    if (!mesh) return
    const now = performance.now()
    list.forEach((a, i) => {
      a.mesh = mesh
      a.idx = i
      writeMatrix(a, now)
      tmpC.setScalar(def.overlay || def.emissive ? 1 : a.shade)
      mesh.setColorAt(i, tmpC)
    })
    mesh.count = list.length
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }, [list, def])

  return (
    <instancedMesh
      key={capacity}
      ref={ref}
      args={[geometryFor(type), materialFor(type), capacity]}
      castShadow={shadows && !def.noShadow}
      receiveShadow={shadows && !def.emissive}
      frustumCulled={false}
      raycast={() => null}
      renderOrder={def.transparent ? 2 : 0}
    />
  )
}
