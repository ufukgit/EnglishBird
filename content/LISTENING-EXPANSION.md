# Dinleme kataloğu genişletme (108 → 1.200+)

Zamanlanmış görev bu dosyayı izler. Kullanıcıya soru sorulmaz; her çalışma kaldığı yerden devam eder.

## Hedef

- `content/listening.json` içinde **en az 1.200** dinleme metni; her alanda (12 alan) **en az 100**.
- Her alan dosyası ~92 yeni metin. CEFR dağılımı (dosya başına yaklaşık): A1 12, A2 20, B1 25, B2 22, C1 13.
- Biçimler dengeli (dosya başına yaklaşık): dialogue 40, voicemail 10, announcement 8, discussion 8, overheard 6, instructions 6,
  phone-menu 4, story 5, meeting 5. Alana uymayan biçimi zorlama (ör. food'da meeting az olur).
- Aksanlar: en-US %30, en-GB %30, en-AU %20, en-IN %20. Metinlerin ~%20'sinde ikinci konuşmacı farklı aksanlı (`B(en-IN): …`).
- Ortam: none %50, kalanı cafe / street / station / office (duruma uygun olanı).

## Parti planı (her dosya bir alan, ~92 metin)

| Dosya | Alan | Durum |
|---|---|---|
| `src/listening.5.txt` | food | ✅ |
| `src/listening.6.txt` | shopping | ✅ |
| `src/listening.7.txt` | transport | ✅ |
| `src/listening.8.txt` | travel | ✅ |
| `src/listening.9.txt` | health | ✅ |
| `src/listening.10.txt` | home | ✅ |
| `src/listening.11.txt` | services | ✅ |
| `src/listening.12.txt` | work | ✅ |
| `src/listening.13.txt` | social | ✅ |
| `src/listening.14.txt` | phone | ✅ |
| `src/listening.15.txt` | conflict | ✅ |
| `src/listening.16.txt` | opinion | ✅ |

Bir dosya bitince tabloda ✅ yapılır. Uzun dosya iki yazımda oluşturulabilir (önce ilk yarı, sonra ekleme); derlenmeden commit'leme.
İlerleme: `node content/build.mjs` çıktısındaki "dinleme metni: N" ve "dinleme alan".

## Biçim (mevcut `src/listening.1.txt` ile aynı)

```
## <alan>
@ CEFR | biçim | başlık (Türkçe, alanda benzersiz) | ne yakalanacak (Türkçe, kısa) | aksan | hız | ortam
A: replik
B(en-IN): farklı aksanlı replik
? soru (Türkçe) | doğru | yanlış | yanlış
! dikte satırı numarası (1'den; 6–14 kelimelik bir satır)
```

- Biçimler: dialogue, announcement, voicemail, instructions, phone-menu, story, discussion, overheard, meeting.
- Hız: slow / normal / fast. Ortam: none / cafe / street / station / office. Aksan: en-US / en-GB / en-AU / en-IN.
- Doğru seçenek **her zaman ilk** sırada (uygulama karıştırır). Seçenekler Türkçe, kısa, aynı türden (üçü de saat, üçü de yer…).
- Derleyici aynı alanda aynı başlığı reddeder; mevcut başlıkları tekrar etme.

## Kalite kuralları

- Gerçek hayattan, Türkiye'den yurt dışına giden ya da orada yaşayan biri için anlamlı durumlar; sıradan olanların yanında şaşırtıcı olanlar.
- Uzunluk seviyeye göre: A1 3–5 kısa satır; A2 4–6; B1 5–7; B2 5–8 uzun satır; C1 6–9 uzun, ima ve dolaylı anlatım içeren satır.
- Sorular 2 (C1'de 2–3): biri ana fikir/sonuç, biri ayrıntı (sayı, saat, yer, isim, neden). B2–C1'de en az bir soru çıkarım/ima/tutum sorusu.
  Yanlış seçenekler metinde geçen ama soruya cevap olmayan şeylerden seçilsin (dikkatsiz dinleyeni yakalasın).
- Sayılar sık olsun (fiyat, saat, tarih, peron, kapı, oda no) ama metnin hepsi sayı yığını olmasın; 13/30 gibi karışan çiftler ara sıra.
- Doğal konuşma: kısaltmalar (I'll, we're, gonna değil), dolgu sözleri B1+ (well, actually, I mean), kendini düzeltme, söz kesme (B2+).
- Duyurular ve telefon menüleri gerçekçi kalıplarla ("Please note…", "Press two for…"). Sesli mesajlarda isim + neden + geri arama numarası/saat.
- Dikte satırı içerik açısından anlamlı, 6–14 kelime, rakam yerine yazıyla sayı içerebilir.
- Türkçe başlık ve görevler kısa ve doğal; soru metinleri Türkçe.

## Her parti sonunda

1. `node content/build.mjs` → hata yok.
2. `npm run build` → hata yok.
3. Commit (`Dinleme genişletme: <alan> (+N, toplam M)` + oturum atıf satırları) ve `claude/funny-hamilton-zs0ukl` dalına push.
4. Bu dosyadaki tabloyu güncelle.

## Bitince

- Dikte: derleyici 16 kelimeyi aşan işaretli satırı 6–14 kelimelik en yakın satıra kaydırır. Kalan (derleme çıktısındaki "dikteye uygun kısa satır yok") metinlere 6–14 kelimelik bir satır eklemeyi düşün.

- Toplam ≥ 1.200 ise: `PLAN.md` Aşama 3 satırında "katalog 1.200+" için dinleme kataloğunu ✅ yap, aşağıya "Sonuç" bölümü ekle (toplam, CEFR,
  biçim, aksan dağılımı), zamanlanmış görevi ("EnglishBird dinleme genişletme") kapat, sohbete kısa bir Türkçe özet yaz.
- Kullanıcı kararı (04.12.2026): katalog bitince doğrudan **Aşama 4**'e (dizi/film kesitleri, YouTube gömülü oynatıcı) geçilir.

## Sonuç (04.12.2026)

Katalog tamamlandı: **1.200 dinleme metni**, 12 alanın her birinde 100, toplam 2.503 soru.

- CEFR: A1 168 · A2 262 · B1 326 · B2 280 · C1 164.
- Biçim: dialogue 777 · discussion 118 · voicemail 113 · announcement 52 · story 34 · meeting 33 · overheard 30 · phone-menu 26 · instructions 17.
- Aksan (ana konuşmacı): en-GB 378 · en-US 338 · en-AU 276 · en-IN 208; 183 metinde ikinci konuşmacı farklı aksanlı.
- Ortam: sessiz 817 · ofis 189 · sokak 99 · kafe 66 · istasyon 29. Hız: yavaş 184 · normal 882 · hızlı 134.
- Dikte: 1.017 satır ≤ 14 kelime, 135 satır 15–16, 48 satır > 16 (yalnız uzun satırlardan oluşan metinler).
- Dikte düzeltmesi (04.12.2026): bu 48 metinde işaretli uzun satır cümle sınırından bölündü (aynı konuşmacı, metin aynı; 3 metinde
  bir cümle ikiye ayrıldı: TRN-046, HLT-079, WRK-085) ve dikte 6–14 kelimelik parçaya işaretlendi. Sonuç: 1.065 ≤ 14, 135 15–16, 0 > 16.
- Zamanlanmış görev kapatıldı. Sıradaki iş: Aşama 4 (dizi/film kesitleri).
