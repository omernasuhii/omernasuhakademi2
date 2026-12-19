# FocusON Akademi v1.0.0 — Canlıya Geçiş (Go-Live) Operasyon Kılavuzu

Bu kılavuz, **FocusON Akademi** (`omernasuhakademi.com` & `panel.omernasuhakademi.com`, Aksaray / Türkiye) platformunun Google Cloud / Firebase üretim ortamına (**Firestore DB: `omernasuhakademi2`**, **Cloud Functions Bölgesi: `europe-west1`**) sıfır veri kaybı ve Zero-Trust güvenlik prensipleriyle canlıya alınması için adım adım PowerShell prosedürünü içerir.

---

## 1. Ön Gereksinimler & Ortam Kontrolü

Canlıya geçiş öncesinde aşağıdaki ön koşulları PowerShell üzerinden teyit edin:

```powershell
# Node.js (>= 20 LTS) ve Firebase CLI sürümlerini doğrula
node -v
npm -v
firebase --version

# Firebase oturumu ve aktif üretim projesini seç
firebase login
firebase use <PROD_PROJECT_ID>
```

- **Faturalandırma Planı:** Projenin **Firebase Blaze** planında ve **Google Cloud Secret Manager API** (`secretmanager.googleapis.com`) servisinin etkin olduğunu doğrulayın.
- **Bölge Teyidi:** Tüm Cloud Functions 2nd Gen uçları `europe-west1` (Belçika) bölgesinde ve Firestore veritabanı ID'si `omernasuhakademi2` olarak yapılandırılmıştır.
- **`.env.production` Dosyası (YALNIZCA GENEL DEĞİŞKENLER — SIFIR GİZLİ ANAHTAR):**
  Kök dizindeki `.env.production` dosyasına **yalnızca tarayıcıya güvenli genel (`VITE_*`) yapılandırma değerlerini** yazın:

```dotenv
VITE_FIREBASE_API_KEY=<WEB_API_KEY>
VITE_FIREBASE_AUTH_DOMAIN=<PROD_PROJECT_ID>.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=<PROD_PROJECT_ID>
VITE_FIREBASE_STORAGE_BUCKET=<PROD_PROJECT_ID>.firebasestorage.app
VITE_FIREBASE_MESSAGING_SENDER_ID=<SENDER_ID>
VITE_FIREBASE_APP_ID=<WEB_APP_ID>
VITE_FIREBASE_DATABASE_ID=omernasuhakademi2
VITE_FIREBASE_FUNCTIONS_REGION=europe-west1
VITE_PUBLIC_SITE_URL=https://omernasuhakademi.com
```

> **KRİTİK GÜVENLİK KURALI:** `.env.production` içine veya `src/` altına ASLA `GEMINI_API_KEY`, `PAYTR_*`, `IYZICO_*`, `TWILIO_*` veya `META_WHATSAPP_*` yazmayın (`VITE_` öneki kesinlikle yasaktır). Bu değerler yalnızca 2. adımdaki sunucu `.env` / AI Studio Secrets katmanından yönetilir.

---

## 2. Sunucu `.env` / Secrets ve Firebase E-posta Kurulumu (11 Sunucu Gizli Anahtarı)

Tüm yapay zekâ, ödeme ve iletişim anahtarları `functions/.env.example` şablonunda belgelenmiştir. AI Studio Secrets / `.env` paneline (veya yerel geliştirmede `functions/.env` dosyasına) yalnızca sunucu tarafında okunan şu **11 anahtarı** tanımlayın:

