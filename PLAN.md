# EnglishBird — Plan ve Kararlar

Bu dosya, "İngilizce Uygulaması — Planlama Dokümanı" (24 Kasım 2026) ve sonrasında alınan
kararların tek kaynaklı özetidir. Doküman ile bu dosya çelişirse **bu dosya geçerlidir**.

## 1. Amaç (özgün brief'ten)

- Günlük konuşma dilini geliştirmek: konuşulanı anlamak ve konuşabilmek, özgüven kazanmak.
- Kendini kandırmayı önlemek: "her gün girdim" ilerleme sayılmaz, yalnızca kanıt sayılır.
- Ezber yalnızca kelime ve kalıpta; geri kalan her şey gerçek zamanlı etkileşim, akışı bozmayan
  geri bildirim ve düşük kaygılı pratik.
- Konuşma ve dinleme aynı konuda bile farklı içerik verir; ikisi için ayrı ayrı 1.200+ senaryo.
- Her gün 1 kalıp + 10 kelime, kesin öğrenilene kadar farklı yollarla.
- Sade arayüz: 4 ekran, her ekranda tek ana eylem.

## 2. Kesinleşen kararlar

| Konu | Karar |
|---|---|
| Kullanıcı | Yalnızca Ufuk. Hesap/giriş yok. Başkasıyla paylaşılmayacak. |
| Cihaz | **Yalnızca iPhone.** Safari'den "Ana Ekrana Ekle" ile PWA olarak kurulur (zorunlu: iOS, kurulmamış sitelerin verisini 7 gün sonra silebilir). |
| Bütçe | **0 ₺.** Geliştirme ve kullanımda hiçbir ücretli servis yok. |
| Repo | GitHub `ufukgit/EnglishBird`, **gizli**. |
| Arayüz | React + TypeScript + Vite, PWA. Arayüz Türkçe, içerik İngilizce. Açık/koyu tema iPhone ayarına uyar. |
| Barındırma | Cloudflare Pages (gizli repoyu ücretsiz yayınlar). |
| Ara katman | Cloudflare Worker (ücretsiz): API anahtarlarını saklar, LLM sağlayıcı zinciri, günlük yedek (KV), bildirim zamanlayıcısı. Tek bir kişisel gizli anahtarla korunur. |
| Yerel veri | IndexedDB, internet yokken de çalışır. Her oturum sonunda Worker KV'ye yedek. |
| Ses tanıma | **25.11.2026 güncellemesi: Whisper asıl yöntem.** Uygulamada Safari ses tanıması ilk kullanımdan sonra (uygulama ses çaldıktan sonra) sonuç vermedi. Ses MediaRecorder ile kaydedilip Worker → Groq Whisper (yedek: Workers AI Whisper) ile yazıya dökülür; Safari ayarlardan seçilebilir yedek. Önceki karar: **Karma (iPhone testi sonrası, 24.11.2026):** Sohbet turlarında Safari `webkitSpeechRecognition`, sürekli modda bas-konuş; düğme bırakılınca son sonuç alınır. Telaffuz odaklı egzersizlerde (shadowing, hedef cümle, minimal çiftler) ve Safari hata verdiğinde Groq Whisper (ücretsiz). |
| Seslendirme | **04.12.2026: insan sesi asıl yöntem (§22)** — Worker → Workers AI Deepgram Aura-1, cihazda önbellekli; yedek iOS `speechSynthesis`: Samantha (en-US), Daniel (en-GB), Karen (en-AU), Rishi (en-IN), ek olarak Moira (en-IE), Tessa (en-ZA). Eğlence sesleri (Bahh, Bells, Zarvox…) filtrelenir. Kelime sınırı olayları çalışıyor, yani etkileşimli transkript vurgusu mümkün. |
| Ses analizi | Web Audio API: duraksama, perde eğrisi, arka plan sesi, telefon filtresi (300–3400 Hz). |
| Mikrofon | Varsayılan bas-konuş; otomatik dinleme ayarlardan açılır. |
| Uygulama adı | EnglishBird |

### LLM zinciri (hepsi ücretsiz katman)

Worker sırayla dener; bir sağlayıcı limit/hata verirse sıradakine geçer.

| Sıra | Sağlayıcı | Model | Kullanım |
|---|---|---|---|
| 1 | Groq | `openai/gpt-oss-120b` | Konuşma turları (en hızlı) |
| 2 | Google Gemini | Flash (analiz), Flash-Lite (yedek tur) | Oturum sonu analizi, yedek |
| 3 | OpenRouter | `:free` modeller | Yedek |
| 4 | Cloudflare Workers AI | ücretsiz kota modelleri | Son yedek |

- Hepsi OpenAI uyumlu arayüzle çağrılır; sağlayıcı eklemek/çıkarmak tek yapılandırma satırıdır.
- Free tier limitleri sık değişir; gerçek rakamlar her sağlayıcının konsolundan doğrulanır.
- Gemini free tier verileri eğitimde kullanabilir — bilerek kabul edildi.
- Ücretsiz limitlere sığmak için **içerik önceden üretilir** (bkz. §4); çalışma anında LLM yalnızca
  canlı konuşma turları ve oturum analizi için çağrılır.

### Günlük hatırlatma

- iOS 16.4+ Web Push (yalnızca ana ekrana eklenmiş uygulamada çalışır).
- **Her gün 20:00'de** başlar, **01:00'e kadar saat başı** tekrarlanır: 20, 21, 22, 23, 00, 01
  (İstanbul saati, UTC+3 → cron `0 17-22 * * *` UTC).
- O günün "Bugün" oturumu tamamlandıysa kalan hatırlatmalar gönderilmez.
  00:00 ve 01:00 hatırlatmaları önceki günün oturumuna aittir.
- Metin nötrdür, baskı kurmaz: "Bugünün oturumu hazır."

### İçerik kaynakları (ücretsiz, açık lisanslı)

