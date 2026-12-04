# Habit World

Alışkanlıklarını voksel bir adada binalara dönüştüren alışkanlık takipçisi.
React + Tailwind + Three.js (React Three Fiber), Android için Capacitor ile paketlenir.

- Her alışkanlık adada kendi arsasında bir yapı (Kulübe, Kule, Kütüphane, Değirmen, Çiftlik) kurar.
- **Bugün tamamla** → yapıya blok eklenir (21 günde tamamen biter, Sv 1–5).
- Kaçırılan gün → yıpranma: yosun, sarmaşık, çatlak, çatı kaybı; 4 gün üst üste kaçırılırsa yıkılır.
- Tamamlanan her gün bir hasar basamağını onarır.
- Her şey cihazda `localStorage` içinde saklanır. Gerçek takvim günü değişince gün otomatik ilerler.
- Hotbar'daki **Sonraki Gün / Gün Kaçır** düğmeleri büyüme ve çürümeyi denemek içindir.

## APK

Her push'ta GitHub Actions (`.github/workflows/habit-world-android.yml`) debug APK üretir:
GitHub → **Actions** → *Habit World – Android APK* → son çalıştırma → **Artifacts** → `habit-world-apk`.
Zip'i aç, `app-debug.apk` dosyasını telefona kur (bilinmeyen kaynaklara izin vermen gerekir).

## Geliştirme

```bash
npm install
npm run dev          # tarayıcıda: http://localhost:5173
npm test             # oyun mantığı testleri
npm run android:sync # web'i derle ve android/ projesine kopyala
npm run android:apk  # Android SDK kuruluysa yerelde APK
```

Capacitor CLI Node 24+ ister. Android Studio ile açmak için: `npx cap open android`.

## Yapı

```
src/game/    durum, kurallar (büyüme/çürüme), kalıcılık, çeviriler
src/world/   voksel motoru: dokular, bloklar, bina planları, ada, sahne
src/ui/      HUD: liste, hotbar, pencereler, piksel ikonlar, sesler
android/     Capacitor Android projesi
```