```dotenv
# 1. Yapay Zekâ (ON Asistan & RAG — 1 anahtar)
GEMINI_API_KEY=<GEMINI_API_KEY>

# 2. PayTR Ödeme Ağ Geçidi (3 anahtar — PayTR veya iyzico'dan en az biri)
PAYTR_MERCHANT_ID=<PAYTR_MERCHANT_ID>
PAYTR_MERCHANT_KEY=<PAYTR_MERCHANT_KEY>
PAYTR_MERCHANT_SALT=<PAYTR_MERCHANT_SALT>

# 3. iyzico Ödeme Ağ Geçidi (2 anahtar)
IYZICO_API_KEY=<IYZICO_API_KEY>
IYZICO_SECRET_KEY=<IYZICO_SECRET_KEY>

# 4. Twilio WhatsApp Business API (3 anahtar — Twilio veya Meta'dan en az biri)
TWILIO_ACCOUNT_SID=<TWILIO_ACCOUNT_SID>
TWILIO_AUTH_TOKEN=<TWILIO_AUTH_TOKEN>
TWILIO_WHATSAPP_FROM=whatsapp:+14155238886

# 5. Meta WhatsApp Cloud API (2 anahtar)
META_WHATSAPP_TOKEN=<META_WHATSAPP_TOKEN>
META_WHATSAPP_PHONE_ID=<META_WHATSAPP_PHONE_ID>
```

- **Firebase Yerel E-posta Altyapısı (Harici E-posta Anahtarı Yok):**
  1. Doğrulama ve şifre sıfırlama e-postaları doğrudan **Firebase Auth** üzerinden gönderilir (`sendEmailVerification`, `sendPasswordResetEmail`).
  2. Bildirim ve otomasyon e-postaları için Firebase Console → **Extensions** → **"Trigger Email from Firestore" (`firestore-send-email`)** eklentisini kurup koleksiyon adını `mail` olarak yapılandırın (`firestore.rules` istemci yazım/okumalarını tamamen kapatır).

---

## 3. Sıralı Doğrulama ve Üretim Deploy Adımları

Deploy sırası **Önce Kurallar/İndeksler → Sonra Cloud Functions → En Son Hosting** şeklinde ilerlemelidir:

```powershell
# 1) Tüm TypeScript derlemesi (İstemci + Functions) + Üretim Build + Go-Live Denetimi
npm run typecheck:all
npm run build
npm run verify:go-live

# 2) Firestore Security Rules, Composite Indexes ve Storage Rules dağıtımı
firebase deploy --only firestore:rules,firestore:indexes,storage

# 3) Cloud Functions 2nd Gen (europe-west1) dağıtımı
firebase deploy --only functions

# 4) Firebase Hosting (Hardened CSP, HSTS, Immutable Asset Cache) dağıtımı
firebase deploy --only hosting
```

---

## 4. İlk Üretim Kurulumu (DEMO VERİSİ OLMADAN!)

> **KESİN YASAK:** `scripts/seed/run-phase*-seed.ts` (Faz 1–6 demo seed scriptleri) **ASLA** canlı üretim projesinde çalıştırılmamalıdır. Scriptler canlı proje ID'sinde yerleşik koruma kilidi ile (`process.exit(1)`) kendilerini durdurur.

