# Cloud Jumper

AWS Kulübü canlı etkinliği için mobil yarışma oyunu. Oyuncular telefondan katılır, sahnedeki ekranda canlı liderlik tablosu ve moderasyon paneli çalışır.

- Oyuncu ekranı: `/`
- Host ekranı: `/?mode=host` (ya da giriş ekranının sağ altındaki kilit)
- Sahne ekranı: `/?mode=screen` (projeksiyon için katılım QR'ı, PIN ve canlı ilk 5; host şifresiyle açılır)

QR kodu `/?pin=XXXX` adresini taşır, telefonda PIN kendiliğinden dolar.

## Yapı

```
index.html
assets/css/style.css
assets/js/setup.js    ayarlar, temalar, oyun kuralları
assets/js/util.js     yardımcılar, isim filtresi, cihaz bilgisi
assets/js/data.js     veri katmanı (yerel test veya api.php)
assets/js/audio.js    ses efektleri ve müzik
assets/js/game.js     oyun motoru
assets/js/qr.js       QR kod üretici (bağımlılıksız)
assets/js/app.js      oyuncu, host ve sahne ekranları
api.php               PHP + MySQL backend, tabloları kendisi kurar
api.config.example.php
tools/build-cpanel.py cPanel paketi üretir
```

Bağımlılık yok; derleme adımı yok. Fontlar Google Fonts'tan gelir.

## Yerel test

`setup.js` içinde `USE_DATABASE: false` iken her şey tarayıcıda çalışır (localStorage + BroadcastChannel). Aynı tarayıcıda bir sekmede host, diğer sekmelerde oyuncu açılabilir. Farklı cihazlar birbirini görmez.

```
python -m http.server 8765
```

Yerel test host şifresi: `aws2026` (`setup.js`, yalnızca yerel mod).

Oyunu baştan sona izlemek için `http://localhost:8765/?noclip` aç: oyun kendi kendine oynar, engeller öldürmez. Bu mod yalnızca `USE_DATABASE: false` iken çalışır; canlı sitede etkisizdir.

## cPanel'e kurulum

1. **MySQL Databases**: bir veritabanı ve kullanıcı oluştur, kullanıcıya ALL PRIVILEGES ver. Tablolar ilk istekte otomatik kurulur.
2. Paketi üret:
   ```
   python tools/build-cpanel.py
   ```
   `dist/cloud-jumper-cpanel.zip` oluşur. Paket veritabanı modu açık gelir, tüm dosyalar 644 izinlidir.
3. Zip'i sunucudaki klasöre yükleyip çıkar.
4. İlk kurulumda `api.config.example.php` dosyasını `api.config.php` adıyla kopyala ve doldur:
   veritabanı bilgileri, `host_password` (host ekranı şifresi, boş bırakılamaz) ve `client_ip_field`
   (Cloudflare arkasındaysa `HTTP_CF_CONNECTING_IP`, değilse `REMOTE_ADDR`).
   Paket `api.config.php` içermediği için sonraki güncellemelerde bu dosya ezilmez.
5. Gereksinimler: PHP 7.4+, `pdo_mysql` ve `mbstring`. Android cihaz modeli için site HTTPS ile açılmalı;
   SSL aktifse `.htaccess` içindeki yönlendirme satırları açılabilir.

Güncellemeden sonra Cloudflare kullanılıyorsa **Caching → Purge Everything** gerekebilir.

## Tema

`setup.js` içindeki `THEME`:

- `city`: şehir çatıları, herkesin anlayacağı mesajlar (varsayılan)
- `aws`: sunucu blokları, DDoS fırtınası, "Low Latency" / "Optimal Scaling"

## Puanlama ve hile koruması

Puan saniye başı 12.375 artar. Binaya tam gereken blokla girmek +20, bir fazlasıyla +10, iki fazlasıyla +5 verir; son blok binaya yakın konursa `50 − mesafe × 1.37` ek bonus gelir. Tam ya da bir fazla blokla her geçiş komboyu bir kademe büyütür (1.00x → 2.00x), üç ve daha fazla fazlalık bir kademe düşürür. Bonuslar kombo çarpanıyla çarpılır. Süre dolunca fırtına diner ve tur kutlamayla biter.

Her cihazda ilk "Oyna"ya basıldığında önce kısa bir eğitim bölümü açılır (dokunma, iki kat, alçak çatı, boşluk, sarkan bulut, bonus). Eğitim hak harcamaz, atlanabilir ve lobideki **Eğitimi oyna** ile tekrar açılabilir. Sunucu her oyun için tek kullanımlık bir oturum anahtarı verir; süre 180 saniyeyi, gerçek geçen süreyi veya teorik maksimum skoru aşan sonuçları reddeder.

`setup.js` içindeki `RULES` ile `api.php` başındaki sabitler aynı kalmalıdır; biri değişirse diğeri de değişmeli.

## Ödül doğrulama

Her oyuncunun ekranında bir cihaz kodu (ör. `6FAB-6666`) görünür. Host ekranında ilk üçün altında da aynı kod yazar. Birinci telefonunu gösterir, kodlar eşleşirse ödül onundur. Host ekranındaki **Sonuçları indir** tüm sıralamayı CSV olarak verir.
