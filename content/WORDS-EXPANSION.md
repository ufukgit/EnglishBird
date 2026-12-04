# Kelime ve kalıp havuzu genişletme (300 → ~1.000 kelime, 67 → ~150 kalıp)

Kullanıcı kararı (04.12.2026): "Kelime ve kalıp havuzunu genişlet; işler biterse ve 10 dakika içinde komut gelmezse sıradaki adımları uygula"
(sıradaki adımlar: 48 C1 dinleme metnine kısa dikte satırı, sahne kataloğunu genişletme).

## Kelimeler

- Her alan için `src/words.N.txt` (~58 yeni öğe) ve aynı öğelerin alıştırmaları `src/drills.words.M.txt` (s/n/c/e satırı, biçim drills.words.1.txt ile aynı).
- Tek kelimelerin seviyesi CEFR-J'den gelir; öbeklere `| @CEFR` yazılır. Derleme uyarısı "CEFR bulunamadı" çıkarsa satıra `@CEFR` ekle.
- Mevcut öğeler tekrar edilmez (kimlik `w-<metin>` tüm dosyalarda benzersiz).
- Müfredat: ilk 30 gün (words.txt) değişmez; yeni öğeler 31. günden itibaren alan alan, kolaydan zora 10'arlı günler.

| Kelime dosyası | Alıştırma dosyası | Alan | Durum |
|---|---|---|---|
| words.2.txt | drills.words.5.txt | food | ✅ |
| words.3.txt | drills.words.6.txt | shopping | ✅ |
| words.4.txt | drills.words.7.txt | transport | ✅ |
| words.5.txt | drills.words.8.txt | travel | ✅ |
| words.6.txt | drills.words.9.txt | health | ✅ |
| words.7.txt | drills.words.10.txt | home | ✅ |
| words.8.txt | drills.words.11.txt | services | ✅ |
| words.9.txt | drills.words.12.txt | work | ✅ |
| words.10.txt | drills.words.13.txt | social | ✅ |
| words.11.txt | drills.words.14.txt | phone | ✅ |
| words.12.txt | drills.words.15.txt | conflict | ✅ |
| words.13.txt | drills.words.16.txt | opinion | ✅ |

## Kalıplar

- `src/patterns.2.txt` + `src/drills.patterns.2.txt` (biçim patterns.txt / drills.patterns.txt ile aynı), ~83 yeni kalıp, A2–C1.
- Günün kalıbı sırası: ilk 30 gün aynı kalır; sonra kalan kalıplar kolaydan zora.

| Dosya | Durum |
|---|---|
| patterns.2.txt (1. yarı) | ✅ |
| patterns.2.txt (2. yarı) | ✅ |

## Sonuç (04.12.2026)

- **Kelime/öbek: 996** (300 → 996; 12 alan × 83). CEFR: A1 34 · A2 221 · B1 431 · B2 283 · C1 27. Tek kelime 490, öbek 506.
  Her öğenin temel alıştırma seti var (996/996).
- **Müfredat: 102 gün** (30 → 102). İlk 30 gün aynen korundu; 31. günden sonra alan alan, kolaydan zora 10'arlı (son günler 8).
- **Kalıp: 150** (67 → 150). CEFR: A2 44 · B1 74 · B2 30 · C1 2. Her kalıbın alıştırması var (150/150).
- **Günün kalıbı sırası:** önce temel 67 (eski sıra, ilk 67 gün değişmedi), sonra yeni 83. Müfredat (102 gün) bittiğinde de
  bütün kalıplar sırayla döner (`PATTERN_ORDER`, src/lib/content.ts — content/build.mjs ile aynı sıralama).
