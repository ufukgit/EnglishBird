import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const BUILD = new Date().toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export default defineConfig({
  define: { __BUILD__: JSON.stringify(BUILD) },
  build: {
    rolldownOptions: {
      output: {
        // Büyük statik içerik (content/*.json) ayrı parçalara: uygulama kodu küçük kalır, içerik değişince yalnız o parça yenilenir.
        advancedChunks: {
          groups: [
            // Tembel yüklenenler (dinleme, senaryo kataloğu, temel alıştırmalar) ayrı; açılışta yalnız
            // kelime/kalıp/müfredat parçası gelir.
            { name: 'content-listening', test: /content[\\/]listening\.json/ },
            { name: 'content-scenarios', test: /content[\\/]scenarios\.speaking\.json/ },
            { name: 'content-drills', test: /content[\\/]drills\.\w+\.json/ },
            { name: 'content', test: /content[\\/].*\.json/ },
          ],
        },
      },
    },
  },
  plugins: [
    react(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'autoUpdate',
      injectRegister: false,
      manifest: {
        name: 'EnglishBird',
        short_name: 'EnglishBird',
        description: 'Kanıta dayalı İngilizce konuşma ve dinleme pratiği',
        lang: 'tr',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#f7f6f2',
        theme_color: '#f7f6f2',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,png,svg,json}'],
        // İçerik büyüdükçe tek parça 2 MiB'ı aşabilir; çevrimdışı çalışma için hepsi önbelleğe girmeli.
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
      },
      devOptions: { enabled: false },
    }),
  ],
});
