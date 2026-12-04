import { Canvas } from '@react-three/fiber'
import { useEffect } from 'react'
import { Scene } from './world/Scene'
import { Hud } from './ui/Hud'
import { useStore } from './game/store'
import { installNativeHandlers } from './ui/native'

export function App() {
  const select = useStore((s) => s.select)
  useEffect(() => {
    useStore.getState().rollOverRealDays()
    return installNativeHandlers()
  }, [])
  return (
    <>
      <div className="fixed inset-0">
        <Canvas
          shadows
          dpr={[1, 1.75]}
          gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
          camera={{ fov: 42, near: 0.5, far: 900, position: [70, 70, 90] }}
          onPointerMissed={() => select(null, false)}
        >
          <Scene />
        </Canvas>
      </div>
      <Hud />
    </>
  )
}
