import { CameraControls, Html } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { memo, useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useShallow } from 'zustand/react/shallow'
import { useStore, useHabit } from '../game/store'
import { levelOf, progressOf } from '../game/logic'
import { t } from '../game/i18n'
import type { Habit } from '../game/types'
import { buildModel, PLOT } from './buildings'
import { buildTerrain, plotCenter, plotOrigin, type Terrain } from './terrain'
import { VoxelSet } from './VoxelSet'
import { Particles, spawnSparkles } from './Particles'
import { materialFor } from './blocks'
import { texture } from './textures'

function seedOf(id: string): number {
  let h = 7
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) | 0
  return Math.abs(h)
}

export function Scene() {
  const plots = useStore(useShallow((s) => s.habits.map((h) => h.plot).sort((a, b) => a - b)))
  const plotKey = plots.join(',')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const terrain = useMemo(() => buildTerrain(plots), [plotKey])
  const ids = useStore(useShallow((s) => s.habits.map((h) => h.id)))
  const shadows = useStore((s) => s.settings.shadows)

  return (
    <>
      <fog attach="fog" args={['#c4e4ff', 110, 320]} />
      <hemisphereLight args={['#dff1ff', '#6b5a3e', 1.5]} />
      <Sun terrain={terrain} shadows={shadows} />
      <VoxelSet blocks={terrain.blocks} shadows={shadows} />
      {ids.map((id) => (
        <Building key={id} id={id} shadows={shadows} />
      ))}
      <Water />
      <Clouds terrain={terrain} />
      <Particles />
      <CameraRig terrain={terrain} />
    </>
  )
}

function Sun({ terrain, shadows }: { terrain: Terrain; shadows: boolean }) {
  const ref = useRef<THREE.DirectionalLight>(null)
  const { extent } = terrain
  const cx = (extent.minX + extent.maxX) / 2
  const cz = (extent.minZ + extent.maxZ) / 2
  const r = Math.max(extent.maxX - extent.minX, extent.maxZ - extent.minZ) / 2 + 6
  useEffect(() => {
    const l = ref.current
    if (!l) return
    l.target.position.set(cx, 0, cz)
    l.target.updateMatrixWorld()
    const cam = l.shadow.camera
    cam.left = -r
    cam.right = r
    cam.top = r
    cam.bottom = -r
    cam.near = 1
    cam.far = 220
    cam.updateProjectionMatrix()
    l.shadow.needsUpdate = true
  }, [cx, cz, r])
  return (
    <directionalLight
      ref={ref}
      position={[cx + 45, 80, cz + 30]}
      intensity={2.3}
      color="#fff4dc"
      castShadow={shadows}
      shadow-mapSize={[2048, 2048]}
      shadow-bias={-0.0006}
      shadow-normalBias={0.04}
    />
  )
}

const Building = memo(function Building({ id, shadows }: { id: string; shadows: boolean }) {
  const h = useHabit(id)!
  const selected = useStore((s) => s.selectedId === id)
  const select = useStore((s) => s.select)
  const seed = useMemo(() => seedOf(id), [id])
  const model = useMemo(
    () => buildModel(h.style, progressOf(h.xp), h.decay, seed),
    [h.style, h.xp, h.decay, seed],
  )
  const [ox, oz] = plotOrigin(h.plot)
  const prevXp = useRef(h.xp)
  useEffect(() => {
    if (h.xp > prevXp.current) spawnSparkles(ox + 4, model.top + 1.5, oz + 4)
    prevXp.current = h.xp
  }, [h.xp, ox, oz, model.top])

  return (
    <group position={[ox, 0, oz]}>
      <VoxelSet blocks={model.blocks} animate shadows={shadows} origin={[ox, 0, oz]} />
      {model.extras.smoke && <Smoke pos={model.extras.smoke} />}
      {model.extras.blades && <Blades pos={model.extras.blades.pos} radius={model.extras.blades.radius} decay={h.decay} />}
      <mesh
        position={[(PLOT - 1) / 2, model.top / 2 + 0.5, (PLOT - 1) / 2]}
        onClick={(e) => {
          if (e.delta > 8) return
          e.stopPropagation()
          select(id)
        }}
      >
        <boxGeometry args={[PLOT, model.top + 1.5, PLOT]} />
        <meshBasicMaterial visible={false} />
      </mesh>
      {selected && <Selection top={model.top} habit={h} />}
    </group>
  )
})

