import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.ufukgit.habitworld',
  appName: 'Habit World',
  webDir: 'dist',
  backgroundColor: '#7ec8ff',
  android: {
    // keep the WebView fast: no mixed content, no remote debugging in release builds
    allowMixedContent: false,
  },
}

export default config
