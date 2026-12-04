import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import * as THREE from 'three'

const MAX = 400

interface P {
  x: number; y: number; z: number
  vx: number; vy: number; vz: number
  life: number; max: number; size: number
  r: number; g: number; b: number
}

const pool: P[] = []

export function spawnDust(x: number, y: number, z: number, n = 4, color: [number, number, number] = [0.85, 0.8, 0.7]) {
  for (let i = 0; i < n && pool.length < MAX; i++) {
    pool.push({
      x: x + (Math.random() - 0.5) * 0.8,
      y,
      z: z + (Math.random() - 0.5) * 0.8,
      vx: (Math.random() - 0.5) * 1.6,
      vy: 0.6 + Math.random() * 1.2,
      vz: (Math.random() - 0.5) * 1.6,
      life: 0,
      max: 0.5 + Math.random() * 0.4,
      size: 0.12 + Math.random() * 0.12,
      r: color[0], g: color[1], b: color[2],
    })
  }
}

/** Celebration burst (green/gold sparkles) when a habit is completed. */
export function spawnSparkles(x: number, y: number, z: number) {
  for (let i = 0; i < 40 && pool.length < MAX; i++) {
    const gold = Math.random() < 0.5
    const a = Math.random() * Math.PI * 2
    const sp = 1.5 + Math.random() * 3
    pool.push({
      x, y, z,
      vx: Math.cos(a) * sp, vy: 3 + Math.random() * 4, vz: Math.sin(a) * sp,
      life: 0, max: 0.9 + Math.random() * 0.6, size: 0.18 + Math.random() * 0.12,
      r: gold ? 1 : 0.45, g: gold ? 0.85 : 1, b: gold ? 0.3 : 0.35,
    })
  }
}

const geo = new THREE.BoxGeometry(1, 1, 1)
const mat = new THREE.MeshBasicMaterial({ color: '#ffffff' })
const m4 = new THREE.Matrix4()
const col = new THREE.Color()

export function Particles() {
  const ref = useRef<THREE.InstancedMesh>(null)
  useFrame((_, dt) => {
    const mesh = ref.current
    if (!mesh) return
    dt = Math.min(dt, 0.05)
    let n = 0
    for (let i = pool.length - 1; i >= 0; i--) {
      const p = pool[i]
      p.life += dt
      if (p.life >= p.max) {
        pool.splice(i, 1)
        continue
      }
      p.vy -= 6 * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.z += p.vz * dt
      const s = p.size * (1 - p.life / p.max)
      m4.makeScale(s, s, s).setPosition(p.x, p.y, p.z)
      mesh.setMatrixAt(n, m4)
      mesh.setColorAt(n, col.setRGB(p.r, p.g, p.b))
      n++
    }
    mesh.count = n
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  })
  return <instancedMesh ref={ref} args={[geo, mat, MAX]} frustumCulled={false} raycast={() => null} />
}