function Selection({ top, habit }: { top: number; habit: Habit }) {
  const ref = useRef<THREE.Group>(null)
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ffe066', transparent: true }), [])
  useFrame(({ clock }) => {
    mat.opacity = 0.55 + Math.sin(clock.elapsedTime * 4) * 0.35
  })
  const c = (PLOT - 1) / 2
  const L = PLOT + 1.4
  const e = PLOT - 0.4
  const lines: [number, number, number, number][] = [
    [c, -0.6, L, 0.2],
    [c, e, L, 0.2],
    [-0.6, c, 0.2, L],
    [e, c, 0.2, L],
  ]
  return (
    <group ref={ref}>
      {lines.map(([x, z, w, d], i) => (
        <mesh key={i} position={[x, 0.53, z]} material={mat} raycast={() => null}>
          <boxGeometry args={[w, 0.06, d]} />
        </mesh>
      ))}
      <Html position={[c, top + 2.2, c]} center zIndexRange={[10, 0]} style={{ pointerEvents: 'none' }}>
        <div className="mc-label">
          <div className="whitespace-nowrap text-[15px] leading-tight">{habit.name}</div>
          <div className="whitespace-nowrap text-[12px] leading-tight text-[#ffe48a]">
            {habit.decay >= 4 ? t.states[4] : `${t.level} ${levelOf(habit.xp)} ${t.styles[habit.style]}`}
          </div>
        </div>
      </Html>
    </group>
  )
}

function Smoke({ pos }: { pos: [number, number, number] }) {
  const refs = useRef<(THREE.Mesh | null)[]>([])
  const mats = useMemo(
    () => Array.from({ length: 6 }, () => new THREE.MeshLambertMaterial({ color: '#e6e6e6', transparent: true, depthWrite: false })),
    [],
  )
  useFrame(({ clock }) => {
    const time = clock.elapsedTime
    refs.current.forEach((m, i) => {
      if (!m) return
      const p = (time * 0.35 + i / 6) % 1
      m.position.set(pos[0] + Math.sin(i * 2.1 + time) * 0.25 * p, pos[1] + p * 4, pos[2] + p * 0.8)
      const s = 0.35 + p * 0.7
      m.scale.setScalar(s)
      m.rotation.y = i + p
      mats[i].opacity = 0.8 * (1 - p)
    })
  })
  return (
    <>
      {mats.map((m, i) => (
        <mesh key={i} ref={(el) => void (refs.current[i] = el)} material={m} raycast={() => null}>
          <boxGeometry args={[1, 1, 1]} />
        </mesh>
      ))}
    </>
  )
}

function Blades({ pos, radius, decay }: { pos: [number, number, number]; radius: number; decay: number }) {
  const ref = useRef<THREE.Group>(null)
  const speed = [0.9, 0.55, 0.2, 0][decay] ?? 0
  useFrame((_, dt) => {
    if (ref.current) ref.current.rotation.z += dt * speed
  })
  const wood = materialFor('darkPlanks') as THREE.Material
  const sail = materialFor('woolWhite') as THREE.Material
  return (
    <group ref={ref} position={pos} rotation={[0, 0, 0.3]}>
      {[0, 1, 2, 3].map((i) => (
        <group key={i} rotation={[0, 0, (i * Math.PI) / 2]}>
          <mesh position={[0, radius / 2, 0]} material={wood} castShadow raycast={() => null}>
            <boxGeometry args={[0.3, radius, 0.3]} />
          </mesh>
          {decay < 2 || i % 2 === 0 ? (
            <mesh position={[0.85, radius * 0.58, -0.05]} material={sail} castShadow raycast={() => null}>
              <boxGeometry args={[1.4, radius * 0.75, 0.12]} />
            </mesh>
          ) : null}
        </group>
      ))}
    </group>
  )
}

