# Konuşma senaryosu genişletme (102 → 1.200+)

Zamanlanmış görev bu dosyayı izler. Kullanıcıya soru sorulmaz; her çalışma kaldığı yerden devam eder.

## Hedef

- `content/scenarios.speaking.json` içinde **en az 1.200** konuşma senaryosu.
- Her alanda (12 alan) **en az 95** senaryo.
- CEFR dağılımı (toplamda yaklaşık): A1 %10, A2 %20, B1 %30, B2 %25, C1 %15.
- Olay türlerinin hepsi kullanılır; `none` toplamın %10 kadarı (çoğu A1–A2).

## Parti planı (her dosya bir alan, ~95 senaryo)

| Dosya | Alan | Durum |
|---|---|---|
| `src/scenarios.speaking.2.txt` | food | ✅ |
| `src/scenarios.speaking.3.txt` | shopping | ✅ |
| `src/scenarios.speaking.4.txt` | transport | ✅ |
| `src/scenarios.speaking.5.txt` | travel | ✅ |
| `src/scenarios.speaking.6.txt` | health | ✅ |
| `src/scenarios.speaking.7.txt` | home | ✅ |
| `src/scenarios.speaking.8.txt` | services | ✅ |
| `src/scenarios.speaking.9.txt` | work | ✅ |
| `src/scenarios.speaking.10.txt` | social | ✅ |
| `src/scenarios.speaking.11.txt` | phone | ✅ |
| `src/scenarios.speaking.12.txt` | conflict | ✅ |
| `src/scenarios.speaking.13.txt` | opinion | ✅ |

Bir dosya bitince bu tabloda ✅ yapılır. İlerleme: `node content/build.mjs` çıktısındaki "konuşma senaryosu: N".

## Biçim (mevcut `src/scenarios.speaking.txt` ile aynı)

```
## <alan>
= temel durum (Türkçe) | senin rolün | AI'ın rolü | amacın (Türkçe, kullanıcıya gösterilir) | işlevler (virgülle)
- olay türü | CEFR | quick/deep | beklenmedik olay (Türkçe, somut) | slow/normal/fast | ruh hali | en-US/en-GB/en-AU/en-IN
```

- Olay türleri: misunderstanding, plan-breaks, difficult-person, your-mistake, cultural-trap, saying-no, topic-drift, vague-answer, interruption, grey-area, emotion, unexpected-request, none.
- Her temel durum için 3 varyasyon (farklı olay türü ve farklı seviye). Aynı temel durum (alan içinde) iki kez yazılmaz — derleyici hata verir.
- Mevcut dosyadaki temel durumları tekrar etme; yeni ve gerçek hayattan durumlar seç.

## Kalite kuralları

- Durumlar gerçek, günlük hayattan; Türkiye'den yurt dışına giden/orada yaşayan biri için anlamlı. Sıradan olanların yanında beklenmedik olanlar da.
- Beklenmedik olay **somut** olmalı (kim, ne yapıyor), tek cümle.
- A1: basit, olay ya yok ya tek ve basit; hız slow. A2: basit olay; slow/normal. B1: normal hız, orta olay. B2: zor karşı taraf, gri bölge, ima; normal/fast. C1: birden fazla olay, hızlı, karşı görüş.
- Seviye ile durum uyumlu olsun (A1'de maaş pazarlığı olmaz).
- `quick` kısa görev (5 dk), `deep` çok turlu.
- Aksanlar dengeli dağılsın; ruh halleri çeşitli (sabırsız, neşeli, yorgun, ısrarcı, şüpheci…).

## Her parti sonunda

1. `node content/build.mjs` → hata yok.
2. `npm run build` → hata yok.
3. Commit (`Senaryo genişletme: <alan> (+N, toplam M)`) ve `claude/funny-hamilton-zs0ukl` dalına push.
4. Bu dosyadaki tabloyu güncelle.

## Bitince

- Toplam ≥ 1.200 ise: `PLAN.md` Aşama 3 tablosuna not düş, zamanlanmış görevi ("EnglishBird senaryo genişletme") kapat, sohbete kısa bir özet yaz.

## Sonuç (04.12.2026)

- Toplam **1.209** konuşma senaryosu; her alanda 97–105 senaryo.
- CEFR: A1 119 (%10), A2 258 (%21), B1 376 (%31), B2 287 (%24), C1 169 (%14).
- `none` (olaysız) 219 (%18): ilk dosyadaki ve A1 ağırlıklı varyasyonlardan dolayı hedefin (%10) biraz üstünde.
- Zamanlanmış görev kapatıldı.