| Ne için | Kaynak | Lisans |
|---|---|---|
| Kelime seçimi + CEFR A1–B2 | CEFR-J Wordlist 1.5 (Tono Lab, TUFS) | Araştırma ve ticari kullanımda atıfla ücretsiz (repo README'sinde doğrulandı) |
| CEFR C1–C2 | Octanove C1/C2 profili | CC BY-SA 4.0 |
| Örnek cümle | Tatoeba (Türkçe çevirili) | CC BY 2.0 FR |
| Telaffuz/fonem | CMU Pronouncing Dictionary | BSD tarzı |
| Kalıplar, öbekler, senaryolar, dinleme metinleri | Projede sıfırdan üretilir | Projeye ait |

NGSL-Spoken planlanmıştı ama sitesine geliştirme ortamından erişilemedi; kelimeler CEFR-J listesinden,
günlük konuşmadaki işlevselliğe göre elle seçildi. SUBTLEX-US kullanılmaz (CC BY-NC-ND, türetmeye izin vermez). PHRASE List yalnızca kontrol
referansıdır, içeriği kopyalanmaz. Atıflar `CREDITS.md` dosyasındadır.

## 3. Ürün tasarımı (dokümandan, değişmeden)

- **Günlük akış:** Isınma → Günün kalıbı → Günün 10 kelimesi → Senaryo → Kapanış. Hızlı (5 dk) / Derin (15–20 dk).
- **Ustalaşma merdiveni:** Tanıdı → Hatırladı → Duydu → Kullandı → Kendiliğinden kullandı → Kalıcı.
- **Tekrar:** FSRS (`ts-fsrs`). Bekleyen tekrar > 80 ise o gün 5 yeni kelime.
- **Konuşma:** AI karakterle görev odaklı roleplay, 4 kademeli yardım merdiveni, "Daha doğal nasıl derim?",
  sohbet sırasında düzeltme yok, sonda en fazla 3 düzeltme kartı, ikinci tur.
- **Dinleme:** transkriptsiz dinle → tekrar dinle → transkript → kaçırılanların nedeni.
  0.75×/1×/1.25×, arka plan sesi, dikte, shadowing, etkileşimli transkript, mikro beceriler.
- **Senaryo motoru:** katalog iskeleti (JSON) + AI'nın her oynanışta yeniden giydirmesi; 12 alan, 12 olay türü.
- **CEFR:** konuşma ve dinleme ayrı, A1–C1, her bantta 3 alt basamak, hedef başarı %70–80.
- **Rapor:** günlük 4 satırlık kart, haftalık rapor, haftalık habersiz test, zayıf yönden eyleme.
- **Arayüz:** Ana, Oturum, Rapor, Kütüphane.
- **Görsel dil (25.11.2026 kullanıcı kararı, dokümandaki "maskot yok" kuralını günceller):** renkli ve yuvarlak,
  az metin, oyunsu. Var: kuş maskot (yönergeleri kısa tepkilerle verir, ruh hali: dinliyor/düşünüyor/sevindi/üzüldü),
  senaryo ve sahne karakterleri, animasyonlar, ses efektleri (Web Audio, mikrofon açıkken çalmaz).
  Hâlâ yok: rozet, puan, can, seri, konfeti — ilerleme yalnızca kanıtla gösterilir.

## 4. Mimari

```
iPhone (PWA)                                   Cloudflare (ücretsiz)
┌─────────────────────────────┐              ┌──────────────────────────────┐
│ React UI (4 ekran)          │   HTTPS      │ Worker                       │
│ Ses tanıma (Safari / Whisper)│ ───────────▶ │  /api/chat   → LLM zinciri   │
│ speechSynthesis, Web Audio  │              │  /api/backup → KV            │
│ IndexedDB (tüm durum)       │              │  /api/push/* → abonelik      │
│ Statik içerik (JSON)        │ ◀─────────── │  cron 17–22 UTC → Web Push   │
│ Service worker (offline+push)│   push       └──────────────────────────────┘
└─────────────────────────────┘
```

Önceden üretilen statik içerik (`content/`): kelimeler, kalıplar, egzersiz cümleleri,
senaryo iskeletleri, dinleme metinleri ve soruları.

## 5. Yol haritası

| Aşama | İçerik | Kapı |
|---|---|---|
| **0 · Temel ve içerik iskeleti** | Proje iskeleti, **iPhone ses testi sayfası**, Worker iskeleti; 300 kelime + 60 kalıp (CEFR etiketli), 100 senaryo iskeleti, beklenmedik olay listesi, sistem talimatları | iPhone ses testi sonucu → ses tanıma kararı |
| **1 · MVP: konuşma ve kelime** | Günlük akış, merdiven + FSRS, sesli roleplay, yardım merdiveni, düzeltme kartları, kapanış kartı, yedek, hatırlatma | 14 gün kullanım, habersiz testte ≥ %70 |
| **2 · Dinleme ve seviye** | Dinleme modülü ✅, seviye testi ✅, ayrı seviyeler ✅, zayıf yön motoru ✅, haftalık rapor ✅ | Rapordaki zayıf yönler gözlemle örtüşüyor |
| **3 · Derinleşme** | Shadowing ✅, perde eğrisi ✅, mikro beceriler ✅, katalog 1.200+ / 1.200+ ✅ (konuşma 1.209 senaryo, dinleme 1.200 metin; 04.12.2026) | — |
| **4 · Genişleme** | Dizi/film kesitleri ✅ (YouTube gömülü oynatıcı, sahne kataloğu + kesit kütüphanesi; §21), insan sesi ✅ (§22), serbest konuşma + eller serbest ✅ (§23) | Worker yeniden dağıtılınca otomatik hazırlama açılır |

### Aşama 0 durumu

| İş | Durum |
|---|---|
| Proje iskeleti (PWA), iPhone ses testi, Worker | ✅ |
| 300 kelime/öbek (12 alan × 25, CEFR etiketli) | ✅ `content/words.json` — 04.12.2026: 996 öğeye genişletildi (content/WORDS-EXPANSION.md) |
| 60+ kalıp (67) | ✅ `content/patterns.json` — 04.12.2026: 150 kalıba genişletildi |
| 100+ konuşma senaryosu iskeleti (102) | ✅ `content/scenarios.speaking.json` |
| Beklenmedik olay kütüphanesi | ✅ `content/twists.json` |
| Sistem talimatları (tur, yardım, daha doğal, analiz, seviye kuralları) | ✅ `content/prompts/` |
| 30 günlük varsayılan müfredat | ✅ `content/curriculum.json` |
| iPhone ses testi sonucu | ✅ bkz. §8 |

### Aşama 1 durumu

| İş | Durum |
|---|---|
| IndexedDB veri katmanı, yedek indir/yükle | ✅ |
| FSRS (ts-fsrs, gün içi tekrar yok) + 6 basamaklı merdiven, unutunca bir basamak geri | ✅ |
| Günlük plan: 10 yeni öğe (tekrar > 80 ise 5), sunulmayanlar ertesi güne kayar | ✅ |
| Akış: ısınma (seçeneksiz sesli) → günün kalıbı (sahne, anlam, kart, kullanım) → 10 kelime (tanıt, tanı, hatırla, hızlıda yakala, kullan) → senaryo → kapanış | ✅ (senaryo yer tutucu) |
| Takılan öğeye eksik basamağın egzersizi | ✅ |
| Ana, Rapor, Kütüphane (+Ayarlar) ekranları | ✅ |
| Sesli roleplay: seçici (alan, seviye, 14 gün kuralı), akışlı cevap + cümle cümle seslendirme, 4 kademeli yardım (3. kademe Türkçe ses tanıma), "Daha doğal?", sohbette hata noktası, en fazla 3 düzeltme kartı, ikinci tur ve karşılaştırma | ✅ kod; gerçek anahtarlarla deneme bekliyor |
| 5. basamak (kendiliğinden kullanım) analizden; düzeltmeler hata kartı olarak tekrar kuyruğunda | ✅ |
| Günlük hatırlatma (VAPID anahtarı Worker'da otomatik), otomatik bulut yedeği | ✅ kod; kurulum bekliyor |
| Haftalık habersiz test: 8. günden itibaren haftada bir, 7 günden eski kelimeler, ipucusuz; 30 günden eskiler doğruysa 6. basamak; Rapor'da Aşama 1 hedefi (14 gün, %70) | ✅ |
| Worker kurulumu (Cloudflare, KV, anahtarlar), uygulama bağlantısı | ✅ 25.11.2026 |

## 6. Kullanıcının yapacakları (hepsi ücretsiz, kart istemez)

Aşama 1 kurulumunda gerekir:

- [ ] Cloudflare hesabı (Pages + Worker + KV)
- [ ] Groq API anahtarı (console.groq.com)
- [ ] Google AI Studio Gemini API anahtarı
- [ ] OpenRouter API anahtarı
- [ ] iPhone: Ayarlar → Siri ve dikte açık; uygulama Safari'den "Ana Ekrana Ekle" ile kurulacak

Anahtarlar sohbete yapıştırılmaz; Worker'a `wrangler secret put` ile eklenir.

## 7. Açık riskler

- Safari ses tanıması: güven puanı eksik, sürekli dinleme kopabilir, PWA modunda sorun çıkabilir → ses testi + Whisper B planı.
- Ses tanıma telaffuzu "düzeltebilir" → alternatif sonuçlar, güven puanı, Whisper kelime güveni.
- Free tier limitleri değişebilir → 4 sağlayıcılı zincir, kısa sistem talimatları, önceden üretilmiş içerik.
- iOS veri silme → ana ekrana kurulum zorunlu + KV yedeği.

## 8. iPhone ses testi sonuçları (24.11.2026, iOS 18.7, ana ekrandan PWA)

| Ölçüm | Sonuç | Sonuç için anlamı |
|---|---|---|
| Ses tanıma PWA modunda | Çalışıyor | Safari ile devam edilebilir |
| Kelime doğruluğu (başarılı denemeler) | 3/3 cümlede %100 | Sohbet için yeterli |
| Güven puanı | Geliyor (0.81–0.985) | Düşük güven, telaffuz sinyali olarak kullanılabilir |
| Alternatif sonuçlar | En fazla 4, ama hepsi aynı güven ve sadece büyük/küçük harf farkı | Telaffuz analizi için işe yaramaz → Whisper |
| "No speech detected" ile kesilme | 6 denemenin 3'ünde (biri 1,8 sn'de) | Tek seferlik mod güvenilmez → sürekli mod + bas-konuş + otomatik yeniden deneme + Whisper yedeği |
| Mikrofon ölçümü + ses tanıma birlikte | 3 denemenin 1'inde başarılı | Duraksama ölçümü ses tanımayla aynı anda riskli; Aşama 1'de ayrıca test edilecek |
| Sürekli modda nihai sonuç | Konuşma bitmeden geliyor | Bas-konuş bırakıldığı an sonuç hazır → gecikme ~0 |
| Seslendirme | 4 hedef aksanın hepsi var, kelime sınırı olayları çalışıyor | Dinleme ve etkileşimli transkript planı geçerli |
| Seslendirme ve sessiz mod | iOS `speechSynthesis` sessiz düğmesi açıkken **ses vermez**; Web Audio ve `<audio>` ise çalar | Uygulama ilk açılışta ve sesli adımlarda "Ses gelmiyorsa sessiz modu kapat" ipucu gösterir. Gerekirse B planı: Workers AI Aura-1 ile sunucuda ses üretip Web Audio ile çalmak (ücretsiz günlük kota) |
| Kalıcı depolama | `persisted: false` | Uygulama açılışta `navigator.storage.persist()` ister; KV yedeği şart |

## 9. Kelime ve kalıp öğrenme motoru (30.11.2026, kullanıcı geri bildirimi: "yetersiz")

**Sorunlar:** az tekrar, tekdüze sorular, cümle değerlendirmesi yok, kelimenin derinliği yok, kalıplar tekrar kuyruğunda değildi.

**Kelime egzersizleri** (dokümandaki 7 türün hepsi):

| Tür | Basamak kanıtı |
|---|---|
| Tanıt + sen de söyle (telaffuz) | — |
| Dinle, anlamını seç | 1 |
| Hangisi doğal? | 1 |
| Eşdizim (hangi kelimeyle) | 1 |
| Türkçe durumdan söyle (her seferinde başka durum) | 2 |
| Hızlı konuşmada yakala (1.25×, farklı aksan) | 3 |
| Boşluklu cümleyi söyle | 4 |
| Hata avı (yanlış cümleyi düzelterek söyle) | 4 |
| Kendi hayatından cümle (yapay zekâ değerlendirir) | 4 |
| Söylemeden anlat (yapay zekâ tahmin eder) | — |

**Derin oturumda yeni kelimeler turlar halinde ve karışık sırayla:** tanıt+tanı → Türkçeden söyle → doğal/eşdizim/hızlı → kullan/hata avı/kendi hayatın/anlat.
**Öğrenene kadar:** yanlış cevap aynı oturumda 3 adım sonra farklı bir durumla geri gelir (en fazla 2 kez). Kapanışta "tekrar gereken X öğeden Y'sini oturttun".
**Tekrarlar:** öğenin basamağına ve deneme sayısına göre her seferinde başka bir tür ve başka bir cümle.

**Kalıp:** sahne → kart → dinle-tekrar et (3 varyasyon) → durumda kur (yapay zekâ değerlendirir + örnek cevap) → diyalog boşluğu → Türkçeden çeviri → Türk konuşucu hata avı. Kalıplar tekrar kuyruğunda; basamaklar: sahne 1, durum 2, diyalog 3, çeviri/hata avı 4, senaryoda kendiliğinden 5.

**İçerik (kullanıcı kararı: ikisi birlikte):**
- Temel set (`content/src/drills.*.txt` → `content/drills.*.json`): 300 kelimenin her biri için ek durum, doğal/doğal olmayan çift, eşdizim, hata avı; 67 kalıbın her biri için örnek cevaplar, 2 çeviri, diyalog, hata avı.
- Her gün yapay zekâ o günün kelimeleri ve kalıbı için taze malzeme üretir (IndexedDB `drills`), ana ekran açılınca arka planda.

## 10. Kelime tekrarı etkinliği (03.12.2026, kullanıcı isteği)

Ana ekranda **Kelime tekrarı** → kaynak seç: Vadesi gelenler / Zorlandıkların (düşük basamak ya da son denemelerde < %60) / Bugün öğrendiklerin / Karışık.
En fazla 10 kelime, her biri üç turda başka bir yönden: Türkçeden söyle → doğal mı / eşdizim / hızlı dinleme / tanıma → kullan / hata avı / kendi hayatından / söylemeden anlat. Öğrenene kadar döngüsü ve "Geç" geçerli.
Pratiktir: yalnızca vadesi gelen kelimeler tekrar takvimini günceller; günü "tamam" saymaz, hatırlatmayı durdurmaz.

## 11. Kalıp tekrarı etkinliği (03.12.2026, kullanıcı isteği)

Ana ekranda **Kalıp tekrarı** → Vadesi gelenler / Zorlandıkların / Günün kalıbı / Karışık. En fazla 5 kalıp, her biri dört turda:
durumda kur (yapay zekâ değerlendirir) → dinle-tekrar et ya da diyalogda cevap ver → Türkçeden çevir → hata avı ya da başka bir durum. Kelime tekrarıyla aynı kurallar (pratik; yalnızca vadesi gelenler takvimi günceller).

## 12. Kütüphaneden seçerek tekrar (03.12.2026, kullanıcı isteği)

Kütüphane → Kelimeler/Kalıplar → **Seç ve tekrar et** → işaretle (en fazla 15 kelime / 8 kalıp) → **Seçilenleri tekrar et**.
Seçim kelime/kalıp tekrarıyla aynı turlarla oynanır; bitince Kütüphane'ye dönülür.
Güncelleme: Kütüphane bütün içeriği gösterir (996 kelime / 150 kalıp), Tümü / Öğrendiğim / Yeni filtresi, arama ve alan başlıkları vardır.
Henüz öğrenilmemiş bir öğe seçilirse tekrar onu önce tanıtır (kelime: tanıt+tanı; kalıp: kart+dinle-tekrar et) ve tekrar takvimine ekler;
o öğe müfredatta artık "yeni" olarak tekrar gelmez.

## 13. Cümle kurma — yazarak (03.12.2026, kullanıcı isteği)

Ana ekranda **Cümle kur**: öğrendiğin kelimelerden 6 tanesi (önce zorlandıkların ve vadesi gelenler).
Görevler dönüşümlü: kendi hayatından serbest cümle / Türkçe durumu bu kelimeyle yaz / iki kelimeyi aynı cümlede kullan.
Yazılanı yapay zekâ değerlendirir (`content/prompts/write-judge.md`): kelimeler doğru kullanıldı mı, dilbilgisi, yazım; doğal hali farkları vurgulanarak ve Türkçe açıklamayla gösterilir.
Yanlışsa bir kez düzeltip tekrar yazılabilir; ilk denemedeki düzeltme hata kartı olarak tekrar kuyruğuna girer. Doğru yazım 4. basamak kanıtıdır.
Pratiktir (günü bitirmez). Worker yoksa yalnızca kelimenin geçip geçmediği kontrol edilir ve örnek cümle gösterilir.

## 14. Telaffuz ve eksik kelime geri bildirimi (04.12.2026, kullanıcı geri bildirimi)

Sorun: Whisper yanlış telaffuzu doğru kelimeye çeviriyordu ("deliışıs" → "delicious"); cevap yalnızca hedef kelimeye bakılarak doğru sayılıyordu ("I am full for dessert" → doğru).
- **Eksik/fazla kelimeler:** cevap örnek cümleyle kelime kelime karşılaştırılır (Eksik / Fazla-farklı). Hedef kelime doğru ama eksik varsa "Neredeyse! Eksik var" ve "Doğrusunu tekrar et".
- **Telaffuz:** kayıt telefonda 16 kHz WAV'a çevrilir, Worker `/api/pronounce` → Gemini (Flash-Lite, olmazsa Flash) sesi dinler; hatalı kelimeler "sen: … → doğrusu: … /IPA/ + Türkçe ipucu" ve yavaş dinleme ile gösterilir. Kelime tanıtımı, Türkçeden söyle, boşluk, hata avı, düzelt, dinle-tekrar et, kalıpla kur ve kendi cümlende çalışır (senaryoda değil).
- Rapor: "Telaffuz: en çok zorlandıkların". Ayarlar'dan kapatılabilir.

## 15. Aşama 2 açıldı — Dinleme modülü (04.12.2026, kullanıcı kararı: kapı beklenmeden)

Ana ekranda **Dinleme** (2 kısa metin, sonunda "Bir tane daha"). Pratiktir, günü bitirmez.
- **İçerik:** `content/src/listening.N.txt` → `content/listening.json`; 108 metin (12 alan × 9; A1–B2 24'er, C1 12).
  Biçimler: konuşma, anons, sesli mesaj, talimat, telefon menüsü, hikâye, tartışma, kulak misafiri, toplantı. Her satırın konuşmacısı ve aksanı ayrı.
  Derleyici her metin için B1 üstü / sözlükte olmayan kelimeleri işaretler (CEFR-J).
- **Akış:** yazısız dinle (0.75× / 1× / 1.25×, ortam gürültüsü: kafe, sokak, istasyon, ofis) → Türkçe sorular; yanlışta seçenekler kilitlenir, "Bir daha dinle" ile ikinci şans
  → dikte (bir satır; küçük yazım hataları sayılmaz) → metin: kaçırılanlar işaretli, satıra dokununca o satır çalar, 🇹🇷 Türkçesi (yapay zekâ, önbellekli), zor kelimeler
  → **Neden kaçırdın?** sayı/isim, bilmediğin kelime (seviyenin üstü), bağlı/zayıf okunan sesler, aksan farkı, hız.
- Kayıt: `meta.listenHistory` (ilk dinleyişte doğru, dikte, nedenler); oturum kaydı `kind: 'listening'`. Seçim: dinleme seviyesine göre, son 14 günde dinlenmemiş, alanlar karışık.

## 16. Seviye testi — konuşma ve dinleme ayrı (04.12.2026)

Ana ekranda **Seviye testi** (hiç test yoksa ya da son test 28 günden eskiyse görünür); Rapor → Seviye → "Yeniden ölç". Rota `#/level`.
- **Ölçek:** 15 basamak, A1-1 … C1-3 (her seviye üç basamak). Ayarlarda `level` + `speakStep`, `listenLevel` + `listenStep`.
- **Dinleme (6 metin, ~6 dk):** dinleme modülünün test modu: hız sabit, her soruya tek hak, en fazla iki dinleyiş, metin ekranı yok.
  Başarı = %60 sorular + %40 dikte (ikinci dinleyişte ×0.88). Metnin zorluğu: seviyesi + hız, gürültü, aksan, uzunluk.
- **Konuşma (6 görev, ~6 dk):** 30 görev (her basamağa 2; soru-cevap, anlatma, fikir savunma, canlandırma). Soru sesli sorulur, Türkçe görev yazılı.
  Yapay zekâ değerlendirici (`content/prompts/level-speak.md`) cevabın gösterdiği basamağı ve hedef seviyeye göre başarıyı (0–1) verir;
  yapay zekâ yoksa kaba tahmin (uzunluk, çeşitlilik, bağlaçlar, hız).
- **Uyarlama:** Rasch modeli, Bayesçi tahmin (geniş ön kabul, tüm cevaplar birlikte). İlk üç görevde başarılıysan 2 basamak yukarı yoklar, sonra tahmine oturur.
  Konuşma sonucu = uyarlamalı tahmin ile değerlendiricinin basamak tahminlerinin ortancasının ortalaması.
  Simülasyon (6 görev): sonuçların %85–95'i gerçek basamağın ±1 içinde.
- **Sonrası (%70–80 kuralı):** seçiciler basamağa bakar — basamak 3'te bir üst seviyeden görev sık, basamak 1'de bir alt seviyeden.
  Günlük sonuçlar izlenir (`meta.levelTrack`): son 6 sonucun ortalaması ≥ %88 → bir basamak yukarı, < %60 → bir basamak aşağı.
  Dinlemede her metnin başarısı, konuşmada senaryo hedefine ulaşma kullanılır.
- Kayıt: `meta.levelTests` (tarih, iki basamak, konuşmadaki zayıflıklar); oturum `kind: 'leveltest'`. Testler: `tests/e2e-level.cjs`.

## 17. Zayıf yön motoru (04.12.2026)

`src/lib/weakness.ts`. Son 21 günün kanıtından zayıf yönleri çıkarır; her biri için kanıt (sayılarla) ve somut eylem.
- **Kaynaklar:** senaryo başarısı alan alan; beklenmedik olay türü (analiz artık `twistHandled` döner); düzeltme kartları hata türüne göre
  (tekrarda yine yanlış yapılanlar iki kat); telaffuzda en az iki kez zorlanılan kelimeler; dinlemede kaçırma nedenleri ve alanlara göre soru başarısı;
  son seviye testindeki konuşma zayıflıkları.
- **Hata türleri sabit:** articles, tense, prepositions, word-order, questions, agreement, missing-word, word-choice, collocation, directness, register, pronunciation
  (senaryo notları, analiz ve yazma değerlendiricisi aynı listeyi kullanır; eski serbest etiketler eşlenir).
- **Sıralama:** şiddet (hedef %75 başarıdan uzaklık, az veride yumuşatılmış) × güven (kanıt sayısı).
- **Günün odağı** (`meta.focus`, gün başında hesaplanır) seçicilere gider:
  yeni kelimeler — zayıf alanın kelimeleri kuyruktan ve müfredatın sonraki 7 gününden öne alınır (kotanın yarısına kadar);
  tekrar — zayıf alan ve telaffuzda zorlanılan kelimeler, zayıf türdeki düzeltme kartları önce;
  senaryo — zayıf alan +25, zayıf olay türü +25; dinleme — zayıf alan ve zayıf nedeni çalıştıran metinler (sayı, aksan, hız, bağlı sesler, kelime) önce.
- **Görünüm:** Rapor → Zayıf yönler (ilk 5, kanıt + eylem + örnekler); ana ekranda "🎯 Odak". Test: `tests/e2e-weak.cjs`.

## 18. Haftalık rapor (04.12.2026)

Rapor → **Haftalık rapor** (rota `#/week`, geçmiş haftalar `#/week/-1` …; ‹ › ile gezilir). Hafta pazartesi–pazar.
Pazartesiden itibaren geçen haftanın raporu açılmadıysa ana ekranda "📊 Geçen haftanın raporu hazır".
- **Süreler:** konuşma (oturumlardaki konuşma süresi) ve dinleme süresi, pratik günü — her biri geçen haftayla karşılaştırmalı.
- **Kanıt:** senaryoda hedefe ulaşma, dinlemede ilk seferde doğru, dikte yüzdesi (geçen haftayla), yeni kelime, cümlede kullanılan kelime.
- **Seviye:** konuşma ve dinleme basamağı, hafta içindeki değişim (`meta.levelLog`: her gün ve her değişimde kayıt).
- **En büyük 3 zayıf yön** ve somut eylem (zayıf yön motorundan). Her haftanın özeti `meta.weekSnapshots`'ta saklanır;
  **geçen haftanın odağı** bu hafta ne durumda: düzeliyor / aynı / kötüleşti / artık zayıf yön değil.
- Rozet, seri, puan yok. Test: `tests/e2e-weekly.cjs`.

## 19. Aşama 3 — Taklit (shadowing) ve tonlama eğrisi (04.12.2026)

Ana ekranda **Taklit** (Dinleme'nin yanında, rota `#/shadow`). 5 cümle: günün kalıbının sahnesinden 1, evet/hayır sorusu, ne/nerede sorusu, bildirme cümleleri
(dinleme metinlerinden 5–14 kelimelik satırlar; 280 cümle, katalog büyüdükçe artar).
- **Akış:** cümle yazılı; vurgulanacak kelimeler kalın, odak kelime altı çizili, sonda ↘/↗. Dinle (1× / 0.75×) → hemen tekrar et → geri bildirim → "Bir daha" ya da Devam.
- **Analiz (`src/lib/prosody.ts`):** kayıt 16 kHz'e çevrilir, YIN ile perde çıkarılır, Whisper'ın kelime zamanlarıyla hizalanır.
  - Tonlama sonu: odak kelimeden sona hareket (bildirme ve ne-sorusu ↘, evet/hayır sorusu ↗).
  - Canlılık: ses aralığı (yarım ton, p90−p10): < 3.5 tekdüze, 3.5–6 iyi, 6+ canlı.
  - Vurgu: içerik kelimelerinin perde + enerjisi, işlev kelimelerinin ortancasının belirgin üstünde mi.
  - Ritim: modele göre süre oranı (seslendirme süresi ölçülür) ve noktalama olmayan yerde ≥ 0.45 sn duraklar.
  - Grafik: sarı kalın şerit = hedef (kurallarla üretilir: iPhone seslendirmesi kaydedilemediği için), mavi çizgi = sen; kelimeler altta, vurgulananlar yeşil, kaçanlar kırmızı.
- **Zayıf yön motoru:** taklit kayıtlarından tekdüze ses, vurgu, ritim, soru sonu, cümle sonu. Soru sonunda zorlanıyorsan taklitte iki evet/hayır sorusu gelir.
- Whisper yoksa yalnızca kelime farkı gösterilir. Kayıt: `meta.shadowHistory`, oturum `kind: 'shadowing'`.
- Testler: `tests/prosody.test.ts` (sentetik sesle 14 kontrol), `tests/e2e-shadow.cjs` (sahte tekdüze mikrofon → raporda tekdüze ses).

## 20. Aşama 3 — Mikro beceriler: kulak eğitimi (04.12.2026)

Ana ekranda **Kulak** (Dinleme ve Taklit'in yanında, rota `#/micro`). 10 kısa soru, her biri ~10 sn: dinle → seç → açıklama + "İkisini art arda dinle".
- **Ses ayrımı:** Türkçe konuşanların karıştırdığı 11 çift (ship/sheep, bad/bed, cat/cut, thin/tin, think/sink, they/day, west/vest, full/fool, work/walk,
  bag/back, sing/sin), ~75 kelime çifti. Her çiftin ağız/dil ipucu var.
- **Sayılar:** 13/30…19/90 cümle içinde, saatler (quarter to, half eight), fiyatlar (fifteen fifty), tarih ve yıllar, telefon numarası.
- **Kısaltmalar ve ekler:** can/can't, I'd/I'll, -ed, -s, 've, they're/they were, do you/did you — iki neredeyse aynı cümleden hangisi söylendi.
- **Yutulan kelimeler:** cümle boşluklu görünür, hızlı söylenir; to/of/at/for gibi zayıf okunan kelime seçilir.
- **Kişiselleştirme:** son 21 günde ≥ 4 denemede %70 altı kalan tür zayıf yön olur ("Kulak: …"), sette daha sık gelir. Dinlemede sayı kaçırıyorsan
  sayılar, bağlı ses/hız sorunun varsa kısaltma ve yutulan kelimeler, aksan sorunun varsa farklı aksanlar artar. Telaffuzda zorlandığın kelimeler
  (th, w, -ng…) ilgili ses çiftini getirir. Sorular %25 ihtimalle başka aksanla gelir.
- Kayıt: `meta.microHistory`, oturum `kind: 'micro'`. Test: `tests/e2e-micro.cjs`.

## 21. Aşama 4 — Dizi/film kesitleri (04.12.2026, kullanıcı kararı: katalog bitince doğrudan)

Amaç: sentetik sesten (TTS) gerçek konuşmaya geçiş — doğal hız, üst üste konuşma, müzik/efekt altında konuşma, gerçek aksanlar.

**Neden hazır video listesi yok:** Telif ve doğruluk. Bağlantısı doğrulanamayan video kimlikleri uydurmak yerine
iki katmanlı katalog:
1. **Sahne kataloğu** (`src/lib/clips.ts`, 72 sahne türü, her alanda ≥6, CEFR + alan etiketli): "kafede sipariş sahnesi", "iş görüşmesi sahnesi",
   "kavga sonrası özür"… Her biri YouTube'da arama bağlantısı açar. Zayıf yön alanı öne alınır; "↻ Başka sahneler" düğmesi 6’şarlı sayfalarla tüm kataloğu gezer (04.12.2026: 31 → 72).
2. **Kesit kütüphanem** (cihazda, `meta.clips`): YouTube'da sahneyi bul → Paylaş → Bağlantıyı kopyala → Kesitler'e yapıştır,
   başlangıç/bitiş saniyesini seç (en çok 3 dk).

**Hazırlama (tek seferlik, sonra çevrimdışı):**
- Worker `POST /api/clip`: Gemini YouTube bağlantısını doğrudan izler (videoMetadata başlangıç/bitiş). Döner: zaman damgalı transkript,
  konuşmacılar, CEFR, Türkçe görev, 2–3 Türkçe soru (doğru ilk), dikte satırı, B1+ kelime sözlüğü.
- Gemini videoyu açamazsa ya da Worker yoksa: kullanıcı YouTube'daki "Transkripti göster" metnini yapıştırır. Worker varsa sorular
  `/api/chat` ile, yoksa cihazda üretilir (boşluk doldurma: "Hangi kelimeyi duydun?").

**Alıştırma akışı (Dinleme modülüyle aynı mantık):** altyazısız izle (izleme sayısı kaydedilir; 0.75× ve "son 5 sn" düğmeleri) →
Türkçe sorular → dikte (yalnız o satırın zaman aralığı oynar) → transkript + kelimeler (satıra dokun → o andan oynat).

**Kanıt ve tekrar:** sonuç `listenHistory`'ye `src: 'clip'` ile yazılır; kaçırma nedenleri (sayı, bağlı ses, hız…) dinlemeyle aynı
zayıf yön hesabına girer, alan istatistiğine girmez. Ayrıca "Gerçek konuşma" zayıf yönü: son 21 günde ≥ 3 kesitte ilk izleyişte soru
doğruluğu %70 altı → "Önce 0.75× izle, sonra normal hızda tekrar". Kesit tekrarları: dikte ≥ %90 → 14 gün, değilse 3 gün sonra
"tekrar izle" listesinde öne çıkar.

**Oynatıcı:** YouTube IFrame API (`youtube-nocookie.com`, `playsinline`), start/end, hız 0.75/1. Gömme kapalı videolarda
"Bu video başka sitelerde oynatılamıyor — başka bir yükleme dene" uyarısı.
Test: `tests/e2e-clips.cjs` (sahte YT oynatıcı + yapıştırılmış transkript, çevrimdışı yol).

## 22. İnsan sesi (04.12.2026, kullanıcı geri bildirimi: "robot sesi")

- **Worker `POST /api/tts`** `{text, voice, lite, store}` → MP3. Model `TTS_MODEL` (varsayılan `@cf/deepgram/aura-1`).
  Workers AI ücretsiz kotası günde 10.000 nöron (Whisper/LLM yedekleriyle ortak); Aura-1 ≈ 1,36 nöron/karakter →
  günlük bütçe `TTS_DAILY_CHARS` = 5000 karakter (KV sayacı, UTC gün). Bütçe dolunca yalnızca tek konuşmacılı
  istekler (`lite`) MeloTTS'e düşer (~19 nöron/dk); diyaloglar iPhone sesine döner (hepsi aynı sesle konuşmasın diye).
  Üretilen Aura sesi KV'de saklanır (`store:false`: sohbet cevapları saklanmaz).
- **Uygulama** (`src/lib/tts.ts`): ses önce cihaz önbelleğinden (Cache Storage `eb-tts-v1`), yoksa Worker'dan; aynı
  cümle için tek istek. Tek `<audio>` öğesi, ilk dokunuşta sessiz sesle açılır (iOS); sessiz düğmesi açıkken de çalar.
  İstek başarısızsa 10 dk doğrudan iPhone sesi. MeloTTS sesi cihazda saklanmaz.
- **Sesler:** ABD asteria/orion/luna/arcas/stella/perseus/hera/zeus, İngiliz athena/helios; konuşmacılar sırayla
  kadın/erkek. Avustralya/Hint aksanının Aura sesi yok: iPhone'da o aksanın Premium/Gelişmiş sesi varsa o, yoksa
  Avustralya → İngiliz, Hint → ABD insan sesi (dinleme satırlarının %40'ı bu aksanlarda).
- Dinleme satırları çalmadan önce topluca indirilir; roleplay'de cevap akarken sıradaki cümle önceden indirilir.
- Ayarlar → Seslendirme: İnsan sesi (varsayılan) / iPhone sesi, "▶ Sesi dene".
- Testler: `tests/worker-tts.test.ts` (önbellek, bütçe, MeloTTS, yetki), `tests/e2e-tts.cjs` (çalma, cihaz önbelleği,
  iPhone sesi modu, dinlemede konuşmacı başına ses, hata → iPhone sesi ve bekleme).

## 23. Serbest konuşma ve eller serbest mod (04.12.2026, kullanıcı isteği)

- **Ana ekran → Serbest konuşma** (`#/talk`, `src/screens/FreeTalk.tsx`): tür (Sohbet / Senaryo), konu (12 alan +
  "Kendi konum"), seviye (A1–C1). **Sohbet:** olaysız arkadaş sohbeti (`freeChat`, senaryo geçmişine yazılmaz);
  **Senaryo:** seçilen alandan katalog senaryosu. İkisinde de tur sınırı yok (`FREE_RULES`: yapay zekâ konuşmayı
  kendisi bitirmez, yeni açı/soru getirir). Bitir → analiz, en fazla 3 düzeltme kartı (tekrar kuyruğuna girer).
- **Eller serbest** (sohbet ekranında ve senaryo kartında, `settings.handsFree`): karşı taraf susunca mikrofon
  kendiliğinden açılır, sen susunca (1,7 sn) kayıt gönderilir. Whisper'da ses düzeyi Web Audio ile ölçülür
  (`src/lib/vad.ts`: ilk 0,4 sn ortam gürültüsü, eşik ×3; ≥0,2 sn ses = konuşma); Safari motorunda ara yazı izlenir.
  9 sn hiç konuşma yoksa kayıt gönderilmeden durur ("Duyamadım. Hazır olunca mikrofona dokun"), kendiliğinden
  yeniden başlamaz. Ses ölçülemiyorsa (hep sıfır) kayıt yine gönderilir. Yardım istenince dinleme bırakılır,
  yardım (ve 3–4. kademede seslendirmesi) bitince yeniden dinler. Eller serbestte mikrofon dokun-başlat/bitir.
- Test: `tests/e2e-free.cjs` (dokunmadan 3 tur, sessizlikte durma, dokununca yine sessizlikle bitme, yardımda
  duraklama, kapatma, düzeltme kartı, senaryo türü).

## 24. Yedek güvenliği (04.12.2026, kullanıcı sorusu: "veriler silinirse?")

- Otomatik bulut yedeği: her ders/etkinlik bitince (ders, dinleme, taklit, kulak, kesit, seviye testi, serbest
  konuşma) tüm yerel veri Worker'a (KV) gönderilir.
- Worker artık şunları tutar: `backup` (en son), `backup-prev` (bir önceki), `backup:YYYY-MM-DD` (her günün son
  kopyası, 40 gün), `backup:keep:<zaman>` (yeni yedekte öğe sayısı yarıdan fazla düşerse eski kopya 120 gün).
  Böylece veriler silinip fark edilmeden birkaç etkinlik yapılsa bile eski iyi kopya kaybolmaz.
- Ayarlar → Buluttan geri yükle: yedek listesi (tarih, öğe sayısı, tür) → seç → onay → geri yükle.
- Elle: Ayarlar → Yedeği indir / Yedeği yükle (JSON dosyası).
- Uygulama ana ekrandan silinirse Worker adresi ve gizli anahtar da gider; kullanıcı bunları ayrıca saklamalı.
- Testler: `tests/worker-backup.test.ts`, `tests/e2e-backup.cjs`.

## 25. Kesit ekleme iyileştirmesi (04.12.2026, kullanıcı geri bildirimi)

Sorunlar: bitiş zorunluydu (en çok 3 dk), iPhone sayı klavyesinde ":" yok, 5 videodan 4'ünde otomatik hazırlama
başarısız olup elle transkripte düşüyordu (sebep gösterilmiyordu).
- Bağlantı yapıştırılınca video önizlemesi açılır (YouTube düğmeleriyle). Zaman alanları boşsa **videonun tamamı**
  (süre oynatıcıdan); "⏱ Buradan başla / Burada bitir" o anki konumu yazar. Elle yazımda `1.57`, `1,57`, `1:57`
  kabul edilir (`inputmode=decimal`). Bir kesit en çok 30 dk.
- Uzun aralık 10 dakikalık parçalara bölünüp sırayla hazırlanır ("Hazırlanıyor… 2/3"), sonra birleştirilir
  (satırlar zamana göre, parça başına 2 soru, en çok 6; sözcükler 12; seviye en zoru).
- Worker `/api/clip`: Gemini kota/sunucu hatasında bekleyip bir kez yeniden dener, sonra Flash-Lite. Gemini
  izleyemezse YouTube'un İngilizce altyazısını (elle yazılmış önce, yoksa otomatik) döndürür; sorular uygulamada
  bu metinden üretilir. Hata sebebi Türkçe (kota, video kapalı, anahtar…) ve "Ayrıntı" ile gösterilir; elle
  transkripte zorlanmaz, düğme "Tekrar dene" olur.
- Testler: `tests/worker-clip.test.ts`, `tests/e2e-clipprep.cjs`, `tests/clips.test.ts` (zaman biçimi, birleştirme).

## 26. Teşhis sayfası (Ayarlar → Diğer → 🩺 Teşhis, `#/diag`)
- **Cihaz:** sürüm, ana ekrandan açık mı, kalıcı depolama, yerel veri boyutu, Worker adresi, ses tanıma motoru, seslendirme modu, cihazda saklı insan sesi sayısı.
- **Testler:** Worker `GET /api/health` (anahtarların varlığı — değerleri asla dönmez —, model adları, bugünkü insan sesi kullanımı/bütçe) → kısa yapay zekâ isteği (süre + sağlayıcı) → "Test." insan sesi → bulut yedeği listesi.
- **Son hatalar:** `src/lib/diag.ts` (localStorage `eb-diag`, son 60). Yapay zekâ, insan sesi, Whisper, yedek ve kesit hazırlama hataları buraya düşer; ses tanıma kaydındaki gerçek hatalar da eklenir. "Hepsini kopyala" ile metin olarak paylaşılır.
- Test: `tests/e2e-diag.cjs`.

## 27. Kendi kelimelerim: kesit ve sohbet kelimeleri tekrara (`src/lib/mywords.ts`)
- **Nereden:** kesit metin ekranındaki kelimeler ve her konuşma (senaryo/serbest sohbet) sonundaki "Karşındakinin kullandığı işe yarar ifadeler" (analiz çıktısına `phrases`: en fazla 5, Türkçesi ve geçtiği cümleyle). Her birinde "+ Tekrara".
- **Nasıl:** kelime havuzunda varsa yeni kelime sırasının başına girer (bütün basamak merdiveniyle öğrenilir). Yoksa *kelime kartı* olur: hata kartı altyapısı, `kind: 'vocab'`, id `voc-…`. Ertesi gün vadesi gelir.
- **Tekrarda:** Türkçesi görünür, İngilizcesi söylenir; "Hatırlamıyorum, göster" yardım sayılır (FSRS Hard/Again). Günlük oturumda hata kartlarından ayrı sırada (hızlı 2 / derin 4), "Tekrar → Vadesi gelenler" turunun sonunda en fazla 8.
- Zayıf yön motoru kelime kartlarını dilbilgisi hatası saymaz. Kütüphane → Kelimeler → "Kendi kelimelerim": liste ve silme.
- Test: `tests/e2e-free.cjs` (ifadeleri ekleme), `tests/e2e-mywords.cjs` (kart tekrarı, listeleme, silme).

## 28. Sohbet arkadaşı hafızası (`src/lib/buddy.ts`, meta `buddy`)
- Serbest **sohbet** bitince, analizle aynı anda kısa bir istek: kullanıcının kendisi hakkında anlattıkları en fazla 14 kısa İngilizce not olarak güncellenir (eskiyen not düzeltilir/silinir) + o sohbetin bir cümlelik özeti (son 5 sohbet).
- Sonraki sohbetin sistem istemine "WHAT YOU REMEMBER ABOUT THE LEARNER" bölümü eklenir: arkadaş bir iki kez doğal biçimde önceki konuşmalara döner; listede olmayan anı uydurmaz, not tuttuğunu söylemez.
- Sonuç ekranında "🧠 Bir dahaki sohbette hatırlayacağım" (yeni notlar). Seçim ekranında "Seni hatırlıyorum: N not": tek tek silme ve "Hepsini unut".
- Notlar cihazda kalır, bulut yedeğine girer. Senaryo türünde hafıza kullanılmaz. Güncelleme başarısız olursa eski hafıza kalır, Teşhis kaydına düşer.
- Test: `tests/e2e-free.cjs`.

## 29. Akıcılık ölçümü (`src/lib/fluency.ts`, meta `fluency`)
- Her konuşmada (günlük senaryo, serbest sohbet/senaryo) öğrenci turu başına: kelime sayısı, konuşma aralığı (Whisper kelime zamanlarıyla ilk kelimeden son kelimeye; Safari'de kayıt süresinden tahmin), uzun duraklama (kelimeler arası >0,8 sn), dolgu sesleri (um/uh/er).
- Konuşma özeti: **hız** (kelime/dk; yalnız 3+ kelimelik turlardan), **tur başına kelime**, **100 kelimede uzun duraklama** (en az 20 ölçülü kelimeyle), **yardım oranı** (ipucu istenen turlar).
- Sonuç ekranında "Akıcılık" kartı: önceki 5 konuşmanın ortalamasına göre ▲/▼. Haftalık raporda "Akıcılık": bu hafta vs geçen hafta + son 8 haftanın hız çubuk grafiği (dokununca hafta, hız, konuşma sayısı).
- Test: `tests/fluency.test.ts`, `tests/e2e-fluency.cjs`, `tests/e2e-free.cjs`.

## 30. Kota göstergesi (Teşhis → "Bugünkü kullanım", `src/lib/usage.ts`)
- Sayım cihazda (localStorage `eb-usage`, son 14 gün): Worker'a fazladan KV yazması yok (ücretsiz KV günde 1.000 yazma).
- Worker her cevapta hangi servisin cevap verdiğini (`x-provider` / `provider`), önce denenip başarısız olanları (`x-fallback` / `fallback`, ör. `gemini-flash-latest:429`) ve Groq'un kalan günlük isteğini (`x-quota-left` / `left`) bildirir.
- Gösterilen: Groq sohbet (istek, ≈token / günlük 200 bin), Groq Whisper (istek, dakika ses / günlük 480 dk), Gemini Flash ve Flash-Lite (istek; günlük sınır hesaba göre değişir, AI Studio'da), yedekler, insan sesi (Worker'daki sayaç / bütçe). 429 alınan servis "⚠ Kota doldu (saat): yedek servise geçildi".
- Sınırlar (Groq belgeleri, 2026): gpt-oss-120b 1.000 istek ve 200 bin token/gün; whisper-large-v3-turbo 2.000 istek ve 28.800 sn ses/gün.
- Test: `tests/worker-clip.test.ts` (`fallbackTag`), `tests/e2e-diag.cjs`.

## 31. Açılış hızı: içerik ve ekranlar tembel yüklenir
- Açılışta çalışan JS ~3,2 MB'tan ~0,8 MB'a indi: ana ekran kodu (337 KB) + kelime/kalıp/müfredat (449 KB).
- Ayrı parçalar, ilk gerektiklerinde: dinleme kataloğu (`loadListening`, 1,05 MB), senaryo kataloğu (`loadScenarios`, 0,6 MB; zayıf yön hesabı için ana ekran çizildikten sonra), temel alıştırmalar (`drills.ts`, 0,58 MB; ilk oturumda). Ana ekran dışındaki bütün ekranlar `React.lazy`.
- Service worker hepsini yine önbelleğe alır: çevrimdışı çalışma değişmedi.
- Ölçüm (masaüstü Chromium, 4× yavaş CPU, yerel ağ): ana ekran ~570 → ~470 ms. Asıl kazanç iPhone'da ilk açılışta ve güncellemeden sonra (indirilen/çözümlenen kod 4 kat az).

## 32. Kartlar (çevrilebilir kelime ve kalıp kartları) ve sade ana ekran
- **Deste** (`src/lib/deck.ts`, meta `deck`): mevcut tekrar sisteminden ayrı, kendi kutu takvimi (1→3→7→16→35 gün; bilemeyince kutu 1, aynı tur sonunda bir kez daha). Günde en fazla 15 yeni kart; vadesi gelenler önce.
- **Kendiliğinden büyür:** 📘 derste öğrenilen kelime/kalıplar · ✏️ "+ Tekrara" ile eklenenler · 🎬 kesit kelimeleri + kesit metninde geçen kalıp/öbekler · 🎧 dinlenen metinlerin zor kelimeleri (Türkçesi yoksa yapay zekâ çevirir) + metinde geçen kalıp/öbekler · 💬 konuşmalarda karşındakinin ifadeleri + geçen kalıplar · 🌱 her gün havuzdan 5 kelime + 2 kalıp (zamanla bütün havuz).
- Kalıp eşleştirme: `I'd rather… than…` → `\bi'd rather\b.*\bthan\b`; öbekler ve B1+ kelimeler de aranır; geçtiği cümle kartın örneği olur.
- **Kart ekranı** (`#/cards`): dokun → çevir (3B dönüş), arkada Türkçesi + İngilizcesi; 🔊 dinle, 🐢 yavaş, "Örnek" (kelime/kalıp vurgulu, dokununca okunur). Bildim/Bilemedim (çevrilmiş kartı sağa/sola kaydırmak da olur). Kelime/Kalıp filtresi, 🇬🇧→🇹🇷 / 🇹🇷→🇬🇧 yön. Bitince "Serbest çalış".
- **Ana ekran:** üstte küçük göstergeler; kuş + günün kalıbı; günün dersi (Derin/Hızlı); bildirimler; 4 büyük kutu: Konuş, Dinle, Kartlar (bugünkü kart rozeti), Sahneler; "Daha fazla" altında Taklit, Kulak, Cümle kur, Kelime tekrarı, Kalıp tekrarı, Seviye testi (açık/kapalı hatırlanır).
- Test: `tests/deck.test.ts`, `tests/e2e-cards.cjs`; ana ekranı kullanan testler yeni düzene göre güncellendi.

## 33. Kartlar: sesli mod (🎤 Sesli)
- Deste ekranında "🎤 Sesli" açıkken önde Türkçe olur; İngilizcesini mikrofona söylersin (ayarlardaki bas-konuş / dokun-konuş).
- Kontrol cihazda: söylenen metin kartın İngilizcesinin anahtar kelimelerini sırayla içeriyor mu (`containsTarget`; kalıplarda "…" boşluğu serbest, "um" gibi dolgular sorun değil). Kart kendiliğinden döner, okunur; altında "✓/✗ senin cümlen". Yanlışsa "Bilemedim" öne çıkar; karar yine senin.
- Söylemeden bakmak için "Göster". Seçim hatırlanır (`eb-cards-voice`).
- Test: `tests/e2e-cards.cjs` (doğru, yanlış, göster).

## 34. Anlat bakalım (dinleme ve sahne sonrası)
- Dinleme metni ve sahne metni ekranında "🗣 Anlat bakalım": duyduğunu 30–60 sn kendi cümlelerinle anlatırsın (dokun-başlat / dokun-bitir). 8 kelimeden kısaysa "Biraz daha anlat".
- Yapay zekâ (analiz modeli) metnin 3–5 ana noktasını çıkarır: ✓ anlattın / ✗ atladın; takıldığın yer (Whisper kelime zamanlarından 1,5 sn üstü sessizlikler `[pause Ns]` olarak işaretlenir); en fazla 3 düzeltme; aynı şeyin doğal anlatımı (dokununca okunur).
- Düzeltmeler hata kartı olarak tekrara girer (`src/lib/errors.ts`, senaryo analiziyle ortak). Anlatım akıcılık ölçümüne de eklenir (kaynak `retell`); sonuçlar meta `retells`.
- "Tekrar anlat" ile yeniden denenir; seviye testinde gösterilmez.
- Test: `tests/e2e-retell.cjs`.

## 35. Günün 1 dakikası (ses günlüğü, `#/diary`)
- Ana ekranda tek satır: "🎙️ Günün 1 dakikası" (bugün yapıldıysa ✓). Her gün sırayla bir soru (30 soru: günün, yemek, plan, his…; "Başka soru" ile değişir).
- ~1 dk konuşursun (dokun-başlat / dokun-bitir; 8 kelimeden kısaysa "Biraz daha anlat"). Yapay zekâ: iyi yaptığın bir şey, en fazla 3 düzeltme (hata kartı olur), söylediğinin doğal hali (dokununca okunur). Kelime, hız (kelime/dk), süre; akıcılık kaydına da girer (kaynak `diary`).
- Ses kaydı cihazda (meta `diaryAudio:<gün>`): ilk kayıt hep, diğerleri 30 gün saklanır. Yedek dosyasına/buluta girmez (büyük); yedek yüklenince cihazdaki sesler silinmez. Yazılı kayıtlar (meta `diary`) yedeğe girer.
- Sonuç ekranında "▶ Kaydım" ve "▶ İlk kaydım"; "Önceki kayıtlar" listesi. Aynı gün "Yeniden kaydet" bugünkünü değiştirir.
- Haftalık rapor: "Sesin: ilk gün ve şimdi" — ilk kayıt ile o haftanın sonuna kadarki son kayıt yan yana (kelime, hız, dinle).
- Ses yalnızca Whisper ses tanımada kaydedilir (Safari tanımasında kayıt dosyası yok).
- Test: `tests/e2e-diary.cjs`.

## 36. Kalıpların gerçek Türkçe karşılığı
- 150 kalıbın her birine günlük Türkçede söylenen karşılığı yazıldı (`content/src/patterns.tr.txt` → `patterns.json` `tr`): ör. `Is it okay if I…?` = "…-sem olur mu?", `I was wondering if…` = "Acaba … -ebilir miyim? / … merak ediyordum". Derleme eksik ya da fazla satırı hata sayar.
- Kart arkası: büyük yazı Türkçe karşılık, altında İngilizcesi, küçük işlev ("kibar rica") ve "⚠️ Sık yapılan hata" (yanlış → doğru). 🇹🇷→🇬🇧 ve 🎤 Sesli modda önde artık bu Türkçe karşılık var.
- Destede eski kalıp kartları (arkasında işlev yazan) açılışta kendiliğinden güncellenir; kutu/takvim korunur.
- Günün kalıbı (ana ekran ve ders kartı) ve Kütüphane listesi de Türkçe karşılığı gösterir.

## 37. Telaffuz kampı (`#/camp`, ana ekran → Daha fazla → Telaffuz)
- Kayıtlı telaffuz sorunları (meta `pronIssues`: kelime → kaç kez, duyulan, doğrusu, IPA) ses gruplarına ayrılır: θ (think), w/v, kısa ɪ / uzun iː, kelime sonu ünsüzler (bag – back, asked), ð (this), æ, ɜː. Sınıflama IPA ipucu + yazım + duyulan biçimden (`soundOf`).
- Liste en çok zorlandığın sesten başlar (kaç kez, kendi kelimelerin kırmızı); kayıt yoksa Türk konuşucuların en sık zorlandığı sırayla (th, w/v, i/iː, son ünsüz…).
- Bir tur: ağız/dil ipucu + karşılaştırmalı dinleme (think – sink), sonra 6 kelime (önce kendi kelimelerin, en fazla 3) + 2 cümle. Her birinde dinle / 🐢 yavaş, söyle → mevcut telaffuz değerlendirmesi (Gemini, sesin kendisinden): puan, sorunlu kelime, "sen → doğrusu", ipucu. 3 deneme hakkı.
- Özet: temiz / sorunlu listesi, "Bir tur daha" (farklı kelimeler) ya da "Başka ses". Turlar meta `pronCamp`; temiz söylenen kendi kelimenin sorun sayacı 1 azalır (0'da silinir), böylece zayıf yön raporu da düzelir.
- Test: `tests/speech.test.ts` (ses sınıflama, tur kelimeleri, duraklama işaretleme), `tests/e2e-camp.cjs`.