function Water() {
  const mat = useMemo(() => {
    const map = texture('water').clone()
    map.wrapS = map.wrapT = THREE.RepeatWrapping
    map.repeat.set(160, 160)
    map.needsUpdate = true
    return new THREE.MeshLambertMaterial({ map, transparent: true, opacity: 0.88, color: '#9cc8ff' })
  }, [])
  useFrame((_, dt) => {
    mat.map!.offset.x += dt * 0.08
    mat.map!.offset.y += dt * 0.03
  })
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.85, 0]} material={mat} receiveShadow raycast={() => null}>
      <planeGeometry args={[640, 640]} />
    </mesh>
  )
}

function Clouds({ terrain }: { terrain: Terrain }) {
  const group = useRef<THREE.Group>(null)
  const { extent } = terrain
  const span = Math.max(extent.maxX - extent.minX, extent.maxZ - extent.minZ) + 160
  const clouds = useMemo(() => {
    let s = 12345
    const r = () => ((s = (s * 16807) % 2147483647) / 2147483647)
    return Array.from({ length: 9 }, () => ({
      x: (r() - 0.5) * span,
      z: (r() - 0.5) * span,
      y: 34 + r() * 14,
      parts: Array.from({ length: 2 + Math.floor(r() * 4) }, () => ({
        x: (r() - 0.5) * 12,
        z: (r() - 0.5) * 7,
        y: Math.floor(r() * 2) * 1.5,
        w: 6 + r() * 8,
        d: 4 + r() * 6,
      })),
    }))
  }, [span])
  const mat = useMemo(() => new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#c8d8e8', emissiveIntensity: 0.35 }), [])
  useFrame((_, dt) => {
    const g = group.current
    if (!g) return
    g.children.forEach((c) => {
      c.position.x += dt * 1.2
      if (c.position.x > span / 2) c.position.x = -span / 2
    })
  })
  return (
    <group ref={group}>
      {clouds.map((c, i) => (
        <group key={i} position={[c.x, c.y, c.z]}>
          {c.parts.map((p, j) => (
            <mesh key={j} position={[p.x, p.y, p.z]} material={mat} raycast={() => null}>
              <boxGeometry args={[p.w, 2, p.d]} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  )
}

function CameraRig({ terrain }: { terrain: Terrain }) {
  const ref = useRef<CameraControls>(null)
  const camera = useStore((s) => s.camera)
  const habits = useStore((s) => s.habits)
  const size = useThree((s) => s.size)
  const portrait = size.height > size.width
  const started = useRef(false)

  const { bounds } = terrain
  const overview = () => {
    const c = ref.current
    if (!c) return
    const cx = (bounds.minX + bounds.maxX) / 2
    const cz = (bounds.minZ + bounds.maxZ) / 2
    const span = Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ)
    const d = span * (portrait ? 1.55 : 0.95) + 10
    void c.setLookAt(cx + d * 0.55, d * 0.72, cz + d * 0.75, cx, 0, cz, started.current)
  }

  useEffect(() => {
    const c = ref.current
    if (!c) return
    const box = new THREE.Box3(
      new THREE.Vector3(terrain.extent.minX, -2, terrain.extent.minZ),
      new THREE.Vector3(terrain.extent.maxX, 20, terrain.extent.maxZ),
    )
    c.setBoundary(box)
  }, [terrain])

  useEffect(() => {
    const c = ref.current
    if (!c) return
    if (camera.kind === 'overview' || !camera.habitId) overview()
    else {
      const h = habits.find((x) => x.id === camera.habitId)
      if (h) {
        const [cx, cz] = plotCenter(h.plot)
        const d = portrait ? 30 : 22
        // in portrait the bottom card covers the lower screen: aim a bit in front so the building sits higher
        const tz = cz + (portrait ? 5 : 0)
        const tx = cx + (portrait ? 3.5 : 0)
        void c.setLookAt(tx + d * 0.6, d * 0.75 + 4, tz + d * 0.85, tx, 3, tz, started.current)
      }
    }
    started.current = true
    // only react to new camera commands
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera.id])

  return (
    <CameraControls
      ref={ref}
      makeDefault
      minDistance={8}
      maxDistance={170}
      minPolarAngle={0.2}
      maxPolarAngle={1.32}
      smoothTime={0.35}
      draggingSmoothTime={0.12}
      dollySpeed={0.6}
    />
  )
}