1. **İlk Süper Admin Custom Claim Ataması:**
   Firebase Auth konsolunda oluşturulan kurucu yönetici hesabına (`isSuperAdmin: true`) Custom Claim atayın:
   ```powershell
   npx tsx scripts/admin/set-super-admin.ts --email=kurucu@omernasuhakademi.com --project=<PROD_PROJECT_ID>
   ```
   *(Atama sonrası kullanıcının çıkış yapıp yeniden giriş yapması gerekir ki yeni ID Token claim'leri yüklensin.)*

2. **Yalnızca Master Verilerin Yüklenmesi:**
   Üretim veritabanına yalnızca gerçek kurumsal başlangıç verilerini (`system_settings`, `rbac_roles`, `curriculum_levels`, `curriculum_subjects`, `curriculum_topics`, `i18n_translations`) yükleyin; demo öğrenci, sahte sipariş veya deneme cüzdanı eklemeyin.

3. **Canlı Hazırlık & Sağlık Uçlarının Doğrulanması:**
   - Uptime HTTP Sağlık Ucu:
     ```powershell
     Invoke-RestMethod -Uri "https://europe-west1-<PROD_PROJECT_ID>.cloudfunctions.net/systemHealthPing" -Method Get
     ```
     Beklenen yanıt: `{ "ok": true, "service": "focuson-api", "region": "europe-west1", "timestampIso": "..." }` (`HTTP 200`).
   - Süper Admin hesabıyla `/yonetici/sistem-ayarlari` sayfasını açın ve **"Canlıya Geçiş Hazırlık Denetimi Çalıştır"** (`getSystemGoLiveReadiness`) butonuna tıklayarak aktif sunucu `.env` / Secret servislerinin `Tanımlı`, Firebase yerel e-posta durumunun `Aktif` ve çekirdek veri sayılarının `> 0` olduğunu teyit edin.

---

## 5. Harici Webhook, Alan Adı ve OAuth Kayıtları

Canlıya geçiş tamamlandıktan hemen sonra aşağıdaki harici servis panellerinde üretim uçlarını tanımlayın:

1. **PayTR & iyzico Ödeme Bildirim (Callback / Webhook) URL'si:**
   ```text
   https://europe-west1-<PROD_PROJECT_ID>.cloudfunctions.net/handlePaymentGatewayWebhook
   ```
2. **Twilio / Meta WhatsApp Durum Callback URL'si:**
   ```text
   https://europe-west1-<PROD_PROJECT_ID>.cloudfunctions.net/handleWhatsAppStatusWebhook
   ```
3. **Firebase Authentication → Settings → Authorized Domains:**
   - `omernasuhakademi.com`
   - `www.omernasuhakademi.com`
   - `panel.omernasuhakademi.com`
4. **Google Cloud Console → APIs & Services → Credentials (OAuth 2.0 Client ID):**
   - **Authorized JavaScript Origins:** `https://omernasuhakademi.com`, `https://panel.omernasuhakademi.com`
   - **Authorized Redirect URIs:** Yalnızca üretim alan adlarınızın OAuth geri dönüş adreslerini bırakın, geçici geliştirme URL'lerini temizleyin.

---

## 6. Canlı Sonrası İlk 15 Dakikalık Kontrol & Acil Rollback Planı

### İlk 15 Dakika Smoke Kontrolü
- [ ] `https://omernasuhakademi.com/` gizli sekmede 0 konsol hatası ile açılıyor, `Organization`/`WebSite`/`SoftwareApplication` JSON-LD şemaları mevcut.
- [ ] `https://omernasuhakademi.com/robots.txt` ve `/sitemap.xml` `200 OK` ve `Cache-Control: no-cache` başlığıyla dönüyor.
- [ ] Tarayıcı DevTools → Network yanıt başlıklarında `Strict-Transport-Security`, `Content-Security-Policy`, `X-Frame-Options: SAMEORIGIN`, `Permissions-Policy` doğrulandı.
- [ ] Korumalı paneller (`/ogrenci/*`, `/koc/*`, `/yonetici/*`) `<meta name="robots" content="noindex, nofollow">` etiketi taşıyor.
- [ ] `/yonetici/denetim-hata-loglari` ekranında `error_logs` altında beklenmeyen kritik hata yok.

### Acil Geri Dönüş (Rollback) Komutları

```powershell
# 1. Firebase Hosting'i bir önceki kararlı sürüme tek komutla geri al
firebase hosting:rollback

# 2. Firestore Kurallarını önceki sürüme geri almak için:
# Git üzerinde son kararlı tag/commit'e dönüp yalnızca kuralları yeniden yayınlayın:
git checkout <LAST_GOOD_TAG> -- firestore.rules storage.rules
firebase deploy --only firestore:rules,storage

# 3. Cloud Functions sürüm geri alma (Google Cloud Run / Functions Revizyonları):
gcloud run services list --region=europe-west1
# Hatalı fonksiyonun önceki revizyonuna trafiği %100 yönlendir:
gcloud run services update-traffic <FUNCTION_SERVICE_NAME> --region=europe-west1 --to-revisions=<PREVIOUS_REVISION>=100
```

### Firestore Günlük Otomatik Yedekleme & PITR Aktivasyonu

```powershell
# Point-in-Time Recovery (PITR) etkinleştirme (7 günlük anlık kurtarma)
gcloud firestore databases update --database=omernasuhakademi2 --enable-pitr

# Günlük otomatik bulut yedekleme planı (14 gün saklama)
gcloud firestore backups schedules create `
  --database=omernasuhakademi2 `
  --recurrence=daily `
  --retention=14d
```
