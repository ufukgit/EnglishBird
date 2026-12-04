import { Capacitor } from '@capacitor/core'
import { App as CapApp } from '@capacitor/app'
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics'
import { useStore } from '../game/store'

export const isNative = Capacitor.isNativePlatform()

export function haptic(success: boolean) {
  if (!isNative) return
  const p = success
    ? Haptics.notification({ type: NotificationType.Success })
    : Haptics.impact({ style: ImpactStyle.Heavy })
  p.catch(() => {})
}

/** Android back button closes the top-most layer instead of quitting the app. */
export function installNativeHandlers() {
  const roll = () => useStore.getState().rollOverRealDays()
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') roll()
  })
  const timer = window.setInterval(roll, 60_000)
  if (!isNative) return () => clearInterval(timer)

  const subs = [
    CapApp.addListener('backButton', () => {
      const s = useStore.getState()
      if (s.modal) s.setModal(null)
      else if (s.selectedId) s.select(null, false)
      else if (s.drawerOpen && window.innerWidth < 700) s.setDrawer(false)
      else void CapApp.minimizeApp()
    }),
    CapApp.addListener('resume', roll),
  ]
  return () => {
    clearInterval(timer)
    subs.forEach((p) => p.then((h) => h.remove()))
  }
}
