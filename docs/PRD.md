# Product Requirement Document (PRD) v3.0
# Dimentoring — Education Journey Mentoring Platform

| | |
|---|---|
| **Produk** | Dimentoring.id — Education Journey Mentoring Platform |
| **Versi Dokumen** | v3.0 — Konsolidasi tunggal (menggabungkan v1.0 + v2.0 + revisi berbasis desain Figma final) |
| **Disusun untuk** | Rio Zulfa Pambudi (Founder & CEO), COO, CTO |
| **Status** | Baseline development — siap dipakai acuan Claude Design (UI/UX) & Claude Code (frontend/backend/database/API/AI/testing/deployment) |

## Riwayat Revisi

- **v1.0**: PRD awal berdasarkan requirement dasar 3 role x 10 fitur.
- **v2.0**: Penambahan Sistem Referral, Gamifikasi, penajaman Assessment per jalur, Tryout Free/Premium + AI Pembuat Soal, strategi Landing Page berbasis analisis kompetitor, strategi UX Product Psychology.
- **v3.0**: Konsolidasi v1+v2 jadi **satu dokumen tunggal** (sebelumnya sebagian requirement Register/Login masih "menumpang" di file v1, sekarang digabung penuh ke satu tempat). Merevisi seluruh dokumen berdasarkan **desain Figma final** yang sudah dibuat: Landing Page, Login, alur Register/Onboarding 3-role (progressive profiling), dan halaman Assessment + Hasil Assessment SNBP. Business Rule Mentor diubah dari "invite-only" menjadi "self-register + approval Admin" sesuai keputusan bisnis terbaru.
- **v3.1 (dokumen ini, September 2026)**: Menambahkan header Bagian 19 (Roadmap & Fase) yang sebelumnya hilang meski sudah dirujuk di Bagian 20. Menambahkan spesifikasi fitur baru yang sudah diputuskan tapi belum tercatat: Mode Pembelajaran Online/Offline & auto-matching mentor berbasis jarak (7.5.4), Absensi Sesi konfirmasi dua arah (7.5.5), Kurasi Foto Mentor untuk Landing Page (7.5.6), Landing Campaign popup→banner (7.5.7), beserta entitas data model dan business rule terkait (Bagian 13, BR-32/34/35). Menegaskan proteksi tabel `PaymentSubtesPilihan` dari migration yang tidak direview.

---

# BAGIAN 0 — RINGKASAN EKSEKUTIF

Dimentoring bertransformasi dari layanan private mentoring berbasis WhatsApp menjadi platform digital dengan positioning **"Education Journey Mentoring"** — pendampingan siswa SMA/gap year menuju PTN yang berlanjut hingga masa kuliah (beasiswa, internship, event). Dokumen v3.0 ini adalah versi konsolidasi akhir yang menyatukan seluruh iterasi sebelumnya menjadi satu sumber kebenaran (single source of truth), disinkronkan penuh dengan desain Figma yang sudah dibuat tim.

---

# BAGIAN 1 — ANALISIS KRITIS & CATATAN REKONSILIASI DESAIN

Bagian ini merangkum temuan kritis dari v1→v2 (tetap relevan) ditambah temuan baru dari rekonsiliasi terhadap desain Figma final.

### 1.1 Temuan dari Revisi v1→v2 (ringkas)
- Referral & Gamifikasi dasar dipindah ke Fase 1 (bukan cuma "Penyempurnaan Referral" di Fase 2).
- Skor try out dijadikan input opsional tambahan untuk SNBT, bukan wajib.
- AI Pembuat Soal wajib human review sebelum publish, dipindah ke Fase 3.
- Leaderboard granular (kota/provinsi/nasional) butuh data terstruktur, ditahan sampai Fase 3.
- Leaderboard & testimoni wajib pakai alias/nama disamarkan untuk privasi anak.

### 1.2 Temuan Baru dari Rekonsiliasi Desain Figma (v3.0)

| Temuan | Detail | Resolusi |
|---|---|---|
| **BR-2 berubah arah** | Semula "Mentor tidak boleh self-register" (invite-only). Desain "Sign In 1" menampilkan pemilihan role terbuka (Siswa/Mentor) di form publik. | Diselesaikan Rio: Mentor **boleh self-register**, tapi akun baru aktif setelah **approval Admin**. BR-2 direvisi total (lihat Bagian 8). |
| **Urutan onboarding terbalik dari asumsi awal** | PRD lama mengasumsikan: buat akun dulu → baru onboarding. Desain nyata: **profiling dulu (role, kelas/PTN, minat/jurusan, No WA) → baru buat akun (email/password) di langkah terakhir.** | Pola "progressive profiling" ini justru lebih baik secara Product Psychology (Commitment Effect, Endowed Progress — lihat Bagian 10). PRD direvisi mengikuti urutan desain, bukan asumsi lama. |
| **Verifikasi akun bukan OTP manual** | Tidak ada field kode OTP di desain manapun. | Diputuskan: verifikasi via **klik link** (WA sebagai jalur utama, email fallback), bukan input kode — lebih sedikit gesekan, sesuai kanal utama Dimentoring. |
| **Field CV Mentor dihapus, field Subtes Diampu ditambah sebagai step baru** | Draft alur lama (flow 9.9) menyebut CV & Subtes, tapi desain 5-langkah awal tidak memuatnya. | Rio memutuskan: CV dihapus dari requirement. Subtes yang diampu ditambahkan sebagai **step onboarding baru khusus Mentor** (checklist multi-select), sehingga jalur Mentor punya 6 langkah sementara jalur Siswa tetap 5 langkah — progress bar harus dibuat dinamis, bukan fixed. |
| **Input Assessment SNBP lebih sederhana dari spesifikasi awal** | PRD v2 menyebut input SNBP termasuk ranking sekolah, akreditasi sekolah, kuota sekolah, dan nilai TKA. Desain nyata **tidak meminta itu langsung ke siswa** — hanya Nilai Raport (Semester 1-5), Prestasi (opsional), dan Pilihan Universitas+Jurusan (4 pilihan). | Ini justru desain yang lebih baik: data sekolah (ranking, akreditasi, kuota) **diambil otomatis dari entitas `Sekolah`** yang sudah dipilih siswa saat onboarding, bukan diminta manual berulang. Nilai TKA dihapus total dari input SNBP — secara faktual SNBP memang tidak menggunakan skor TKA (itu kekeliruan di draf v2 yang mencampur mekanisme SNBP dengan SNBT). **Dikoreksi di v3.0.** |
| **Output Assessment punya 2 metrik berbeda, bukan 1** | Desain menampilkan **Keketatan (%)** — murni dari rumus kuota/peminat, dan **Peluang (skor + label kualitatif)** — kalkulasi terpisah yang mempertimbangkan profil personal siswa (nilai rapor, prestasi) dibanding keketatan. | Dua metrik ini didokumentasikan sebagai field terpisah di data model & FR (lihat Bagian 7.4 dan 13). |
| **Rekomendasi Paket Tryout belum terlihat eksplisit** | Desain hasil assessment menampilkan Rekomendasi Jurusan dan Rekomendasi Kelas, tapi tidak ada section eksplisit "Rekomendasi Tryout". | Dicatat sebagai gap kecil — direkomendasikan ditambahkan (bisa masuk ke dalam section "Note" yang sudah ada, atau section baru), untuk dikonfirmasi ke Rio/desainer. |

---

# BAGIAN 2 — PRODUCT OVERVIEW

Dimentoring Web Platform adalah rumah digital dari seluruh perjalanan siswa: mengenal Dimentoring → mengukur peluang masuk PTN → belajar terstruktur → berlatih try out → mendapat pendampingan AI dan mentor manusia → tetap terhubung pasca-diterima PTN lewat info beasiswa/internship/event — dengan mesin pertumbuhan organik (referral & gamifikasi) yang melekat di seluruh perjalanan tersebut.

**Diferensiasi vs kompetitor**: Ruangguru & platform sejenis unggul di skala konten dan tools, tapi generik secara personal. Dimentoring bermain di **personalized long-term mentoring** — kombinasi tools (assessment, tryout, gamifikasi) DENGAN pendampingan manusia yang berlanjut sampai kuliah.

---

# BAGIAN 3 — TUJUAN PRODUK

1. Mengubah Dimentoring.id dari landing page menjadi platform operasional penuh untuk siklus siswa dari assessment hingga pasca-PTN.
2. Menjadikan Payment sebagai satu-satunya gerbang akses konten berbayar.
3. Membangun mesin pertumbuhan organik terstruktur (Referral + Gamifikasi).
4. Menyediakan Analytics untuk pengambilan keputusan berbasis data seiring target scale 30 → 500+ siswa.
5. Menjaga kualitas & kredibilitas konten akademik sebagai aset kepercayaan jangka panjang.
6. Membangun fondasi teknis yang bisa diperluas ke fase Ecosystem tanpa dibangun ulang dari nol.
7. **(Baru)** Meminimalkan friksi pendaftaran lewat progressive profiling — siswa/mentor "berinvestasi" menjawab pertanyaan ringan sebelum diminta komitmen membuat akun.

---

# BAGIAN 4 — ANALISIS KOMPETITOR & STRATEGI LANDING PAGE

### 4.1 Ringkasan Analisis Kompetitor

| Platform | Positioning Inti | Kekuatan | Kelemahan / Celah |
|---|---|---|---|
| **Ruangguru** | Digital learning ecosystem skala besar | Rasionalisasi SNBP real-time, Ruanguji tryout gratis+premium, 7 subtes resmi SNBT | Generik/masal, pendampingan personal minim, tidak ada kontinuitas pasca-PTN |
| **Zenius** | Belajar berbasis konsep/nalar | Positioning edukatif kuat | Riwayat operasional tidak stabil |
| **Quipper** | Video learning + distribusi B2B sekolah | Distribusi lewat sekolah kuat | Konten seragam, minim diferensiasi |
| **Habitutor** | Habit-based learning/coaching | Pendekatan pembentukan kebiasaan | Skala kecil |
| **Duolingo** | Konsistensi harian lewat gamifikasi | Streak, XP, maskot konsisten di semua titik interaksi | Model gamifikasi murni untuk skill drilling, bukan ujian tinggi-stakes |
| **Khan Academy** | Mastery-based learning gratis | Struktur misi belajar jelas, sangat dipercaya | Kurang emosional/personal, tanpa pendampingan manusia |
| **Coursera** | Kredensial & outcome-oriented | Social proof kuat, CTA jelas per produk | Model marketplace besar, tidak relevan untuk kedekatan personal |

### 4.2 Peluang Diferensiasi
Tidak ada kompetitor besar yang eksplisit menjanjikan **pendampingan berlanjut pasca-diterima PTN** sebagai value proposition inti — ini celah pasar nyata yang jadi pesan utama Dimentoring.

### 4.3 Struktur Landing Page Final (sesuai desain Figma)

| # | Section | Status Implementasi & Catatan |
|---|---|---|
| 1 | Hero | ✅ Ada. **Masih 2 CTA setara bobot** — direkomendasikan satu CTA dominan (belum diubah di desain terakhir yang dicek). |
| 2 | Value/Stats bar | ✅ 100+ Siswa, 30+ Mentor, 5+ Event, 7+ Program |
| 3 | Prediction (Keketatan) | ✅ Ada, dengan keterangan sumber data snpmb. **Cek disclaimer sudah ada di halaman Assessment itu sendiri** (dikonfirmasi via desain Assessment SNBP) — bagus. |
| 4 | Why (Kenapa Dimentoring) | ✅ 4 kartu termasuk "Berlanjut Sampai Kuliah" — diferensiasi utama sudah eksplisit |
| 5 | Program & Class | ✅ TKA/SNBT/Mandiri/Mahasiswa |
| 6 | Mentor | ✅ Carousel mentor |
| 7 | Testimonial | ⚠️ Masih placeholder Lorem Ipsum — **wajib diganti konten asli sebelum development lanjut** |
| 8 | Leaderboard/Referral teaser | ✅ Poin & leaderboard dengan nama disamarkan |
| 9 | FAQ | ✅ Ada |
| 10 | Statement/Closing | ⚠️ Section "Statement" saat ini lebih seperti tagline penutup, belum ada CTA konversi eksplisit sebelum footer |

---

# BAGIAN 5 — USER ROLES

| Role | Deskripsi | Sub-status / Status Akun |
|---|---|---|
| **Student** | Siswa SMA (10-12) atau gap year hingga alumni PTN | `calon_mahasiswa` vs `mahasiswa/alumni` — menentukan fitur yang tampil |
| **Mentor** | Tutor/mentor kelas. **Register mandiri (self-register) di sistem, langsung bisa login begitu akun dibuat** (Fase 1 — lihat catatan Verifikasi di Bagian 7.0.3). Selama `UserRole.status = Pending`, akun tampil dengan label **"On Review"** di seluruh antarmuka Mentor, dan **belum bisa mengajar/menerima siswa** — cuma bisa lihat dashboard terbatas & lengkapi profil. Begitu Admin approve, label hilang dan fitur mengajar penuh terbuka. | `Pending (On Review)` → `Active` / `Rejected` |
| **Admin** | Tim internal (CEO/COO/CTO/staf ops) — kelola konten, user, keuangan, analytics, dan marketing (leads, dll). Akun Admin **hanya** dibuat lewat undangan Admin lain, tidak lewat form publik. | — |

---

# BAGIAN 6 — FEATURE LIST (MATRIKS LENGKAP)

| Fitur | Student | Mentor | Admin | Fase |
|---|:---:|:---:|:---:|---|
| Register & Login (shared page, progressive profiling) | ✅ | ✅ | ✅ (invite only) | 1 |
| Dashboard (personal/kelas/bisnis) | ✅ | ✅ | ✅ | 1 |
| Assessment Prediksi PTN (SNBP/SNBT/Mandiri) | ✅ | View siswa binaan | Kelola data & bobot | 1 |
| Kelas Bimbingan (per kelas & subtes) | ✅ | ✅ | ✅ | 1 |
| Tryout TKA & SNBT (Free + Premium) | ✅ | Bahas hasil | Kelola bank soal | 1 |
| Payment | ✅ | Lihat honor | Kelola transaksi | 1 |
| Sistem Referral (dasar, kode dientri saat register) | ✅ | ✅ | Kelola & audit | 1 |
| Riwayat Tryout permanen + Export PDF | ✅ | View siswa binaan | — | 1 |
| Approval Mentor Baru | — | — | ✅ | 1 |
| Upgrade Role (Siswa → ajukan jadi Mentor) & Role Switcher | ✅ (pengajuan) | ✅ (hasil, jika disetujui) | Approval sama seperti Mentor baru | 1 |
| AI Mentor (versi terbatas) | ✅ | — | Kelola knowledge base | 1 (opsional) |
| Dashboard Admin (bisnis dasar) | — | — | ✅ | 1 |
| Info Beasiswa/Internship/Event | ✅ | Opsional posting | Kelola & publish | 2 |
| Analytics Dasar | — | Terbatas (siswa binaan) | ✅ | 2 |
| Gamifikasi Referral (poin/badge/leaderboard/redeem) | ✅ | ✅ | Kelola reward & anti-fraud | 2 |
| Gamifikasi Tryout (leaderboard sekolah/teman) | ✅ | — | Kelola | 2 |
| Tryout Jalur Mandiri per PTN | ✅ | ✅ | Kelola bank soal per PTN | 3 |
| Leaderboard granular (nasional/provinsi/kota) | ✅ | — | Kelola | 3 |
| AI Pembuat Soal | — | Review & approve | Kelola & approve | 3 |
| AI Mentor Personal (data-driven) | ✅ | — | Kelola | 3 |
| Predictive Analytics & AI Recommendation Engine | — | — | ✅ | 3 |
| Community & Student Ambassador | ✅ | ✅ | Kelola | 3 |

---

# BAGIAN 7 — DETAILED FEATURE REQUIREMENTS

## 7.0 Register, Login & Onboarding (Progressive Profiling)

**Tujuan:** Meminimalkan friksi pendaftaran dengan pola progressive profiling — user menjawab pertanyaan ringan (Commitment Effect) sebelum diminta komitmen besar (buat akun & password), sesuai desain Figma final.

**Arsitektur Shared Page:** Login dan Register memakai **satu komponen UI** untuk ketiga role. Perbedaan role/tujuan ditentukan backend, bukan pilihan bebas user (lihat detail keamanan di bawah).

### 7.0.1 Login
Form tunggal: Email/Username + Password, opsi "Lupa Password?", tombol "Login dengan Google" (OAuth), link "Belum Punya Akun? Buat Akun Sekarang". Setelah kredensial tervalidasi, backend membaca role dari database (bukan dari input user) dan redirect otomatis: `/dashboard/siswa`, `/dashboard/mentor`, atau `/dashboard/admin`.

### 7.0.2 Register — **DIREVISI TOTAL (Agustus 2026): Akun Dulu, Profiling Belakangan**

**Perubahan arsitektur besar dari draf sebelumnya.** Sebelumnya: profiling dulu (role, kelas, dst), akun (email/password) di langkah terakhir. **Sekarang dibalik**: akun dibuat di **Langkah 1** (auto-login begitu submit), profiling (role + data terkait) dikerjakan **setelah** login, di halaman terpisah `/lengkapi-profil`.

**Alasan perubahan**: mengurangi risiko kehilangan kontak calon user yang berhenti di tengah wizard lama — begitu email tersimpan di Langkah 1, itu sudah jadi kontak yang bisa di-follow-up meski profiling belum selesai. Trade-off yang disadari: kehilangan sebagian efek Commitment Effect dari progressive profiling versi lama — ini keputusan bisnis sadar, bukan kekeliruan.

**Langkah 1 — Buat Akun (satu-satunya langkah di halaman `/daftar`):**
- Email, Nama Lengkap, Password (single field, toggle show/hide)
- **Tombol "Daftar dengan Google"** (OAuth, lihat catatan setup di FR-1.14)
- **Kode Referral (Opsional)** — titik input kode referral (sama fungsinya dengan sebelumnya, cuma pindah ke Langkah 1)
- Submit → akun `users` langsung dibuat, `profiling_selesai = false`, **auto-login** (session langsung aktif, TIDAK perlu login manual lagi setelah register), redirect ke `/lengkapi-profil`

**`/lengkapi-profil` — Wizard Profiling (setelah login, terpisah dari halaman Register):**

Langkah 1: "Kamu mau daftar sebagai apa?" — pilih Siswa atau Mentor. *(Role Admin tidak muncul — akun Admin dibuat terpisah lewat undangan, Bagian 7.0.7.)*

*Jalur Siswa:*
- Kelas berapa (10/11/12/Gap Year)
- Mapel Tersulit (checklist multi-select) — tetap jadi input Assessment/rekomendasi kelas
- Nomor WhatsApp

*Jalur Mentor:*
- Kuliah di PTN mana
- Semester & Jurusan
- Subtes yang Diampu (checklist multi-select)
- Nomor WhatsApp

Submit langkah terakhir wizard ini → `UserRole` dibuat (status sesuai role: `active` untuk Siswa, `pending` untuk Mentor), data role-spesifik tersimpan (`user_mapel_tersulit`/`mentor_profiles`+`mentor_subtes_diampu`), `users.profiling_selesai = true`, redirect ke dashboard sesuai role.

**FR-1.14 (baru): Google Sign-In** — pakai Supabase Auth provider Google (OAuth). **Tidak memerlukan domain kustom** — `localhost` sah dipakai sebagai redirect URI development, dan domain sementara (URL Vercel) bisa dipakai untuk staging/production sebelum `dimentoring.id` aktif; domain asli tinggal ditambahkan sebagai origin tambahan nanti tanpa mengganggu setup yang sudah ada. **Catatan**: untuk publish OAuth consent screen dari mode "Testing" ke "In Production" (supaya semua orang bisa pakai, bukan cuma akun test), Google mensyaratkan link Kebijakan Privasi — ini jadi trigger nyata untuk segera siapkan halaman Kebijakan Privasi dasar (terkait juga BR-23).

**FR-1.15 (baru): Guard Profiling Belum Selesai** — Login (Bagian 7.0.1) dan middleware/layout `(protected)` **wajib cek** `users.profiling_selesai`. Kalau `false`: redirect paksa ke `/lengkapi-profil` (lanjutkan dari titik terakhir tersimpan, bukan mulai dari nol lagi), **tidak boleh** akses dashboard/fitur manapun sampai profiling selesai.

### 7.0.3 Verifikasi Akun — **DITUNDA KE FASE 2 (revisi September 2026)**
**Keputusan scope Fase 1: verifikasi akun (email/WA) TIDAK diaktifkan dulu.** Alasan: menghilangkan dependency ke domain custom + setup Resend/WA API yang sempat jadi blocker signifikan, demi mempercepat rilis Fase 1. Akun (Student maupun Mentor) **langsung berstatus `Verified` otomatis saat dibuat**, tanpa proses klik link.

- Field `status_verifikasi_akun` dan tabel `verification_tokens` **tetap ada di skema database** (tidak perlu di-drop) — infrastrukturnya dipertahankan supaya gampang diaktifkan lagi begitu domain email sudah siap, tanpa migrasi ulang.
- Konsekuensi: akun bisa langsung dipakai transaksi Payment begitu dibuat (BR-15 lama soal "akun Unverified tidak bisa Payment" **tidak berlaku dulu** selama Fase 1 — lihat BR-15 revisi di Bagian 8).
- **Fitur Lupa Password tetap butuh email/WA berfungsi** (karena sifatnya beda — itu keamanan akun, bukan syarat aktivasi) — kalau Lupa Password juga mau ditunda, perlu keputusan terpisah, belum termasuk di scope perubahan ini.

#### Pengaman pendaftaran (Desember 2026) — verifikasi email opsional di balik saklar

Pendaftaran dan login email memakai rute sendiri (`/api/auth/register`, `/api/auth/login`), **bukan Supabase Auth**. Karena itu *Confirm email* dan *Attack Protection (Captcha)* di dashboard Supabase **tidak berlaku** untuk pendaftaran email; jangan diaktifkan untuk tujuan ini. Setelan Supabase juga **berlaku global untuk Preview dan Production** (satu project), dan login Google bergantung padanya.

| Env | Tempat | Keterangan |
|---|---|---|
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Vercel (dibaca saat build) | Kunci situs Cloudflare Turnstile. Kosong = tanpa widget. |
| `TURNSTILE_SECRET_KEY` | Vercel, hanya server | Kunci rahasia. Pemeriksaan di rute daftar aktif **hanya bila kedua kunci terisi**. |
| `VERIFIKASI_EMAIL_AKTIF` | Vercel | Menyala hanya kalau persis `true` **dan** `RESEND_API_KEY` terisi. |
| `RESEND_API_KEY`, `APP_BASE_URL` | sudah ada | Pengirim `noreply@dimentoring.id`; `APP_BASE_URL` jadi dasar tautan (kosong = origin permintaan). |

**Urutan aktivasi** (per lingkungan, Preview dulu): (1) pastikan domain pengirim terverifikasi di Resend dan `db/add_latihan_siswa.sql` sudah dijalankan (penghitung kirim ulang); (2) isi `VERIFIKASI_EMAIL_AKTIF=true`, deploy, uji daftar, klik tautan, login, kirim ulang, dan Latihan dengan akun email lama; (3) buat widget Turnstile di Cloudflare (domain situs dan domain Preview), isi kedua kunci, **deploy ulang**, uji daftar. Mematikan: kosongkan env lalu deploy ulang.

Perilaku saat verifikasi menyala:
- Pendaftar email tidak mendapat sesi; muncul "Cek emailmu". Tautan sekali pakai, berlaku 24 jam, disimpan sebagai hash di `verification_tokens`.
- Login akun baru yang belum mengklik tautan ditolak dengan "Emailmu belum diverifikasi" dan tombol kirim ulang (jeda 60 detik, dibatasi per hari).
- **Akun email lama tidak dikunci**: tetap bisa login; baru diminta verifikasi saat memakai Latihan.
- Akun Google dianggap terverifikasi. Masuk Google atau reset password lewat email juga membuktikan email; bila akun yang belum diverifikasi dimasuki lewat Google, password pendaftar dihapus.

### 7.0.4 Functional Requirements
- FR-1.1: Login & Register memakai komponen UI yang identik lintas role (shared page architecture).
- FR-1.2: Role ditentukan backend berdasarkan jalur akses (publik = Student; token undangan = Admin) atau pilihan eksplisit di Langkah 1 (Student/Mentor) — **tidak pernah dari parameter yang bisa dimanipulasi client**.
- FR-1.3: Data profiling (kelas, mapel tersulit / PTN, semester, jurusan, subtes diampu) disimpan progresif per langkah — jika user keluar di tengah alur, progres tersimpan (draft) dan bisa dilanjutkan.
- FR-1.4 (DIREVISI): Akun Mentor otomatis berstatus `UserRole.status = Pending` setelah Langkah Terakhir disubmit, **DAN langsung bisa login** ke Dashboard Mentor (tidak diblokir seperti versi sebelumnya). Selama `Pending`: seluruh antarmuka Mentor menampilkan **badge/label "On Review"** yang jelas terlihat (lihat Bagian 12.2), dan fitur mengajar (lihat/kelola Kelas Saya, Siswa Binaan, dapat assignment kelas baru) **dikunci/disabled** sampai Admin approve. Begitu status berubah jadi `Active`, label hilang otomatis dan fitur terbuka tanpa perlu logout/login ulang.
- FR-1.5: Kode Referral (jika diisi) divalidasi sebagai kode aktif milik user lain — jika tidak valid, tampilkan pesan error tapi tidak memblokir pendaftaran (field opsional, kesalahan kode tidak fatal).
- FR-1.6: Onboarding singkat untuk Admin (undangan) tetap terpisah dari alur publik — pakai token undangan unik dari Admin lain.
- FR-1.7: Role-Based Access Control (RBAC) — setiap role melihat menu & fitur sesuai hak akses.

### 7.0.6 Upgrade Role: Siswa → Mentor (Satu Akun, Bukan Daftar Ulang)

**Tujuan:** Mengakomodasi siswa Dimentoring yang sudah diterima PTN (`sub_status = mahasiswa`) dan ingin menjadi Mentor, tanpa memaksa mereka membuat akun baru — menjaga kontinuitas riwayat referral, poin gamifikasi, dan status verifikasi yang sudah ada.



**Functional Requirements:**
- FR-1.8: Akun **tidak dibatasi satu role tunggal** — satu `user_id` dapat memegang lebih dari satu role aktif sekaligus (Student + Mentor), masing-masing dengan status approval independen.
- FR-1.9: Entry point upgrade role **berbeda dari Langkah 1 form register publik** — muncul sebagai menu/prompt di dalam Dashboard Siswa (idealnya otomatis muncul begitu `sub_status` berubah jadi `mahasiswa`, sesuai BR-24), bukan lewat alur pendaftaran dari nol.
- FR-1.10: Form pengajuan Mentor dari akun existing **tidak menanyakan ulang** data yang sudah ada (nama, email, no. WA, status verifikasi) — hanya meminta data spesifik Mentor yang belum tersedia: PTN kuliah, semester, jurusan, Subtes yang Diampu (checklist).
- FR-1.11: Pengajuan tetap melalui **proses approval Admin yang sama** seperti Mentor baru (BR-2) — status `Pending` sampai disetujui. Tidak ada jalur otomatis-aktif hanya karena berasal dari akun siswa lama.
- FR-1.12: Setelah role Mentor disetujui, **Role Switcher** muncul di menu akun (header/settings) — memungkinkan user berpindah antara tampilan Dashboard Siswa dan Dashboard Mentor dalam satu sesi login, tanpa logout/login ulang.
- FR-1.13: Sebelum role Mentor disetujui, akun tetap berfungsi 100% sebagai Siswa seperti biasa — pengajuan yang masih `Pending` tidak mengubah pengalaman Siswa yang sudah berjalan.

**Business Flow:**
```
Siswa (sub_status = mahasiswa) buka Dashboard
   │
   ▼
Muncul prompt "Mau jadi Mentor Dimentoring?"
   │
   ▼
Klik "Ajukan jadi Mentor" → form singkat (PTN, semester, jurusan, subtes diampu)
   │  (nama/email/WA otomatis terisi dari akun existing, tidak ditanya ulang)
   ▼
Submit → MentorProfile baru dibuat untuk user_id yang sama, status "Pending"
   │
   ▼
Admin review & approve (flow sama dengan 9.2/9.9)
   │
   ▼
Role "Mentor" aktif untuk akun ini → Role Switcher muncul di menu akun
   │
   ▼
User bisa toggle: "Mode Siswa" ⇄ "Mode Mentor" (satu login, dua tampilan Dashboard)
```

### 7.0.5 Business Rules Terkait
Lihat BR-1, BR-2, BR-3, BR-15 di Bagian 8.

---

## 7.1 Sistem Referral

**Tujuan:** mengubah kekuatan akuisisi organik/referral (23,1% dari total customer) menjadi mesin pertumbuhan terstruktur dan terukur.

**User Story:**
- Sebagai siswa, saya ingin membagikan kode/link referral ke teman agar keduanya mendapat reward ketika teman saya mendaftar dan membayar program.
- Sebagai mentor, saya ingin mereferensikan siswa dan mendapat insentif tambahan di luar honor mengajar.

**Functional Requirements:**
- FR-R1: Setiap Student & Mentor otomatis memiliki kode referral unik dan link referral begitu akun **terverifikasi** (bukan sekadar submit form).
- FR-R2: **Titik input kode referral ada di Langkah Terakhir alur Register** (field "Kode Referral (Opsional)") — bukan proses terpisah pasca-registrasi.
- FR-R3: Dashboard Referral menampilkan: jumlah klik link, jumlah pendaftaran via referral, jumlah yang sudah konversi (bayar), estimasi reward tertunda, reward yang sudah cair.
- FR-R4: Riwayat Referral: `Terdaftar` → `Dalam Proses` → `Valid/Terkonversi` → `Tidak Valid` (fraud/self-referral).
- FR-R5: Reward hanya cair setelah referee menyelesaikan pembayaran pertama.
- FR-R6: Reward ditentukan Admin (diskon, saldo, atau poin gamifikasi). Besaran referral digambarkan berdasarkan poin dan ditampilkan di gamifikasi referral (tingkatan besaran poin per siswa). Poin referral siswa bertingkat menurut jumlah sesi pada pembelian kelas pertama yang diajak: pengajak = 500 × min(sesi, 10) / 10, yang diajak = 200 × min(sesi, 10) / 10.
- FR-R7: Riwayat Reward terpisah dari riwayat referral.

**Business Flow:**
```
User terverifikasi → sistem generate kode+link referral otomatis
   │
   ▼
Share link ke calon siswa lain
   │
   ▼
Calon siswa klik link → kode referral pre-fill di Langkah Terakhir form register
   │  (atau diketik manual jika link tidak dipakai)
   ▼
Calon siswa submit Langkah Terakhir → status Referral: "Terdaftar"
   │
   ▼
Calon siswa verifikasi akun + melakukan pembayaran pertama
   │
   ▼
[Webhook Payment sukses] → validasi anti-fraud → status "Terkonversi" → reward cair
```

---

## 7.2 Gamifikasi Referral

**Functional Requirements:**
- FR-G1: Poin Referral — setiap referral valid memberi poin.
- FR-G2: Level — akumulasi poin membuka level (Rookie Referrer → Rising Star → Dimentoring Ambassador).
- FR-G3: Badge & Achievement — milestone spesifik (referral pertama, 5 referral valid, dst.).
- FR-G4: Leaderboard Referral — filter Mingguan / Bulanan / Tahunan.
- FR-G5: Reward & Penukaran Poin — katalog dikelola Admin.

**Business Rule:** Leaderboard default nama panggilan/alias (opt-in nama asli); anggaran reward per periode wajib punya cap.

---

## 7.3 Gamifikasi Tryout

**Functional Requirements:**
- FR-G6: Leaderboard hasil Tryout — Ranking Teman (default) → Sekolah → Kota → Provinsi → Nasional (granularitas luas dibuka bertahap di Fase 3).
- FR-G7: Filter tambahan: kategori ujian, periode.
- FR-G8: Badge: Top Performer, Learning Streak, Consistency Badge.
- FR-G9: Ranking Sekolah/Kota/Provinsi butuh data terstruktur (entitas `Sekolah`, `Kota`).

**Business Rule:** Siswa dapat opt-out dari leaderboard publik kapan saja.

---

## 7.4 Assessment Prediksi Masuk PTN (Direvisi Sesuai Desain Final)

**Tujuan:** entry point akuisisi utama sekaligus tools diagnostik pembeda Dimentoring dari bimbel konten biasa.

### 7.4.1 Struktur Halaman (berlaku untuk SNBP, SNBT, Jalur Mandiri)
Tab selector di bagian atas: **SNBP | SNBT | Jalur Mandiri**. Setiap tab menampilkan disclaimer permanen di atas form/hasil:

> "Disclaimer: Hasil ini adalah estimasi berbasis data keketatan historis (tahun data: [TAHUN]), bukan jaminan kelulusan. Kebijakan kampus & jumlah peminat tahun berjalan bisa berubah."

Ini memenuhi BR-3 dan sudah diimplementasikan di desain — pertahankan pola ini konsisten di ketiga tab.

### 7.4.1b Akses Anonim (Trial Tanpa Login) — **BARU**

**Tujuan:** Assessment jadi hook akuisisi yang bisa langsung dirasakan calon siswa (UX lengkap sampai hasil) sebelum diminta komitmen daftar akun — konsisten dengan prinsip Commitment Effect & Endowed Progress di Bagian 10.

**Mekanisme:**
- Halaman `/assessment` **bisa diakses tanpa login**, termasuk mengisi form dan submit.
- Setiap browser yang belum login diberi **cookie trial ID** (httpOnly, random, tidak berisi data pribadi) saat pertama kali membuka halaman ini.
- **2 kali pertama** submit assessment (dihitung per trial ID, lintas jalur SNBP/SNBT/Mandiri digabung dalam satu hitungan) → user **langsung lihat hasil lengkap** (seluruh 6 accordion di Bagian 7.4.3), tanpa perlu akun.
- **Submit ke-3 dan seterusnya** (masih dengan trial ID yang sama) → form tetap bisa diisi dan disubmit (tidak diblokir mengisi), TAPI setelah submit, user **diarahkan ke halaman Login/Register** dengan pesan yang jelas (mis. "Hasil assessment kamu sudah siap — masuk dulu buat lihat hasilnya") alih-alih langsung ke halaman hasil.
- **Begitu user login/register setelah submit ke-3+**, assessment yang baru saja diisi otomatis **ditautkan ke akun barunya** (`assessments.user_id` diisi dari NULL menjadi user_id yang login), lalu redirect ke halaman hasil — jadi usaha yang sudah dia lakukan (isi form) tidak hilang percuma, ini justru memperkuat dorongan buat menyelesaikan pendaftaran (loss aversion).
- **Data yang disimpan untuk trial anonim tetap minimal** — cuma data akademik (nilai rapor, prestasi, pilihan PTN), tidak ada nama/email/WA yang diminta di alur ini sama sekali, konsisten dengan prinsip privasi data anak (BR-23) karena belum ada verifikasi identitas siapa pun di titik ini. Untuk Assessment SNBT, yang disimpan (juga bila kamu belum punya akun) hanyalah pilihan program studi beserta urutannya. *(PERLU PERSETUJUAN RIO)* *(Catatan Oktober 2026: hasil Assessment tetap tidak meminta data apa pun. Kartu Lead Capture di halaman hasil (7.4.6) bersifat opsional — nomor WA hanya tersimpan kalau pengunjung sendiri mengisinya dan mencentang persetujuan, BR-38.)*

**Batasan yang perlu disadari (bukan bug, tapi trade-off sadar):**
- Hitungan 2x ini berbasis cookie — kalau user hapus cookie/pakai mode incognito/ganti browser, hitungannya reset. Ini **diterima sebagai batasan MVP**, bukan dianggap celah yang harus segera ditambal — kalau nanti terbukti disalahgunakan secara signifikan (mis. dipakai bot generate leads palsu), baru pertimbangkan lapisan tambahan seperti rate-limit berbasis IP.

### 7.4.2 Input — SNBP (referensi implementasi, jalur lain mengikuti pola serupa) — **DIREVISI, aturan resmi Kemendikbudristek SNBP 2026**

| Section (accordion) | Field |
|---|---|
| **Nilai Raport** | Nilai Semester 1, 2, 3, 4, 5 (5 semester — semester 6 tidak diminta karena belum final saat pendaftaran SNBP berlangsung) |
| **Prestasi (Opsional)** | Jenis Prestasi (dropdown), Juara Berapa (dropdown), Tingkat Kejuaraan (dropdown) |
| **Pilihan Universitas dan Jurusan** | **Maksimal 2 pilihan** (bukan 4 — koreksi dari desain sebelumnya, lihat aturan di bawah), masing-masing: Universitas (dropdown), Jurusan+Jenjang (dropdown) |

**Perubahan penting dari spesifikasi v2:**
- **Ranking sekolah, akreditasi sekolah, dan kuota sekolah TIDAK diminta langsung ke siswa.** Data ini diambil otomatis dari entitas `Sekolah` yang sudah dipilih siswa saat onboarding (Bagian 7.0.2, Langkah "Kelas") — asumsikan field sekolah nantinya diperluas untuk menangkap `sekolah_id`, bukan hanya nama bebas.
- **Nilai TKA dihapus total dari input SNBP.** Secara faktual, SNBP tidak menggunakan skor TKA sebagai faktor penilaian — ini murni jalur nilai rapor & prestasi. Nilai TKA relevan untuk SNBT, bukan SNBP (koreksi dari kekeliruan di draf v2).

**Aturan Pilihan Prodi (baru, sesuai ketentuan resmi Kemendikbudristek SNBP 2026 — WAJIB divalidasi sistem, bukan cuma disclaimer teks):**
- Siswa memilih **1 atau 2 program studi** (bukan 4). UI wajib menyesuaikan — mulai dari 1 pilihan wajib, opsi "+ Tambah Pilihan Kedua (Opsional)" untuk pilihan kedua, bukan 4 slot tetap seperti desain sebelumnya.
- **Kalau cuma pilih 1 prodi**: bebas pilih PTN di provinsi mana pun se-Indonesia, tidak ada validasi tambahan.
- **Kalau pilih 2 prodi**: **minimal salah satu dari 2 pilihan itu wajib berada di PTN yang provinsinya sama dengan provinsi sekolah asal siswa** (diambil dari `Sekolah.kota_id` → `Kota.provinsi_id`, bukan input manual). Sistem **wajib validasi ini di backend** sebelum submit diterima — kalau kedua pilihan di luar provinsi sekolah asal, tolak submit dengan pesan jelas.
- **Urutan pilihan berpengaruh ke proses seleksi** (Pilihan 1 diprioritaskan dulu, baru Pilihan 2 kalau tidak lolos) — ini sudah konsisten dengan bagaimana Rekomendasi Jurusan/Kelas/Tryout kita rancang berdasarkan urutan, tidak perlu perubahan logika di situ.

### 7.4.3 Output — Hasil Assessment SNBP — **DIREVISI (desain terbaru)**

**Struktur berubah dari versi sebelumnya.** Sekarang: **1 card utama (selalu terbuka, BUKAN accordion)** berisi Nilai Akhir + Hasil Prediksi digabung, diikuti **3 accordion collapsible** di bawahnya.

**Card Utama (selalu terbuka, di atas accordion apa pun):**
- Judul kecil: "Berdasarkan perhitungan, berikut hasil untuk nilai kamu"
- **Nilai Akhir**: label "Nilai Akhir" + angka + label kualitatif (mis. "88,65 (Sedang)") — skala label FR-3.8. **Breakdown Nilai Rata-Rata Rapor dan Nilai Prestasi TIDAK ditampilkan terpisah lagi di UI** (beda dari draf sebelumnya) — cukup angka final. Kedua angka itu **tetap dihitung & disimpan di database** (`assessments.rata_rata_rapor`, `assessments.nilai_prestasi`) untuk keperluan Analytics/audit nanti, cuma tidak ditampilkan ke siswa di halaman ini.
- **Pilihan siswa (1-2, tampilan berdampingan 2 kolom kalau ada 2)**: tiap pilihan menampilkan Jenjang+Jurusan, Universitas, Keketatan (persen+label+warna), Peluang (skor+label+warna) — ini konten yang sebelumnya disebut "Hasil Prediksi", sekarang jadi bagian dari card yang sama, bukan accordion terpisah.
- Maskot muncul sebagai elemen dekoratif di sisi card ini (bukan di disclaimer saja).

**Accordion di bawahnya (3 buah, urutan tetap):**

**1. "Rekomendasi Jurusan"** — alternatif jurusan/universitas dengan keketatan lebih realistis dibanding pilihan awal siswa, format sama (Jenjang + Jurusan, Keketatan, Peluang).

*Aturan saran (revisi v2, Oktober 2026, logika di `lib/shared/saranJurusan.ts`):* saran dihitung per pilihan, relatif terhadap tingkat keketatan pilihan itu sendiri. (a) Pilihan 1 & 2 satu universitas: universitas yang sama, jurusan di luar kedua input, diutamakan serumpun (boleh rumpun lain bila serumpun tidak ada dalam batas). (b) Jurusan sama, universitas beda: jurusan yang sama di universitas lain. (c) Beda keduanya, atau cuma 1 pilihan: serumpun dengan pilihan itu; diutamakan jurusan yang sama di kampus lain, lalu kampus yang sama. (d) Dua pilihan identik diperlakukan seperti (a). Tidak pernah menyarankan prodi yang sudah diinput. Saran hanya 1 sampai 2 tingkat lebih longgar (skala FR-3.2b); bila tidak ada kandidat dalam batas itu, tampilkan kalimat jujur, jangan loncat ke yang jauh lebih longgar. Pilihan yang sudah "Longgar" (pita teratas, FR-3.2b) tidak dicarikan saran. Jenjang yang sama diutamakan.

**2. "Rekomendasi Kelas"** — rekomendasi program bimbingan yang relevan (cross-sell natural ke Bagian 7.5).

**3. "Rekomendasi Paket Tryout"** — Menampilkan paket tryout yang relevan dengan hasil assessment siswa:
- Nama paket tryout (mis. "Paket Tryout SNBP Ilmu Kelautan — Undip")
- Kategori (Free/Premium)
- Alasan rekomendasi singkat (mis. "Direkomendasikan karena Keketatan pilihan ini Sedang — latihan tryout membantu memperbesar Peluang")
- CTA "Lihat Paket" / "Mulai Tryout Gratis"

Sumber rekomendasi: hasil pemetaan otomatis antara `jurusan_tujuan` + `ptn_tujuan` (dari Hasil Prediksi & Rekomendasi Jurusan) terhadap katalog `TryOut` yang tersedia di Bagian 7.6 — bukan rekomendasi acak, harus relevan dengan subtes/jalur yang sesuai pilihan siswa.

**4. "Note" — digenerate AI (Gemini), Fase 1**

Catatan interpretatif/motivasional 2-4 kalimat, digenerate sekali oleh Gemini API saat assessment dihitung (bukan digenerate ulang tiap halaman dibuka), disimpan ke database supaya konsisten dan tidak boros API call.

**Prinsip konten (mengikuti pola BR-21 yang sudah ditetapkan untuk AI Mentor):**
- **Tidak boleh memberi kepastian palsu** ("pasti keterima", "dijamin lolos", dsb.) — tetap dalam kerangka estimasi, sejalan disclaimer utama halaman.
- Nada: hangat, mendorong, tapi jujur — sesuai brand voice Dimentoring (approachable tapi kredibel, bukan generik/kaku).
- Referensikan angka spesifik siswa (Nilai Akhir, Keketatan/Peluang pilihannya) supaya terasa personal, bukan template kosong.
- Gaya bahasa (revisi v2): bahasa sehari-hari, kalimat pendek, tanpa tanda pisah/strip sebagai jeda kalimat, tanpa bullet, tanpa pembuka klise. Server menjalankan penyaring pasca-proses (`lib/shared/catatanAssessment.ts`) pada hasil AI dan teks cadangan; strip pada kata ulang, nama, dan rentang angka tetap aman.

**Privasi (WAJIB, ini yang membedakan dari AI Mentor biasa):** prompt yang dikirim ke Gemini **hanya berisi data numerik/kategorikal anonim** (nilai_akhir, nilai_akhir_label, keketatan_score+label, peluang_score+label, nama jurusan+jenjang) — **TIDAK PERNAH** menyertakan nama, email, no. WA, atau identitas siswa apa pun. Ini berlaku untuk assessment anonim maupun yang sudah login, tanpa kecuali.

**Fallback:** kalau panggilan API Gemini gagal/timeout, tampilkan teks default (lihat draf paragraf di catatan internal tim) — **jangan sampai kegagalan API bikin seluruh halaman hasil gagal tampil**, karena section ini pelengkap, bukan inti fitur.

**Transparansi:** tampilkan label kecil "Catatan dibuat otomatis" di bawah teks — konsisten dengan prinsip kejujuran ke pengguna soal apa yang manusia vs AI yang buat.

### 7.4.4 Functional Requirements
- FR-3.1: Input berbeda per jalur (SNBP: **maksimal 2 pilihan**, lihat 7.4.2; SNBT: hanya 1–4 pilihan prodi berurutan, lihat FR-SNBT-A1; Jalur Mandiri: pilihan universitas + jurusan per kampus tujuan).
- FR-3.2: Output **dua metrik terpisah**: `keketatan_score` (formula publik, sama untuk semua siswa pada kombinasi PTN+jurusan+jenjang yang sama) dan `peluang_score` (personal, mempertimbangkan Nilai Akhir siswa).
- FR-3.2b (REVISI Desember 2026): **Label kualitatif Keketatan** dari persen kuota dibanding peminat: < 5 "Sangat ketat", 5 sampai < 10 "Ketat", 10 sampai < 20 "Sedang", >= 20 "Longgar"; data tidak ada = "Belum tersedia". Satu sumber: `pitaKeketatan` di `lib/assessment/posisiBersaing.ts`, dipakai SNBP, SNBT, Rekomendasi Jurusan, dashboard siswa, Kelola Assessment, dan widget landing page. Label dihitung saat tampil, bukan dari kolom tersimpan. Saran jurusan "1 sampai 2 tingkat lebih longgar" memakai empat pita ini.
- FR-3.3: Data sekolah (akreditasi, kuota, ranking — khusus SNBP) diambil dari entitas `Sekolah`, bukan input manual siswa.
- FR-3.4: Hasil tersimpan di histori siswa, muncul di Dashboard.
- FR-3.5: Rekomendasi jurusan, kelas, dan **paket tryout** muncul otomatis setelah hasil keluar (lihat section "Rekomendasi Paket Tryout" di 7.4.3).
- FR-3.6: Disclaimer wajib tampil permanen di setiap tab jalur, termasuk tahun data yang dipakai.
- FR-3.7: **Mapping Nilai Prestasi** — konversi Jenis Prestasi/Juara Berapa/Tingkat Kejuaraan jadi satu angka skala 0-100 (sama skalanya dengan nilai rapor, supaya rata-ratanya masuk akal). Tabel awal (PLACEHOLDER, perlu divalidasi tim akademik): *(Sejak FR-3.8e tabel nilai 0-100 ini hanya untuk tampilan hasil lama dan kolom `nilai_prestasi`; perhitungan baru memakai tabel bonus.)*

  | Tingkat Kejuaraan | Juara 1 | Juara 2 | Juara 3 | Peserta/Partisipasi |
  |---|---|---|---|---|
  | Internasional | 100 | 95 | 90 | 80 |
  | Nasional | 90 | 85 | 80 | 70 |
  | Provinsi | 80 | 75 | 70 | 60 |
  | Kabupaten/Kota | 70 | 65 | 60 | 50 |

  Kalau siswa isi lebih dari satu prestasi, ambil nilai **tertinggi** saja (bukan dijumlah/dirata-rata semua prestasi). Formulir saat ini hanya menerima satu prestasi.
- FR-3.8b (keputusan Rio, Desember 2026): **Rumus Nilai Akhir v2** `N = w × R + (1 − w) × K2`, dengan `K2 = max(P, (1 − u) × P + u × A)`. R = rata-rata rapor semester 1-5; P = nilai mapel pendukung (parameter opsional, **asumsi sementara P = R** karena fitur mapel pendukung belum ada); A = skor prestasi dari tabel FR-3.7; u = 0,5. Tanpa prestasi K2 = P, sehingga dengan P = R berlaku N = R. `nilai_akhir` dan label memakai w = 0,5; w = 0,7 dihitung sebagai batas atas rentang dan ditampilkan "x sampai y" kalau berbeda. Pembulatan 2 desimal hanya di akhir. Halaman hasil siswa dan staf menampilkan: "Estimasi dengan asumsi bobot rapor 50-70% dan nilai mapel pendukung setara rapor. Bobot sebenarnya ditetapkan tiap PTN dan belum dirilis untuk SNBP 2027. Bukan peluang lolos dan bukan rumus resmi." Hasil tanpa `rumus_versi` dianggap v1 (`(R + A) / 2`, atau R tanpa prestasi), tidak dihitung ulang otomatis; hitung ulang massal dilakukan lewat `db/hitung_ulang_nilai_snbp.sql` (keputusan Rio, Desember 2026). **Belum dikerjakan (Tahap 2):** mapel pendukung per kelompok program studi menurut Kepmendikdasmen 102/M/2025, peninjauan skala prestasi, serta kalibrasi peluang dan label.
- FR-3.8c (Tahap 2 PR 1, Desember 2026): **Referensi kelompok program studi SNBP.** Sumber: Kepmendikdasmen 102/M/2025, ditranskripsi di `scripts/data/mapel_pendukung_snbp_kepmen102_2025.json` (wajib dicek ulang manusia terhadap PDF). Tabel `ref_kelompok_prodi` (59 kelompok: teks asli mapel pendukung per kurikulum + daftar calon hasil penguraian, `maks_mapel`, `bebas`, `perlu_tinjau`, `diverifikasi_manusia`) dan `pemetaan_prodi_kelompok` (nama prodi ternormalisasi ke kelompok; status `otomatis`/`tinjau`/`manual`/`tanpa_kelompok`, `tanpa_kelompok` berarti P memakai asumsi P = R). Pemetaan otomatis mengutamakan **presisi di atas jangkauan**: hanya bila seluruh nama cocok dengan tepat satu aturan tegas, selain itu ditinjau Admin; prodi kependidikan tidak dipetakan ke kelompok bidang ilmunya. Admin mengelola lewat halaman Pemetaan Prodi dan Kelompok Prodi. **PR ini tidak mengubah rumus, form, maupun hasil Assessment.**
- FR-3.8d (Tahap 2 PR 2, Desember 2026): **Nilai akhir per pilihan prodi (v3).** Di balik saklar server `SNBP_MAPEL_PENDUKUNG_AKTIF` (default mati; mati = persis v2 dan field baru diabaikan). Per pilihan `N_i = w × R + (1 − w) × K2_i`, `K2_i = max(P_i, (1 − u) × P_i + u × A)`. `P_i` = rata-rata mapel pendukung kelompok prodi (Kepmendikdasmen 102/M/2025), paling banyak `maks_mapel` dan satu per grup eksklusif; semua isian opsional. SMK/MAK: `P` semua pilihan = rata-rata nilai dasar-dasar program keahlian dan produk/projek kreatif dan kewirausahaan yang terisi (diktum KETIGA). Prodi tanpa kelompok atau tanpa isian: `P = R`. Nilai akhir di `assessments`, rekomendasi jurusan, dan catatan AI = nilai pilihan pertama. Rumus peluang dan ambang label tidak diubah; peluang tiap pilihan memakai `N_i`. `rumus_versi = v3` hanya bila minimal satu pilihan tidak memakai asumsi `P = R`.
- FR-3.8e (Desember 2026): **Prestasi sebagai bonus (v4).** Hasil baru: `N_i = min(100, w × R + (1 − w) × P_i + bonus)`, `w = 0,5` (batas atas rentang `w = 0,7`, bonus sama), tanpa `K2`/`u`; tanpa prestasi bonus 0. Menggantikan rumus `K2` FR-3.8b/3.8d untuk hasil baru. Bonus (juara 1 / 2 / 3 / partisipasi), total maksimal +3: internasional 3 / 2,5 / 2 / 1; nasional 2 / 1,5 / 1 / 0,5; provinsi 1,5 / 1 / 0,75 / 0,25; kabupaten/kota 1 / 0,75 / 0,5 / 0,25. Jenis prestasi tidak memengaruhi. Ambang label dan rumus peluang tetap. Hasil lama (v1-v3) tidak dihitung ulang di PR ini.
- Tampilan hasil: siswa dan Mentor hanya melihat satu Nilai Akhir (= pilihan pertama) beserta labelnya, tanpa keterangan apa pun (rentang, mapel pendukung, bonus, kalimat asumsi). Detail nilai per pilihan hanya untuk Admin. Admin mendapat ikon info di samping Nilai Akhir (rincian termasuk nilai per pilihan; hasil v1/v2 tetap seperti sebelumnya). Penjelasan Keketatan dan Peluang ada di ikon info di sebelah judulnya.
- **FR-3.9 REVISI (Desember 2026): "Posisi bersaing (perkiraan)" menggantikan tampilan Peluang di SNBP** (semua penyebutan "Peluang" SNBP di bagian lain dibaca sebagai ini). Label Besar/Sedang/Tantangan/Kecil dari Nilai Akhir (Kuat >= 86, Menengah >= 76, Rendah), keketatan (< 5 sangat ketat, < 10 ketat, < 20 sedang, selebihnya longgar), dan urutan pilihan (pilihan 2 turun satu tingkat, tidak pernah Besar). Matriks: `lib/assessment/posisiBersaing.ts`. Dihitung saat tampil, tidak disimpan; kolom `peluang_score`/`peluang_label` tetap diisi rumus lama hanya demi kompatibilitas. Bukan probabilitas dan bukan jaminan.
- FR-3.8 (DIREVISI — skala resmi ditetapkan Rio, bukan lagi placeholder): **Label kualitatif Nilai Akhir**: 95-100 = "Sangat Tinggi", 86-94 = "Tinggi", 76-85 = "Sedang", 66-75 = "Rendah", 50-65 = "Sangat Rendah", ≤49 = "Perlu Ditingkatkan" (istilah ini usulan — sengaja dibuat konstruktif/tidak menghakimi karena ini skor terendah yang paling mungkin bikin siswa berkecil hati, boleh diganti kalau Rio ada istilah lain yang lebih pas).
- FR-3.9 (DIREVISI — ditulis resmi pertama kali, sebelumnya cuma ada di prompt implementasi, tidak pernah tercatat di PRD): **Formula & Label Peluang**. Formula (PLACEHOLDER, belum divalidasi statistik — lihat catatan di bawah): `Peluang (%) = (Nilai Akhir × 60%) + (MIN(Keketatan%, 100) × 40%)`. Karena kedua komponen sudah berskala 0-100, hasilnya otomatis berupa persentase — **ditampilkan dengan simbol `%`**, sama format dengan Keketatan. Label: **>85% = "Peluang Besar"**, **60-85% = "Peluang Sedang"**, **<60% = "Peluang Kecil"**.
- FR-SNBT-A1 (keputusan Rio, Desember 2026 — **menggantikan** penundaan SNBT Agustus 2026): **Assessment SNBT tahap 1 = "Perkiraan tingkat persaingan"**, bukan persentase lolos. Per prodi: keketatan = daya tampung pada tahun data yang tertera / peminat tahun lalu × 100 (`ptn_jurusan` jalur `snbt`), dengan label, ambang, dan warna **sama persis dengan SNBP** (`getKeketatanLabel`, 5 tingkat, FR-3.2b), dihitung saat hasil ditampilkan; angka mentah ditampilkan. Kategori persentil Dimentoring dan persetujuan ambang dihapus. Dilarang: "passing grade", "skor aman", "skor minimum", "peluang %". Siswa menyusun 1–4 pilihan (urutan = prioritas); komposisi hanya dinilai dari jenjang (S1/D4/D3): 3 atau 4 Sarjana diblokir, kombinasi lain di luar tabel konfigurasi (mis. 4 vokasi tanpa Sarjana) hanya diperingatkan. Formulir hanya berisi pemilihan prodi; status peserta, riwayat SNBP, KIP, dan skor subtes tidak ditanyakan maupun disimpan (tabel skor dipakai Tahap 2). Hasil setata letak dengan SNBP: per prodi "Keketatan X% - label" (di atas 100% tampil "Lebih dari 100%" dengan keterangan daya tampung lebih besar dari peminat, label Sangat Longgar), kalimat "Kira-kira N dari 100 peminat tahun lalu tertampung", dan rasio "sekitar N peminat tahun X untuk tiap 1 kursi (daya tampung Y)"; tanpa data tampil "Data belum tersedia". Hasil menyebut bahwa peminat bukan siswa unik; disclaimer "Estimasi dari data keketatan historis (peminat {tahun}, daya tampung {tahun}), bukan jaminan kelulusan."; di bawahnya kartu biru "Note:" (aturan tahun yang dipakai, dan prodi dipilih saat daftar UTBK, sebelum tes). Bagian info memuat status komposisi (bila relevan), larangan lulusan SNBP ikut SNBT, dan larangan KIP Kuliah untuk prodi di bawah Kementerian Agama dengan pilihan terdampak ditandai. Pola nama hanya untuk penanda portofolio dan info UIN/KIP. Jadwal dan teks aturan berasal dari `snbt_konfigurasi` per tahun; status `belum_diumumkan` ditulis di Note ("aturan {tahun} belum diumumkan"). Prodi yang bisa dipilih dan tahun yang ditampilkan mengikuti `snapshot_data` konfigurasi aktif (`ptn_jurusan.tahun_data` = tahun daya tampung). Data SNBT dimuat saat tab SNBT dibuka (GET `/api/assessment/snbt`). Submit tamu (SNBP dan SNBT) dibatasi 60 per IP per jam. Dasbor siswa menampilkan kartu "Hasil assessment SNBT terakhir".

  **CATATAN VALIDITAS (penting, jangan dihapus)**: formula ini masuk akal secara logika (menggabungkan kekuatan akademik siswa + realita persaingan PTN), TAPI belum pernah divalidasi terhadap data kelulusan SNBP sungguhan. Karena Assessment ini jadi pintu masuk utama akuisisi Dimentoring, formula ini **direkomendasikan divalidasi** (dibandingkan ke data siswa yang sudah tahu hasil SNBP asli, atau direview pihak yang paham statistik seleksi PTN) sebelum atau tidak lama setelah go-live — bukan dianggap final selamanya.
- FR-3.9 (baru): **Jenjang sebagai pembeda prodi** — kombinasi Universitas+Jurusan+**Jenjang** (S1/D3/D4/dst.) dianggap prodi yang sepenuhnya berbeda, masing-masing punya `kuota_tahun_berjalan` dan `jumlah_peminat_tahun_lalu` sendiri di tabel `ptn_jurusan`. Dropdown "Pilihan Universitas dan Jurusan" di form input (7.4.2) wajib menampilkan jenjang secara eksplisit supaya siswa tidak salah pilih (mis. "S1 Teknologi Informasi" vs "D3 Teknologi Informasi" sebagai opsi terpisah, bukan tergabung).
- FR-3.10 (baru — aturan resmi SNBP 2026): **Validasi jumlah & lokasi pilihan prodi SNBP.** Backend wajib menolak submit kalau: (a) jumlah pilihan SNBP lebih dari 2, atau (b) tepat 2 pilihan dipilih TAPI tidak satu pun berada di provinsi yang sama dengan `Sekolah.kota_id → Kota.provinsi_id` milik siswa. Validasi ini **tidak boleh cuma di frontend** (client bisa dimanipulasi) — wajib dicek ulang di API sebelum data masuk ke `assessment_pilihan`.

### 7.4.5 Widget Cek Keketatan (Landing Page — BARU, terpisah dari Assessment penuh)

**Tujuan:** Hook engagement paling ringan di landing page — user cek keketatan PTN+jurusan pilihan **tanpa isi data personal apa pun** (tidak ada nilai rapor/prestasi), sebelum diarahkan ke `/assessment` untuk pengalaman personal penuh (Peluang, rekomendasi, dst).

**Beda mendasar dari Assessment (Bagian 7.4):**

| | Widget Cek Keketatan | Assessment Penuh |
|---|---|---|
| Input | Jalur + PTN + Jurusan+Jenjang saja | Nilai rapor, prestasi, dst |
| Output | Cuma **Keketatan** (persen+label) | Keketatan **dan** Peluang, + Nilai Akhir, rekomendasi |
| Login/trial | Tidak relevan — bisa dipakai berkali-kali tanpa batas, tidak ada "hasil" yang disimpan | Dibatasi 2x trial gratis (BR-29) |
| Tampilan | Popup/modal di landing page | Halaman penuh `/assessment` |
| Penyimpanan data | **Tidak disimpan ke database sama sekali** — murni lookup real-time dari `ptn_jurusan`, tidak ada assessment record yang dibuat | Tersimpan ke `assessments`/`assessment_pilihan` |

**Functional Requirements:**
- FR-3.11 (baru): Widget di landing page — 3 dropdown berurutan (Jalur → Universitas → Jurusan+Jenjang, dropdown kedua/ketiga terisi setelah yang sebelumnya dipilih), tombol "Cek Keketatan".
- FR-3.12: Submit → panggil endpoint ringan yang cuma hitung `keketatan_score` dari `ptn_jurusan` yang dipilih (formula sama seperti Bagian 7.4, TIDAK butuh data sekolah/personal apa pun) → tampilkan di **popup/modal**, bukan redirect ke halaman baru.
- FR-3.13: Popup berisi: Keketatan (persen+label+warna, pola sama seperti Hasil Assessment), disclaimer singkat (versi ringkas dari BR-4), dan **tombol CTA "Coba Cek Peluang Kamu"** yang mengarah ke `/assessment` (bawa PTN+Jurusan yang tadi dipilih sebagai pre-fill kalau memungkinkan, supaya user tidak perlu pilih ulang).
- FR-3.14: Widget ini **tidak memiliki batasan pemakaian** (beda dari BR-29 Assessment) — karena tidak ada "hasil personal" yang bocor/berharga di sini, cuma data publik keketatan.

### 7.4.6 Lead Capture dari Assessment Gratis — **BARU (Oktober 2026, tahap 1)**

**Tujuan:** Mengetahui iklan/kampanye mana yang menghasilkan calon siswa, dan memberi jalur konsultasi WhatsApp bagi pengunjung yang **mau** dihubungi — tanpa mengunci hasil Assessment (hasil tetap gratis, BR-29 tidak berubah).

**Cakupan tahap 1:**
1. **Atribusi first-touch (UTM).** Saat pengunjung pertama kali datang lewat link berparameter `utm_source`/`utm_medium`/`utm_campaign`/`utm_content`/`fbclid` (halaman mana pun), server memasang cookie `dm_attr` (httpOnly, sameSite lax, 30 hari) berisi 5 nilai itu + `landing_path` + waktu. Cookie yang sudah ada **tidak pernah ditimpa**. Nilai dibersihkan (huruf, angka, spasi, `_ - .`; maks. 100 karakter) saat dipasang dan saat dibaca. Atribusi ini dipakai: (a) register biasa & Google sebagai cadangan kalau query `/daftar` tidak membawa UTM, (b) kolom `assessments.utm_source/utm_medium/utm_campaign` saat submit Assessment, (c) baris `leads`.
2. **Kartu "Mau analisis lengkap dan konsultasi jurusan gratis via WhatsApp?"** di halaman hasil Assessment, untuk tamu dan untuk user login yang belum punya `no_wa`. Isi: nomor WA, nama panggilan (opsional), checkbox persetujuan yang **tidak tercentang dari awal** dengan tautan ke Kebijakan Privasi, tombol kirim. Kartu ini sepenuhnya opsional.
3. **`POST /api/leads`** (publik): persetujuan wajib; versi teks persetujuan dari server; honeypot; rate limit per trial ID (5/jam) dan per IP (15/jam, IP disimpan sebagai HMAC); `assessmentId` hanya diterima kalau milik pemanggil; atribusi dibaca dari cookie di server; respons tidak membocorkan apakah nomor sudah ada.
4. **Tab Admin Analytics > Leads** (`/analytics?tab=leads`; `/leads` diarahkan ke sana): segmen Belum lengkap / Baru daftar (14 hari) / Sudah isi assessment / Sudah beli atau aktif, cari nama, filter status kontak, paginasi. Tombol "Hubungi" per baris membuka `wa.me` memakai templat (`{nama}`, `{kelas}`, `{tautan}`); status `belum_dihubungi` menjadi `sudah_dihubungi` dan dicatat. `minta_berhenti` atau notifikasi WA dimatikan = tidak bisa dihubungi. Nomor disamarkan di tabel; tanpa kirim otomatis, blast, atau ekspor massal; isi jawaban asesmen tidak ditampilkan. Analytics tetap menampilkan "Leads WA" per Campaign Iklan.
5. **Perbaikan terkait:** tombol "Daftar Sekarang" di hasil tamu kini membawa `pending_assessment`, sehingga hasil percobaan ke-1/ke-2 ikut tertaut saat daftar (sebelumnya hanya percobaan ke-3+).

**Bendera fitur:** `NEXT_PUBLIC_LEAD_CAPTURE_ENABLED` — hanya `"true"` persis yang mengaktifkan kartu dan `POST /api/leads` (403 kalau mati). Tab Admin Leads tidak ikut dimatikan. Aktifkan hanya setelah `db/add_leads.sql` dijalankan (teks persetujuan sudah final v1).

**Belum termasuk tahap 1:** Meta Pixel/GA4/Conversions API, status `daftar` otomatis saat lead mendaftar akun, dan pengiriman pesan WhatsApp otomatis. *(Kebijakan Privasi final v1 terbit 23 Oktober 2026; diperbarui ke v2 bertanggal 23 Desember 2026.)*

**Functional Requirements:**
- FR-3.15: Nomor WA dinormalisasi ke `628` + 8–12 digit (`lib/shared/noWa.ts`); `08…`, `628…`, `+628…` yang sama = satu baris.
- FR-3.16: Nomor yang sama dikirim lagi → `jumlah_submit` +1, `assessment_id` terbaru, `updated_at` diperbarui; UTM, persetujuan, sumber, dan status pertama **tidak ditimpa** (fungsi DB `simpan_lead`).
- FR-3.17: Export CSV mencegah formula injection (sel diawali `=` `+` `-` `@` diberi awalan tanda kutip) dan memakai format nomor `628`.
- FR-3.18: Teks persetujuan dan versinya ada di satu konstanta (`lib/shared/leadConsent.ts`). Versi awal `v1-draf`; sejak 23 Oktober 2026 teks final `v1` (sumber `docs/legal/kebijakan-privasi-v1.md`; versi persetujuan ini terpisah dari versi Kebijakan Privasi, kini v2). Setiap perubahan teks wajib menaikkan versi; baris lama tidak diubah.

---

## 7.5 Kelas Bimbingan Belajar (per Kelas & Subtes)

Struktur konten hierarkis: Kelas → Subtes → Topik → Sesi/Materi. Subtes mengikuti struktur resmi: Tes Potensi Skolastik (Penalaran Umum, Pemahaman Bacaan & Menulis, Pengetahuan & Pemahaman Umum, Pengetahuan Kuantitatif) dan Tes Literasi (Literasi B. Indonesia, Literasi B. Inggris, Penalaran Matematika), plus TKA per mata pelajaran wajib & elektif. Live session terjadwal tetap dikelola manual mentor (link Meet, dst — lihat Bagian 7.5.2 kalau nanti dibutuhkan). Admin assign mentor ke kelas berdasarkan **Subtes yang Diampu** yang diisi mentor saat onboarding (Bagian 7.0.2). Setiap Kelas punya `tipe_kelas` (`private`/`semi_private`/`grouping`) yang menentukan persentase honor mentor (lihat 7.5.3).

### 7.5.3 Honor Mentor — **BARU (rumus resmi, sebelumnya placeholder)**

**Rumus:** `Honor = Harga Kelas × Persentase (sesuai tipe_kelas) / 100`, dihitung per siswa yang enrollment-nya `status_pembayaran='lunas'` di kelas itu (bukan flat per kelas — kalau kelas grouping isinya 5 siswa, honornya dihitung dari 5 pembayaran, bukan 1).

**Persentase (dikonfigurasi di tabel `honor_persentase_config`, bukan hardcode kode — Admin bisa ubah lewat Table Editor tanpa perlu developer redeploy):**
- **Private**: 65%
- **Semi-Private**: 65%
- **Grouping** (termasuk Small Group, Reguler, dan varian kelas grup lain): 50%

Prinsip ini konsisten dengan pembelajaran bisnis Dimentoring dari awal: **persentase, bukan flat Rupiah** — supaya margin tetap konsisten meski ada diskon/promo yang mengubah harga akhir kelas.

**Ketergantungan:** Angka honor ini baru **benar-benar terisi** setelah Payment dibangun (status `lunas` di enrollments baru bisa tercapai lewat webhook Payment yang sukses). Sebelum itu, total honor akan selalu tampil Rp 0 — bukan bug, memang belum ada data pembayaran sungguhan.

### 7.5.1 Materi Belajar — **DIREVISI: bisa AI-generated ATAU upload manual mentor, dipercepat ke Fase 1**

Materi (video, dokumen, rangkuman teks) untuk tiap Kelas/Subtes bisa berasal dari dua sumber:

- **Upload manual Mentor** — mentor unggah sendiri (dokumen/link video). Karena mentor sudah melalui proses approval (BR-2), materi dari sumber ini **langsung berstatus `published`** tanpa gerbang review tambahan — mentor yang sudah di-approve dianggap cukup tepercaya untuk konten yang dia buat sendiri.
- **AI-generated** — digenerate otomatis (mis. rangkuman materi per topik). **Wajib human review** sebelum tayang ke siswa (status `draft` → `published`), sama seperti aturan AI Pembuat Soal (BR-17 pola yang sama, lihat BR-31 baru di Bagian 8). Mentor **juga bisa** memicu generate materi AI untuk topik yang dia ampu, tapi hasilnya tetap masuk antrian review sebelum tayang — tidak otomatis publish meski yang memicu adalah mentor yang sama.

**Format konten per jenis (WAJIB, ini keputusan final):**
- **Video** — disimpan sebagai **link** (YouTube/Google Drive yang di-share), BUKAN upload file video mentah. Alasan: hemat storage, konsisten dengan pola live session yang juga pakai link Meet.
- **Dokumen** — juga disimpan sebagai **link** (Google Drive/Docs yang di-share), sama seperti video — BUKAN upload file PDF/dokumen asli. Ini menghindari kebutuhan setup Supabase Storage yang belum ada di Fase 1.
- **Rangkuman teks** — ini satu-satunya jenis yang isinya benar-benar teks panjang (bukan link), diketik langsung oleh mentor atau digenerate AI.

Field `materi.konten` (TEXT) menampung ketiganya tanpa perlu skema berbeda — tinggal beda cara divalidasi/ditampilkan di frontend sesuai `materi.tipe` (link untuk video/dokumen, teks panjang untuk rangkuman).

**Functional Requirements:**
- FR-M1: Mentor dapat mengunggah materi manual (link video, link dokumen, atau rangkuman teks) untuk kelas yang diampunya — langsung `published`.
- FR-M2: Mentor/Admin dapat memicu AI generate materi (rangkuman/penjelasan topik) — hasil masuk status `draft`, wajib direview sebelum `published`. AI cuma generate jenis "rangkuman teks" (AI tidak bisa generate link video/dokumen, itu jenis konten yang murni manual mentor).
- FR-M3: Halaman "review konten" (lihat 7.7 revisi) menampilkan antrian gabungan Materi AI + Soal AI yang berstatus `draft`, dengan aksi Setujui/Tolak per item.
- FR-M4 (baru): Form upload materi manual (jenis Video/Dokumen) wajib validasi input berupa URL yang valid (format link), bukan sekadar teks bebas — mencegah mentor salah isi.

### 7.5.4 Mode Pembelajaran: Online vs Offline & Auto-Matching Mentor Berdasarkan Jarak — **BARU**

**Tujuan:** Mengakomodasi kelas tatap muka langsung (mentor datang ke lokasi siswa), yang sudah lama berjalan di operasional Dimentoring sebelum ada platform, tanpa mengubah cara kerja kelas online yang sudah dibangun.

- Setiap Kelas punya `mode_pembelajaran` (`online`/`offline`), ditentukan Admin saat membuat kelas.
- **Jumlah sesi berbeda per mode**: Online = 10 sesi/bulan (default), Offline = 8 sesi/bulan (khusus wilayah tertentu, contoh Yogyakarta saat ini). Nilai ini **dikonfigurasi Admin per kelas/campaign** (field `kelas.jumlah_sesi`), bukan hardcode — supaya bisa disesuaikan kalau ada campaign baru dengan jumlah sesi berbeda.
- Mentor menandai kesediaan mengajar offline lewat `mentor_profiles.bisa_offline` (boolean) beserta lokasi tetapnya (`lokasi_lat`, `lokasi_lng`).
- Saat siswa mendaftar kelas offline, sistem menyimpan lokasi siswa (`enrollments.lokasi_siswa_lat`, `lokasi_siswa_lng`) dan **otomatis menghitung jarak** ke semua mentor `bisa_offline=true` yang mengampu subtes terkait, memakai **formula Haversine** (jarak garis lurus, tanpa API berbayar seperti Google Distance Matrix — cukup akurat untuk kebutuhan rekomendasi awal). Mentor terdekat disarankan ke Admin untuk konfirmasi penugasan; mentor final tersimpan di `enrollments.mentor_offline_id`.
- **Functional Requirements:**
  - FR-K1: Admin dapat memilih `mode_pembelajaran` saat membuat/mengedit Kelas, dengan `jumlah_sesi` yang bisa diubah manual per kelas.
  - FR-K2: Sistem menghitung dan menampilkan daftar mentor terdekat (urut jarak) ke Admin saat kelas offline butuh penugasan mentor, berdasarkan lokasi siswa vs lokasi mentor yang `bisa_offline=true` dan mengampu subtes yang sesuai.
  - FR-K3: Field lokasi (siswa & mentor) diminta secara eksplisit dengan consent (konsisten dengan BR-23 data anak) — hanya diminta untuk kelas offline, tidak untuk kelas online.

### 7.5.5 Absensi Kehadiran Mengajar — Konfirmasi Dua Arah — **BARU**

**Tujuan:** Memastikan sesi yang dibayar siswa benar-benar terlaksana, tanpa bergantung pada klaim sepihak mentor.

- Setiap sesi kelas (per enrollment, bernomor urut 1..N sesuai `kelas.jumlah_sesi`) dicatat di entitas `SesiKelas` (lihat Bagian 13).
- **Mentor** menandai sesi selesai diajar (checklist "Sudah Mengajar", bukan upload bukti — dipilih karena lebih ringan secara UX dan konsisten dengan tingkat kepercayaan yang sudah diberikan ke mentor ter-approve).
- **Siswa** kemudian mengonfirmasi balik: `Dikonfirmasi` (sesi memang terjadi) atau `Disangkal` (sesi diklaim mentor tapi menurut siswa tidak terjadi) — inilah yang membuat mekanisme ini **dua arah**, bukan checklist sepihak.
- Sesi yang disangkal siswa otomatis ditandai `perlu_review_admin=true` untuk ditindaklanjuti manual (mis. cross-check dengan mentor, koreksi data).
- **Batas waktu & konfirmasi otomatis (Oktober 2026):** siswa punya **24 jam** sejak waktu penandaan mentor (`dikonfirmasi_mentor_pada`) untuk mengonfirmasi atau menyangkal. Klaim mentor yang **tidak direspons siswa selama 24 jam dianggap terkonfirmasi** (terkonfirmasi otomatis). Sesudah 24 jam, endpoint konfirmasi siswa menolak (409) dengan pesan jelas — kalau sesi ternyata tidak terjadi, siswa menghubungi Admin. Tepat di detik ke-24 jam jendela sudah tertutup. Sesi yang **disangkal** tetap menunggu keputusan Admin seperti sebelumnya (tidak pernah jadi otomatis).
  - Status efektif sesi dihitung **saat dibaca** dari kolom yang ada + waktu server, tanpa cron/job dan tanpa kolom status baru: `belum_terjadi` | `menunggu_siswa` | `terkonfirmasi_siswa` | `terkonfirmasi_otomatis` | `disangkal_menunggu_review`. **Satu-satunya sumber** aturan ini adalah `lib/shared/statusSesi.ts`.
  - **Waktu terkonfirmasi**: waktu siswa menjawab (`dikonfirmasi_siswa_pada`) bila siswa mengonfirmasi; waktu penandaan mentor + 24 jam bila terkonfirmasi otomatis; kosong bila belum ditandai/menunggu/disangkal. Sesi yang ditandai tanpa waktu penandaan (hanya mungkin lewat SQL manual) tidak pernah dianggap terkonfirmasi otomatis (fail-closed).
  - Notifikasi ke siswa saat mentor menandai menyebut bahwa sesi "akan terkonfirmasi otomatis dalam 24 jam jika tidak ada respons".
- **Batas penandaan mentor (Oktober 2026, direvisi untuk multi-mentor):** maksimal **satu** penandaan per enrollment **per mentor** per hari kalender WIB (Asia/Jakarta). Dua mentor berbeda boleh menandai siswa yang sama di hari yang sama; mentor yang sama dua kali di hari yang sama ditolak (409). `tanggal_dilaksanakan` diisi tanggal WIB. Penandaan bersifat atomik — dua klik bersamaan hanya menandai satu sesi dan hanya mengirim satu notifikasi.
- **Presensi multi-mentor, offline & online (Oktober 2026):** semua mentor presensi lewat menu **Kelas Saya**.
  - **Siapa boleh menandai/melihat siswa suatu enrollment:** `kelas.mentor_id`, mentor di `kelas_mentor` untuk kelas itu, atau `enrollments.mentor_offline_id` (kelas offline — mentor ditentukan per siswa saat checkout). Mentor kelas melihat semua siswa lunas; mentor offline hanya siswa yang ditugaskan ke dia. Mentor tidak terkait ditolak. Satu sumber: `lib/mentor/aksesMentor.ts`. Status mentor `active` tetap wajib.
  - **Total sesi per siswa tetap `kelas.jumlah_sesi` (mis. 10) dan DIBAGI antar mentor** — bukan 10 per mentor. **Belum ada kuota per mentor**: mentor mana pun yang menandai mengambil sesi berikutnya yang belum ditandai (urut nomor sesi).
  - **Tiap sesi yang ditandai mencatat mentor + mapel**: `sesi_kelas.mentor_id` (mentor yang menandai) dan `nama_mapel` (snapshot nama Subtes mentor itu di kelas, dari `kelas_subtes_mentor`; kelas tanpa pasangan seperti offline memakai subtes kelas; kelas tanpa subtes → kosong). Ditampilkan sebagai "Nama Mentor — Mapel" di riwayat sesi siswa, daftar siswa mentor (plus jumlah sesi yang ditandai mentor itu), antrean review Admin, dan notifikasi ke siswa — hanya bila ada; sesi lama tanpa mentor tampil seperti sebelumnya.
  - Rumus Progress Kehadiran tidak berubah (tetap `lib/shared/progresSesi.ts`, gabungan semua mentor).
  - *Catatan terbuka:* mentor yang memegang lebih dari satu subtes di kelas yang sama — mapel dipersempit ke subtes yang dipilih siswa (`enrollment_subtes`); kalau masih lebih dari satu, semua nama digabung ("A, B"). Mentor kelas paket juga boleh menandai siswa yang tidak memilih subtes-nya (belum dibatasi). Edit Link Meet, Tambah Materi, Siswa Binaan, Dashboard, dan Honor mentor masih memakai `kelas.mentor_id` saja.
- **Log audit keputusan Admin (Oktober 2026):** setiap Setujui/Batalkan atas sesi disangkal tercatat di `SesiReviewLog` (Admin, keputusan, snapshot baris sebelum keputusan, alasan, waktu). **Alasan wajib untuk Batalkan.** Keputusan dan log ditulis dalam satu transaksi.
- **Periode honor (Oktober 2026, untuk fitur pembayaran honor — dikerjakan di tahap terpisah):** sebuah sesi masuk ke periode honor berdasarkan **waktu terkonfirmasi**, **bukan** waktu ditandai mentor. Pembayaran honor dilakukan **tanggal 23–28 tiap bulan**, dengan **cut-off tanggal 22 pukul 23:59 WIB** — sesi yang terkonfirmasi sampai cut-off masuk periode bulan itu, sesudahnya masuk periode berikutnya. Rumus honor di 7.5.3 belum diubah; mengaitkan honor dengan sesi terkonfirmasi adalah bagian dari tahap pembayaran honor tersebut. Laporan nominal per periode saat ini dibuat skrip lokal read-only `scripts/laporan-honor-v2.ts` (bukan halaman website). **Fondasi data (Oktober 2026, Tahap A — `db/add_honor_fondasi.sql`):** penanda honor dibayar (`SesiKelas.dibayar_pada`/`dibayar_batch`) dan tanggal keluar pendaftaran (`Enrollment.tanggal_keluar`/`alasan_keluar`, plus `diskon_dari_mentor`) **kini ada di database, tetapi UI/API Admin untuk mengisinya BELUM dibangun** (Tahap B). Sementara itu penanda dibayar diisi lewat `tandai-dibayar.sql` yang dihasilkan `scripts/laporan-honor-v2.ts` dan dijalankan Admin di SQL Editor **setelah** transfer; kolom keluar & diskon diisi manual lewat SQL Editor.
  - *Catatan terbuka:* sesi yang disangkal lalu **disetujui Admin** saat ini memakai `dikonfirmasi_siswa_pada` (waktu siswa menyangkal) sebagai waktu terkonfirmasi; waktu keputusan Admin ada di `SesiReviewLog.created_at`. Perlu diputuskan mana yang dipakai untuk periode honor sebelum fitur pembayaran honor dibangun.
- **Functional Requirements:**
  - FR-A1: Mentor melihat daftar sesi per siswa binaan di dashboard-nya, dan bisa checklist sesi yang sudah diajarkan (dengan tanggal aktual).
  - FR-A2: Siswa menerima notifikasi/lihat di dashboard-nya untuk mengonfirmasi setiap sesi yang ditandai mentor, dengan pilihan Konfirmasi/Sangkal, **dalam 24 jam** sejak penandaan (batas waktunya ditampilkan); sesudahnya sesi terkonfirmasi otomatis.
  - FR-A3: Admin punya halaman "Sesi Perlu Review" yang menampilkan seluruh sesi berstatus `disangkal`, untuk investigasi manual. Setiap keputusan tercatat di log audit; alasan wajib untuk Batalkan.
  - FR-A4: Progress kehadiran (mis. "6 dari 10 sesi terlaksana") ditampilkan ke siswa dan mentor di dashboard masing-masing.
- **Definisi Progress Kehadiran (revisi: hanya sesi terkonfirmasi):** sebuah sesi **dihitung** hanya kalau status efektifnya (`hitungStatusSesi`, `lib/shared/statusSesi.ts`) adalah **`terkonfirmasi_siswa`** (siswa menjawab "Ya", atau sesi disangkal yang kemudian disetujui Admin) atau **`terkonfirmasi_otomatis`** (24 jam sejak mentor menandai tanpa jawaban). Sesi yang **masih menunggu konfirmasi siswa**, **disangkal (menunggu review Admin)**, dan **dibatalkan Admin** (kembali "belum terjadi") **tidak dihitung**. Ini selaras dengan honor (hanya sesi confirmed). Persentase = sesi terhitung / `kelas.jumlah_sesi` × 100, dibulatkan; **minimal 1% bila ada sesi terhitung, maksimal 99% selama belum semua terhitung**, 100% hanya bila semua sesi paket terkonfirmasi; enrollment tanpa baris `SesiKelas` = 0%. Kelas **"Selesai"** = semua sesi terkonfirmasi **dan** `jumlah_sesi > 0` (jadi bila semua sesi sudah ditandai tapi sebagian masih menunggu konfirmasi, belum "Selesai"). Teks "X dari Y sesi" memakai angka yang sama; daftar/riwayat sesi tetap menampilkan semua sesi yang sudah ditandai dengan statusnya masing-masing. **Berbeda dari ini:** nomor sesi berikutnya yang ditandai mentor dan batas satu penandaan per mentor per siswa per hari (WIB) tetap berdasar sesi yang **sudah ditandai mentor**, bukan yang sudah terkonfirmasi.
  - **Satu-satunya sumber** definisi & rumus ini adalah helper `lib/shared/progresSesi.ts` — dipakai di semua tampilan progress: detail kelas siswa, Kelas Saya (7.5.9), Dashboard Siswa & Mentor, Kelas Saya Mentor ("Sesi X dari Y"), Siswa Binaan, dan Manajemen Siswa. Jangan menulis ulang rumusnya di tempat lain.
  - **Progres materi** (`enrollments.progres_persen`, dari `materi_progress`) adalah **metrik terpisah** yang hanya tampil di halaman detail kelas; menambah/menyelesaikan materi tidak mengubah Progress Kehadiran, dan sebaliknya.

### 7.5.6 Kurasi Foto Mentor untuk Landing Page — **BARU**

**Tujuan:** Landing page menampilkan carousel mentor (Bagian 4.3, section 6) dengan foto berkualitas baik, terpisah dari foto profil biasa yang mentor unggah sendiri (kualitas/pose bervariasi).

- Admin punya akses melihat & mengunduh foto profil seluruh mentor (`mentor_profiles`) untuk keperluan kurasi manual.
- Admin mengunggah foto terpilih khusus untuk landing page (`mentor_profiles.foto_landing_url`) dan menandai mentor mana yang ditampilkan (`mentor_profiles.tampil_di_landing`, boolean) — terpisah dari foto profil dashboard mentor itu sendiri.
- **Functional Requirements:**
  - FR-L1: Admin punya halaman kelola mentor dengan aksi "Unggah Foto Landing" dan toggle "Tampilkan di Landing Page" per mentor.
  - FR-L2: Carousel mentor di landing page (Bagian 4.3) hanya menampilkan mentor dengan `tampil_di_landing=true`, memakai `foto_landing_url` (fallback ke foto profil biasa kalau `foto_landing_url` belum diisi).

### 7.5.7 Landing Campaign (Popup → Banner) — **BARU**

**Tujuan:** Mekanisme campaign bertahap di landing page — muncul sebagai popup/modal saat pertama kali dibuka (menarik perhatian), lalu berubah jadi banner ringkas (tidak mengganggu) setelah interaksi awal atau pada kunjungan berikutnya.

- **Isi pop-up (revisi):** satu gambar brosur (`brosur_path`, JPG/PNG/WebP maks. 2 MB, bucket `campaign-brosur`), teks alternatif (`brosur_alt`), dan tautan tujuan opsional (`link_tujuan`: jalur internal atau https ke dimentoring.id, atau nomor WhatsApp dan akun Instagram resmi Dimentoring saja). Pop-up tampil sekali per sesi per versi brosur di beranda dan halaman program/kelas; tanpa brosur tidak tampil. Banner ringkas tetap hanya di beranda.
- Admin membuat/mengelola campaign (`landing_campaign`): judul, isi, gambar, periode tayang (`tanggal_mulai`, `tanggal_selesai`), dan status (`draft`/`aktif`/`nonaktif`).
- Hanya campaign berstatus `aktif` dan dalam periode tayang yang muncul ke pengunjung.
- **Functional Requirements:**
  - FR-C1: Admin dapat membuat, mengedit, dan mengubah status campaign lewat halaman Admin, termasuk mengatur periode tayang.
  - FR-C2: Campaign tampil sebagai popup pada kunjungan pertama (per sesi browser), lalu bertransisi menjadi banner (mis. sticky di bagian atas/bawah halaman) untuk sisa sesi/kunjungan berikutnya — tidak menampilkan popup berulang setiap kali halaman dibuka.
  - FR-C3: Hanya satu campaign aktif yang ditampilkan pada satu waktu (kalau ada lebih dari satu campaign `aktif` dengan periode tumpang tindih, Admin harus memastikan hanya satu yang benar-benar `aktif` — tidak ada logic prioritas otomatis di Fase 1 ini).

### 7.5.8 Pilihan Jadwal Siswa (maks. 2) — **BARU (Oktober 2026)**

**Tujuan:** Untuk kelas yang punya beberapa slot jadwal, siswa bisa menyampaikan preferensi slot saat checkout, lalu Admin menetapkan jadwal akhir — tanpa sistem kuota per slot.

- **Saklar per kelas** `kelas.jadwal_pilih_siswa` ("Siswa memilih jadwal (maks. 2)"), **default MATI**. Hanya kalau menyala, slot di `kelas.jadwal` diperlakukan sebagai **opsi**; kalau mati, perilaku lama tidak berubah (siswa ikut semua slot).
- Saklar hanya boleh menyala kalau kelas punya minimal 1 slot jadwal dan **bukan kelas offline** (kelas offline tidak mendapat fitur ini di v1).
- **Checkout:** kelas menyala + 2 slot atau lebih → siswa wajib memilih minimal 1, maksimal 2 slot berurutan (Pilihan 1, Pilihan 2). Tepat 1 slot → otomatis terpilih. 0 slot → boleh checkout tanpa pilihan. Pilihan adalah **preferensi**, bukan jaminan.
- Pilihan disimpan di `payments.jadwal_pilihan` pada INSERT payment yang sama (bukan request terpisah), lalu webhook sukses menyalinnya ke `enrollments.jadwal_pilihan`. Slot dirujuk lewat **salinan** `{hari, jam_mulai}` (tanpa normalisasi tabel).
- **Validasi server:** maks. 2, tanpa duplikat, setiap slot harus ada di `kelas.jadwal` saat checkout; pilihan diabaikan kalau saklar mati atau kelas offline.
- **Admin:** halaman "Pendaftar" per kelas di Kelola Kelas — nama siswa, Pilihan 1 & 2, status pembayaran, badge "slot tidak lagi tersedia" kalau slot yang dipilih sudah dihapus dari `kelas.jadwal` (penghapusan slot TIDAK diblokir), dan aksi "Tetapkan jadwal" yang memilih dari `kelas.jadwal` saat ini. Menetapkan mengisi `enrollments.jadwal_ditetapkan` + `jadwal_ditetapkan_at` dan mengirim notifikasi bell ke siswa. Riwayat Transaksi menampilkan pilihan secara read-only.
- **Siswa (Kelas Saya):** "Menunggu penetapan jadwal" sampai Admin menetapkan, lalu "Jadwal: <hari, jam>".
- Migration: `db/add_jadwal_pilihan.sql`.

### 7.5.9 Halaman "Kelas Saya" (Siswa) — **DIREVISI (Oktober 2026)**

- **Section "Kelas Saya":** semua enrollment `lunas` siswa (enrollment `menunggu`/`batal` tidak tampil), dipisah dua grup — **"Sedang Berjalan"** (Progress Kehadiran < 100%) dan **"Selesai"** (100%, dengan badge "Selesai"). Grup yang kosong disembunyikan. Tiap card menampilkan garis progress + angka persentase **Progress Kehadiran** (definisi di 7.5.5, bukan progres materi). Kelas yang disembunyikan dari katalog tetap tampil di sini kalau siswa terdaftar.
- **Siswa belum punya kelas lunas:** teks "Kamu belum ikut kelas apa pun nih. Yuk telusuri kelas yang cocok untukmu dibawah ini" lalu **seluruh kelas katalog** sebagai card jualan yang sama dengan `/program` (2 kolom di mobile).
- **Section "Rekomendasi Kelas"** (siswa yang sudah punya kelas): selalu tampil — prioritas kelas yang cocok dengan mapel tersulit + tingkat kelas; kalau kosong atau siswa belum mengisi mapel tersulit, **fallback** ke kelas katalog lain yang belum diikuti. Maks. 6, urut slot tersisa terbanyak. Disembunyikan hanya kalau benar-benar tidak ada kelas yang bisa ditawarkan.
- **Section "Event dan Beasiswa"** (semua siswa): konten `KontenInfo` berstatus aktif, urut deadline terdekat, maks. 6, dengan link "Lihat Semua" ke `/beasiswa-event`. Disembunyikan kalau kosong.
- "Katalog" di halaman ini memakai filter yang **sama persis** dengan `/program` (`kelas.tampil_di_katalog = true`, lihat Bagian 13) lewat satu helper `queryKelasKatalog()` di `lib/dashboard/getProgramData.ts`.

### 7.5.10 Pendaftaran Siswa & Penugasan Mentor Manual oleh Admin — **BARU (Oktober 2026)**

Untuk siswa yang **sudah membayar di luar website** (transfer langsung, tunai, link Mayar di luar checkout, beasiswa) dan untuk mengganti mentor tatap muka seorang siswa — tanpa SQL manual. Dipakai dari halaman **Pendaftar** per kelas (Kelola Kelas → "Lihat daftar pendaftar").

- **Daftarkan Siswa Manual:** Admin mencari siswa lewat nama/email (hanya role Student berstatus `active`), lalu mengisi: subtes (khusus kelas paket, 1–3 dari pool `kelas_subtes`, aturan sama dengan checkout), mentor tatap muka (khusus kelas offline — kandidat sama dengan checkout: mentor `active`, `bisa_offline`, mengampu mapel kelas; lokasi siswa **opsional**, hanya untuk mengurutkan jarak), **metode pembayaran** (transfer / tunai / Mayar di luar website / beasiswa / lainnya — wajib), **nominal dibayar** (opsional, informasi saja), dan **alasan/catatan** (wajib, min. 10 karakter).
- Hasilnya `Enrollment` berstatus `lunas` dengan `sumber = 'manual'`, `EnrollmentSubtes`, `SesiKelas` 1..`kelas.jumlah_sesi`, dan satu baris `EnrollmentManualLog` — dibuat dalam **satu transaksi** (fungsi DB `daftar_siswa_manual`); gagal satu langkah = tidak ada yang tersimpan. Siswa menerima notifikasi "Kamu telah didaftarkan ke kelas X oleh Admin"; mentor kelas menerima notifikasi siswa baru seperti checkout.
- **Notifikasi Mentor "siswa baru" (checkout maupun pendaftaran manual, termasuk mentor tatap muka):** tiga saluran. (1) Di dalam web: lonceng, tanpa nama siswa. (2) Email (Resend): subjek "Ada siswa baru di kelas [nama kelas]", memuat nama siswa, kelas, jadwal (bila ada), tautan ke web; tanpa nomor/email siswa; dilewati bila Mentor mematikan Notifikasi Email. (3) WhatsApp (Fonnte, bendera `WA_NOTIF_ENABLED` mati secara bawaan): hanya nama kelas, tanpa data siswa; hanya untuk Mentor yang menyalakan saklar di Pengaturan (`notif_wa_setuju`) dan bernomor WA valid; maksimal 50 pesan/hari (`WA_NOTIF_BATAS_HARIAN`); satu kejadian + satu penerima = paling banyak satu WhatsApp (`notifikasi_wa_log`). Email dan WhatsApp dijalankan setelah respons webhook/pendaftaran dan tidak pernah menggagalkannya.
- Daftar Pendaftar dan "Kelas Diikuti" (Manajemen Siswa) menampilkan badge **"Manual"** untuk enrollment `sumber = 'manual'`.
- **Ubah mentor tatap muka** (kelas offline, enrollment `lunas`): Admin memilih mentor baru (kriteria sama dengan di atas) + alasan wajib; `enrollments.mentor_offline_id` diubah dan dicatat di `EnrollmentManualLog` (`aksi = 'tugaskan_mentor'`, snapshot mentor lama/baru) dalam satu transaksi (`ubah_mentor_offline_manual`). Mentor baru langsung mendapat akses "offline" ke siswa itu (Kelas Saya, presensi); sesi yang sudah ditandai mentor lama tetap tercatat atas namanya.
- Mentor kelas **online** (`kelas_mentor`, `kelas_subtes_mentor`, `kelas.mentor_id`) tetap diatur lewat form Kelola Kelas yang sudah ada — tidak ada UI kedua.
- **Pendaftaran ditolak (tidak ada yang tersimpan) bila:** siswa sudah punya enrollment di kelas itu; kelas penuh; siswa masih punya **checkout yang menunggu bayar** untuk kelas yang sama dan link pembayarannya belum kedaluwarsa (`payments.status = 'menunggu'`, `dibuat_pada` < 24 jam / `PAYMENT_EXPIRY_HOURS` — `payments` tidak punya kolom kedaluwarsa, jadi batasnya dihitung dari `dibuat_pada`); mentor tatap muka yang dipilih adalah **akun siswa itu sendiri** (akun multi-role Student + Mentor); atau formulir yang sama (`request_id`) sudah dipakai untuk siswa/kelas lain. Untuk checkout menunggu, Admin menunggu link kedaluwarsa atau membatalkan pembayaran itu dulu (tutup link di dashboard Mayar lalu cek ulang pembayaran Admin — belum ada tombol di UI). `payments` hanya **dibaca**, tidak pernah diubah oleh fitur ini.
- Panjang alasan dihitung **per karakter** (code point), sama di form, API, dan CHECK database — emoji dihitung satu karakter.
- Snapshot `EnrollmentManualLog` **tidak menyimpan lokasi siswa** (privasi anak: log ini permanen, bertahan walau akun dihapus).
- Aturan wajib: lihat **BR-36**.
- *Catatan terbuka — dampak ke Honor & pendapatan:* Honor Mentor (`getHonorBulanIni`, 7.5.3) dan chart Sales (Analytics) menghitung **semua** enrollment `lunas` × `kelas.harga` tanpa membedakan `sumber`, jadi pendaftaran manual **ikut terhitung** pada bulan `tanggal_daftar`-nya (= waktu Admin mendaftarkan, bukan waktu siswa membayar). Akibatnya: (1) pendaftaran `beasiswa` / nominal lebih kecil dari harga tetap dihitung sebagai pendapatan & dasar honor penuh — `nominal_dibayar` belum dipakai di rumus mana pun; (2) Sales juga sudah mengabaikan diskon/promo checkout sejak awal (bukan hal baru); (3) Honor hanya membaca `kelas.mentor_id`, sehingga mentor kedua (`kelas_mentor`) dan mentor offline tidak mendapat honor di sistem untuk enrollment mana pun. Riwayat Transaksi tidak menampilkan pendaftaran manual (tidak ada baris `payments`) — ini disengaja. Rumus belum diubah; perlu keputusan bisnis: apakah honor/pendapatan memakai `nominal_dibayar` untuk `sumber = 'manual'`, mengecualikan `beasiswa`, atau tetap memakai `kelas.harga`. *Pembaruan Oktober 2026:* kolom `Enrollment.diskon_dari_mentor` (default `false`) kini ada — `true` = dasar honor memakai harga yang benar-benar dibayar (`nominal_dibayar`, atau `payments.jumlah` untuk checkout); dipakai `scripts/laporan-honor-v2.ts`, belum dipakai `getHonorBulanIni`. Form Pendaftaran Manual belum punya centangnya (Tahap B).

---

### 7.5.x Hapus Akun (anonimisasi, dijalankan Admin)

Siswa/mentor hanya mengirim permintaan (Pengaturan > Hapus Akun). Admin menjalankannya dari Supabase SQL Editor (`db/hapus_akun_anonimkan.sql`); baris `users` tidak dihapus.

1. Pratinjau: `SELECT akun_hapus_pratinjau('<id>');` (catat email dan berkas foto).
2. Cek penghalang: kelas aktif, honor belum dibayar, tagihan menunggu, refund berjalan, penukaran berjalan, Admin terakhir, saldo poin.
3. Eksekusi: `SELECT akun_hapus_eksekusi('<id>');` (tambah `, true` bila poin disetujui hangus).
4. Nonaktifkan login: Supabase > Authentication > Users > hapus pengguna dengan email lama (bila ada); hapus berkas foto di Storage.

Data pribadi dihapus atau dianonimkan; pembayaran, refund, pendaftaran, sesi, akses latihan, dan poin milik pihak lain dipertahankan. Tabel `users` bertambah `dianonimkan_pada`; jejaknya di `akun_hapus_log` (tanpa data pribadi).

### 7.5.y Sinkron Data Siswa ke Google Sheets

Vercel Cron `0 2 * * *` (09.00 WIB) memanggil `GET /api/cron/sinkron-sheets` (`Authorization: Bearer CRON_SECRET`). Hanya tab **Aktif**, **Pembeli Latihan** (spreadsheet `SHEETS_ID_SISWA`), **Belum Bayar**, **Belum Lengkap** (`SHEETS_ID_LEADS`) yang ditimpa; tab lain milik tim tidak disentuh. Env lain: `GOOGLE_SERVICE_ACCOUNT_JSON`; kedua spreadsheet dibagikan (Editor) ke email service account.

- Aktif: enrollment lunas disertai pembayaran kelas berhasil, atau didaftarkan manual oleh Admin; bukan yang keluar karena refund.
- Pembeli Latihan: pembayaran Paket Latihan berhasil, tidak masuk Aktif.
- Belum Bayar: peran siswa, tanpa pembayaran berhasil apa pun.
- Belum Lengkap: tanpa satu pun baris `user_roles`.
- Dikecualikan: admin, mentor (aktif/pending), email `@example.com`, akun dianonimkan. Lead tanpa akun tidak ikut.
- Respons dan log juga memuat jumlah akun yang hanya membeli tryout serta akun dengan pembayaran kelas berhasil tanpa enrollment.

## 7.6 Sistem Tryout (Free & Premium)


Tryout Gratis (soal terbatas, funnel akuisisi) dan Tryout Premium (bank soal lengkap, model kuota per paket) untuk TKA & SNBT di Fase 1; Jalur Mandiri per PTN di Fase 3.

**Tidak ada review manual mentor terhadap hasil pengerjaan siswa** — soal Tryout bersifat objektif (auto-scoring), begitu siswa submit, **skor dan pembahasan langsung tersedia otomatis**: skor dihitung backend (server-side, real-time saat submit), pembahasan diambil dari field yang sudah tersimpan di database bersamaan dengan soalnya (bukan ditulis manual per siswa). Yang direview mentor itu **soal-nya sebelum dipakai siswa** (lihat 7.7 revisi), bukan hasil kerjaan siswa satu-satu.

### 7.6.1 Halaman Pengerjaan Tryout — Requirement UI Baru

**Timer Pengerjaan:**
- FR-T1: Waktu pengerjaan ditampilkan permanen (mis. di header/pojok layar), hitung mundur (countdown) sesuai durasi resmi ujian yang disimulasikan — bukan hitung maju.
- FR-T2: Timer dihitung **server-side** sebagai source of truth (BR terkait di Bagian 8/11) — tampilan di client hanya mengikuti/sinkron ke server, tidak bisa dimanipulasi lewat devtools/refresh.
- FR-T3: Saat waktu tersisa mendekati habis (mis. 5 menit terakhir), timer berubah warna (mis. jadi merah) sebagai peringatan visual — tanpa mengganggu konsentrasi siswa secara berlebihan (selaras prinsip kehati-hatian gamifikasi di Bagian 10).
- FR-T4: Waktu habis → sistem otomatis submit jawaban yang sudah terisi (tidak hilang), sesuai jawaban terakhir yang tersimpan.

**Navigator Soal (Nomor Soal Terjawab/Belum):**
- FR-T5: Tersedia panel/grid navigasi nomor soal — **kotak-kotak bernomor** (1, 2, 3, ... N) mengikuti pola umum halaman ujian, biasanya ditempatkan di sidebar (desktop) atau panel yang bisa dibuka (mobile).
- FR-T6: **Perbedaan visual wajib jelas antara status soal**, minimal 2 status berbeda:
  - **Sudah dikerjakan** — kotak terisi warna solid (mis. biru brand primer, sesuai Design System Bagian 12)
  - **Belum dikerjakan** — kotak outline/kosong (background putih/abu muda, border saja)
  - *(Opsional, jika tim ingin lebih detail)* status ketiga: **Soal aktif/sedang dibuka** — kotak dengan highlight berbeda (mis. border tebal) dari dua status di atas.
- FR-T7: Klik kotak nomor soal → langsung lompat ke soal tersebut (navigasi bebas, tidak harus berurutan) — pola standar aplikasi ujian yang sudah familiar bagi siswa (CBT UTBK, dsb).
- FR-T8: Status navigator wajib real-time — begitu siswa memilih jawaban, kotak nomor soal terkait langsung berubah status dari "belum" ke "sudah" tanpa perlu reload halaman.

**Acceptance Criteria tambahan:**
- Timer dan navigator soal wajib tetap terlihat/dapat diakses sepanjang sesi tryout berlangsung (sticky/fixed position), tidak hilang saat scroll.
- Jika koneksi terputus di tengah pengerjaan, progres jawaban (termasuk status navigator) harus tetap tersimpan di server dan bisa dilanjutkan begitu koneksi pulih, tanpa kehilangan waktu tersisa (timer tetap berjalan di server selama terputus, sesuai FR-T2).
- FR-T9 (baru): Setelah submit, halaman hasil tryout langsung tampil (tanpa status "menunggu review") — skor + pembahasan per soal ditampilkan otomatis dari data yang sudah tersimpan.

---

## 7.7 AI Pembuat Soal & Materi — **DIPERCEPAT ke Fase 1 (dari Fase 3), scope diperluas mencakup Materi**

AI menghasilkan **soal** (3 tingkat kesulitan Mudah/Sedang/HOTS, dengan jawaban, pembahasan, konsep, estimasi waktu) **dan materi belajar** (rangkuman/penjelasan topik). Orisinalitas wajib (redaksi baru, bukan salinan). Versioning untuk variasi soal antar percobaan. **Wajib human review** sebelum status `Published` — tidak ada soal/materi AI tayang tanpa approval Mentor/Admin, baik itu dipicu oleh Mentor maupun Admin (BR-31).

Mentor **juga bisa upload materi manual sendiri** (bukan cuma AI) — **materi** manual dari mentor yang sudah di-approve langsung `published` tanpa gerbang review tambahan (beda dari konten AI, lihat 7.5.1).

**DIREVISI (Oktober 2026) — Soal manual mentor TIDAK lagi langsung terbit.** Soal manual dibuat di **Studio Soal SNBT** dan wajib lolos **tinjau sejawat** sebelum terbit (BR-37). Ringkasan Tahap 1 (desain lengkap: `docs/design/studio-soal-snbt-tahap1.md`):
- **Cakupan:** subtes SNBT saja (kategori `tps`/`literasi`: PU, PPU, PBM, PK, Literasi B. Indonesia, Literasi B. Inggris, Penalaran Matematika). Tanpa poin, tanpa impor file, tanpa AI, tanpa halaman siswa (Tahap 2+).
- **Tiga tipe soal (panduan SNPMB):** `pilihan_ganda` (5 opsi A–E, satu kunci); `majemuk_kompleks` (2–6 pernyataan, dua kolom jawaban berlabel bebas mis. Benar/Salah, kunci per baris); `isian` (1–5 rumpang, tiap rumpang ≥ 1 jawaban diterima, jenis teks atau angka). Satu paket boleh mencampur ketiganya.
- **Wajib:** tingkat kesulitan (mudah/sedang/hots), pembahasan. `level_kognitif` (1/2/3, TKA) opsional dan belum tampil di UI.
- **Stimulus** (bacaan/tabel; gambar menyusul) dipakai banyak soal; atribusi sumber **wajib** untuk stimulus ("Buatan sendiri" atau nama sumber, BR-18), opsional untuk soal. Satu penulis per stimulus; stimulus + soalnya ditinjau sebagai satu kesatuan.
- **Bank & paket:** soal disimpan di bank per subtes; **paket** (judul, deskripsi, durasi opsional) menyusun soal terbit secara berurutan dan bisa memakai ulang soal siapa pun di subtes itu. Paket tidak ditinjau ulang — hanya bisa terbit bila semua soalnya terbit.
- **Penugasan (PR 3a):** Admin menugaskan mentor ke subtes di halaman "Penugasan Studio Soal" (satu mentor boleh banyak subtes, satu subtes banyak mentor; peringatan bila < 2 mentor). Mentor melihat subtes yang ditugaskan & daftar soalnya di menu "Studio Soal" (form pembuat soal menyusul, PR 3b).
- **Versi:** soal/stimulus/paket terbit tidak diedit di tempat; edit = versi baru (hanya penulis), versi lama tetap dipakai sampai versi baru lolos tinjau. Bila penulis nonaktif, Admin menugaskan ulang penulis (kebutuhan, belum ada UI).
- **Penilaian (dipakai Tahap 2):** benar hanya bila semua bagian benar (majemuk: semua baris; isian: semua rumpang). Isian teks dicocokkan tanpa beda huruf besar-kecil & spasi; isian angka dicocokkan nilainya (koma/titik desimal, `.5`, pecahan eksak setara; pemisah ribuan tidak didukung).
- Tabel lama `soal_ai`/`materi` dan alur review AI di bawah **tidak berubah**.

**Halaman Review Konten (menu sidebar Mentor: "Materi & Latihan Soal"):**
- Menampilkan antrian gabungan: Materi AI (status `draft`) + Soal AI (status `draft`) yang relevan dengan Subtes yang Diampu mentor tersebut.
- Aksi per item: **Setujui** (→ `published`) atau **Tolak** (→ `ditolak`, dengan catatan alasan opsional).
- Mentor **tidak** melakukan review terhadap hasil pengerjaan tryout siswa di halaman ini — itu di luar scope, karena tryout auto-scoring (lihat 7.6).
- **(Studio Soal, menyusul)** halaman ini mendapat tab tambahan untuk antrean tinjau Studio Soal dengan pratinjau lengkap (stimulus, opsi/pernyataan/rumpang, kunci, pembahasan) dan **alasan tolak wajib** (min. 10 karakter). Tab Materi AI / Soal AI tetap seperti di atas.

---

## 7.8 Riwayat Tryout

Seluruh percobaan tersimpan permanen (immutable setelah submit). Siswa dapat unduh hasil sebagai PDF.

---

## 7.9 Brand Identity — Maskot Penguin

Diimplementasikan konsisten di: Empty state, Loading, Achievement/Badge, **AI Mentor (wajah AI)**, Error page, Reminder, Dashboard, **Onboarding (sudah diimplementasikan — maskot muncul di setiap langkah "Isi Dulu Yups...")**, Congratulations. Maskot memperkuat momen emosional tanpa mengganggu fungsi (tidak menutupi CTA, tidak berlebihan saat konteks serius seperti mengerjakan tryout berwaktu).

---

# BAGIAN 8 — BUSINESS RULES

### Umum
- **BR-1**: Seluruh role wajib login; tidak ada akses konten berbayar tanpa autentikasi.
- **BR-2 (DIREVISI)**: Akun Mentor dibuat via **self-register** (jalur publik, alur Bagian 7.0.2), tapi baru **aktif dan bisa digunakan setelah mendapat approval Admin**. Mentor menerima notifikasi approval via email atau WhatsApp.
- **BR-3**: Akun Admin **hanya** dibuat lewat undangan/approval Admin lain, tidak lewat form publik.
- **BR-15 (direvisi September 2026 — DITUNDA KE FASE 2)**: Verifikasi akun (email/WA) **tidak diaktifkan di Fase 1**. Akun langsung berstatus `Verified` otomatis saat dibuat. Akun boleh langsung melakukan transaksi Payment tanpa syarat verifikasi tambahan selama Fase 1. Infrastruktur (`verification_tokens`, field `status_verifikasi_akun`) tetap dipertahankan di skema untuk diaktifkan kembali di Fase 2. *(Desember 2026: verifikasi email bisa dinyalakan lewat saklar — lihat "Pengaman pendaftaran" di Bagian 7.0.3. Saklar mati = perilaku di atas.)*
- **BR-27 (baru, September 2026)**: Akun Mentor dengan `UserRole.status = Pending` **tetap bisa login** ke Dashboard Mentor (tidak diblokir) — tapi seluruh antarmuka wajib menampilkan label **"On Review"** yang jelas, dan fitur mengajar (kelola Kelas, lihat/terima Siswa Binaan, menerima assignment kelas baru dari Admin) **wajib dikunci** sampai status berubah jadi `Active`. Ini beda dari BR-2 (approval tetap wajib) — yang berubah cuma akses login-nya, bukan levelnya.
- **BR-26 (baru)**: Satu akun (satu `user_id`) dapat memegang lebih dari satu role aktif sekaligus (mis. Student + Mentor). Siswa yang sudah berstatus `mahasiswa` dapat mengajukan role Mentor **dari dalam akun existing** (bukan daftar ulang) — pengajuan ini tetap wajib melalui proses approval Admin yang sama seperti Mentor baru (BR-2), tidak ada jalur otomatis-aktif. Sebelum disetujui, role tambahan berstatus `Pending` dan tidak mengubah pengalaman role yang sudah aktif.

### Assessment & Prediksi
- **BR-4**: Setiap hasil Assessment (Keketatan maupun Peluang) wajib menampilkan disclaimer estimasi + tahun data, permanen di setiap tab jalur.
- **BR-5 (direvisi)**: Data input assessment rahasia — hanya terlihat siswa ybs, mentor pembimbing, Admin. **Untuk assessment anonim (belum login, Bagian 7.4.1b)**: hasil hanya bisa diakses lewat trial ID yang sama (cookie di browser yang sama) sampai ditautkan ke akun setelah login — tidak ada cara pihak lain mengakses hasil assessment anonim orang lain.
- **BR-16 (DIREVISI)**: Nama sekolah siswa disimpan sebagai **teks bebas** (`users.nama_sekolah`), bukan lagi relasi ke tabel `Sekolah` terstruktur — terlalu banyak sekolah di Indonesia untuk dipopulate satu-satu. **Konsekuensi**: data akreditasi/kuota sekolah tidak lagi otomatis tersedia (fitur ini dihapus dari scope, sebelumnya toh tidak pernah benar-benar dipakai di rumus Keketatan/Peluang manapun). Yang tetap wajib terstruktur (bukan teks bebas) adalah **Provinsi** (`users.provinsi_id`, dropdown ~34 provinsi) — karena ini dasar validasi BR-28.
- **BR-28 (DIREVISI — aturan resmi Kemendikbudristek SNBP 2026)**: Siswa hanya boleh memilih **maksimal 2 program studi** untuk SNBP (bukan 4). Kalau memilih 2, **minimal satu wajib berada di PTN dengan provinsi yang sama dengan `users.provinsi_id` milik siswa** (diisi langsung saat onboarding/Profil, BUKAN lagi diturunkan dari sekolah→kota→provinsi). Ini aturan eksternal resmi (bukan keputusan bisnis Dimentoring) — sistem wajib menegakkan ini secara otomatis, dan **PRD/desain harus di-update ulang setiap kali SNPMB mengubah aturan** di tahun-tahun berikutnya (jangan asumsikan aturan ini permanen selamanya).
- **BR-29 (baru)**: Assessment dapat diakses tanpa login, dibatasi **2 kali lihat hasil lengkap per trial ID (cookie)**, lintas jalur digabung (bukan 2x per jalur). Submit ke-3 dan seterusnya tetap bisa mengisi form, tapi hasil digembok di balik Login/Register. Assessment anonim yang belum ditautkan ke akun manapun **tidak dianggap sebagai lead resmi** untuk keperluan Analytics/CRM sampai benar-benar ditautkan ke user_id via login. *(Diperjelas Oktober 2026: pengecualiannya hanya baris `leads` — pengunjung yang sendiri mengirim nomor WA dengan persetujuan eksplisit, BR-38. Assessment anonim tanpa nomor tetap bukan lead.)* Batas yang sama berlaku saat halaman hasil dibuka langsung lewat URL oleh tamu.
- **BR-30 (baru — dipercepat dari Fase 3 ke Fase 1)**: Section "Note" di Hasil Assessment digenerate AI (Gemini API, free tier). Prompt yang dikirim ke Gemini **wajib anonim total** — hanya data numerik/kategorikal (nilai, label, nama jurusan), tidak pernah nama/email/WA siswa. Tidak boleh memberi kepastian palsu soal kelulusan (pola sama dengan BR-21 AI Mentor). Kegagalan API tidak boleh menggagalkan render halaman hasil secara keseluruhan (wajib ada fallback teks statis).
- **BR-31 (baru — dipercepat dari Fase 3 ke Fase 1)**: Materi dan Soal yang di-generate AI **wajib direview Mentor/Admin sebelum status `published`** — tidak ada jalur otomatis-tayang untuk konten AI, siapa pun yang memicu generate-nya (termasuk Mentor sendiri). Materi/Soal yang **diupload manual** oleh Mentor yang sudah `Active` (approved) **langsung `published`** tanpa gerbang review tambahan — aturan review cuma berlaku untuk konten bersumber AI, bukan konten buatan manusia yang sudah tepercaya. Hasil pengerjaan Tryout siswa **tidak melalui review manual mentor** — auto-scoring dan pembahasan otomatis tersedia begitu siswa submit (FR-T9).
- **BR-33 (baru — keputusan bisnis sadar, bukan celah teknis)**: Akses siswa ke Materi Kelas **berlaku seumur hidup** setelah pembayaran sukses (`enrollments.status_pembayaran='lunas'`) — **tidak ada mekanisme kedaluwarsa/pencabutan akses**, baik berdasarkan waktu maupun musim ujian. Guard di halaman Kelas cukup cek status `lunas`, **TIDAK BOLEH** ditambahkan logic pengecekan tanggal/periode kapan pun di masa depan tanpa persetujuan eksplisit ulang — ini konsisten dengan positioning "Bertumbuh Bersama, dimentoring sampai berhasil".

### Kelas & Tryout
- **BR-6**: Akses kelas/tryout premium hanya terbuka setelah status Payment "berhasil" terkonfirmasi via webhook.
- **BR-7**: Mentor hanya mengelola kelas & siswa yang di-assign eksplisit oleh Admin, sesuai Subtes yang Diampu yang didaftarkan saat onboarding.
- **BR-8**: Tryout Jalur Mandiri wajib terikat satu PTN spesifik.
- **BR-9**: Hasil tryout final bersifat immutable, kecuali koreksi teknis Admin dengan log audit penuh.

### Referral & Gamifikasi
- **BR-10**: Reward referral hanya cair setelah Payment referee terkonfirmasi sukses.
- **BR-11**: Sistem wajib mendeteksi & mencegah self-referral (device/nomor HP/email sama antara referrer-referee).
- **BR-12**: Leaderboard (referral maupun tryout) default nama panggilan/alias; nama asli hanya opt-in.
- **BR-13**: Anggaran reward gamifikasi per periode wajib punya batas atas (cap) yang dikonfigurasi Admin.
- **BR-14**: Siswa dapat opt-out dari leaderboard publik kapan saja tanpa kehilangan skor/badge pribadi.

### AI Pembuat Soal
- **BR-17**: Soal AI tidak dapat tayang ke siswa tanpa approval eksplisit Mentor/Admin.
- **BR-18**: Soal AI dilarang mereplikasi teks sumber berhak cipta; hanya menyimpan referensi konsep.
- **BR-37 (baru, Oktober 2026)**: Soal manual Studio Soal (7.7 revisi) **wajib tinjau sejawat** sebelum terbit. Peninjau = Mentor berstatus Active yang **ditugaskan Admin** ke subtes itu (`studio_soal_penugasan`, `subtes_id` persis — bukan `mapel_dasar`), dan **bukan penulis** soal/stimulus tersebut. *Revisi 25 Oktober 2026 (K2):* hak menulis & meninjau soal dipisah dari profil mengajar (`mentor_subtes_diampu`, diisi mentor sendiri dan dipakai fitur lain); hanya Admin yang menugaskan/mencabut, tercatat di `StudioSoalPenugasanLog`, tanpa seleksi otomatis. Mencabut penugasan tidak menghapus atau mengubah status soal yang sudah ditulis. **Admin hanya boleh mempublikasikan** bila tidak ada satu pun Mentor eligible selain penulis (dihitung saat aksi), dengan alasan min. 10 karakter, tercatat di `SoalTinjauanLog`. Admin boleh menolak kapan saja. **Alasan tolak wajib** (min. 10 karakter, dihitung per karakter). Perubahan status hanya lewat fungsi database `studio_soal_*` (bukan UPDATE langsung); isi yang sudah diajukan/terbit terkunci.
  - *Pengecualian terbatas (Admin, unggah soal "Buatan Sendiri"):* Admin dapat mengunggah soal teks + rumus lewat Word (.docx, jalur utama; format `#BACAAN`/`#SOAL`) atau CSV (lanjutan), maks. 300 soal per unggahan, tersimpan sebagai **draf** (`sumber = 'buatan_sendiri'`, penulis = Admin, tanpa syarat penugasan mentor), lalu **menerbitkan sendiri** (maks. 200 id per panggilan) tanpa tinjau sejawat. `sumber_rujukan` bawaan "Buatan Sendiri" bila kosong. Setiap penerbitan dicatat di `soal_tinjauan_log` (aksi `terbit_admin_buatan_sendiri`, peran admin) dan terikat ke batch unggahan. Satu-satunya jalur tanpa tinjau sejawat; soal mentor tetap wajib tinjau. Berkas Word yang memuat persamaan Word (Equation) atau gambar ditolak (rumus ditulis sebagai `\( ... \)`). Belum didukung: gambar, persamaan Word, majemuk kompleks, XLSX, PDF. Skema: `db/add_impor_soal.sql`.

### Payment
- **BR-19**: Perubahan status pembayaran hanya dari payment gateway (webhook) atau override manual Admin dengan log audit.
- **BR-20**: Kebijakan refund ditetapkan terpisah Admin; sistem menyediakan status "Refunded" dengan field alasan.
- **BR-36 (baru, Oktober 2026)**: Pendaftaran manual oleh Admin (7.5.10) adalah override manual BR-19 dan **wajib** tercatat di `EnrollmentManualLog` dengan alasan (min. 10 karakter) dan metode pembayaran. Pendaftaran manual **tidak membuat baris `Payment`**, sehingga **tidak** memakai/menambah pemakaian kode promo, **tidak** memberi poin, dan **tidak** mencairkan reward referral (BR-10/BR-11 tetap hanya dari pembayaran gateway). **Tidak ada override kapasitas** — kelas penuh (enrollment `lunas` ≥ `kapasitas`) ditolak; siswa yang sudah punya enrollment di kelas yang sama ditolak; siswa yang masih punya checkout menunggu bayar (link belum kedaluwarsa) untuk kelas yang sama ditolak, supaya tidak terjadi pembayaran ganda yang menimpa pendaftaran manual. Mentor tatap muka **tidak boleh** akun siswa itu sendiri. Penggantian mentor tatap muka wajib alasan dan tercatat di log yang sama. Log tidak boleh menyimpan lokasi siswa.
- **BR-32 (baru, September 2026)**: Tabel `PaymentSubtesPilihan` (Bagian 13) tidak boleh dihapus, direname, atau diubah strukturnya lewat migration apa pun tanpa review manual eksplisit — tabel ini adalah dependency aktif alur checkout online. Migration yang menyentuh skema Payment wajib direview manual sebelum merge/deploy, sesuai aturan proyek di `CLAUDE.md`.

### Kelas Offline & Absensi
- **BR-34 (baru, September 2026; direvisi Oktober 2026)**: Absensi sesi kelas wajib konfirmasi dua arah (mentor checklist + siswa konfirmasi/sangkal, lihat 7.5.5). Siswa diberi waktu **24 jam** sejak penandaan mentor untuk menjawab; **klaim mentor yang tidak direspons siswa selama 24 jam dianggap terkonfirmasi** (terkonfirmasi otomatis), dan sesudahnya siswa tidak bisa lagi menjawab lewat aplikasi. Sesi yang disangkal siswa wajib masuk antrian review Admin, tidak otomatis dianggap tidak sah maupun sah; setiap keputusan Admin wajib tercatat di log audit (alasan wajib untuk pembatalan). Untuk honor, sesi masuk periode berdasarkan **waktu terkonfirmasi** (bukan waktu ditandai mentor); honor dibayar tanggal 23–28 tiap bulan dengan cut-off tanggal 22 pukul 23:59 WIB (fitur pembayaran honor dikerjakan di tahap terpisah). **Fondasi data (Oktober 2026, Tahap A — `db/add_honor_fondasi.sql`):** penanda honor dibayar (`SesiKelas.dibayar_pada`/`dibayar_batch`) dan tanggal keluar pendaftaran (`Enrollment.tanggal_keluar`/`alasan_keluar`, plus `diskon_dari_mentor`) **kini ada di database, tetapi UI/API Admin untuk mengisinya BELUM dibangun** (Tahap B). Sementara itu penanda dibayar diisi lewat `tandai-dibayar.sql` yang dihasilkan `scripts/laporan-honor-v2.ts` dan dijalankan Admin di SQL Editor **setelah** transfer; kolom keluar & diskon diisi manual lewat SQL Editor. Honor satu sesi tidak boleh ditandai dibayar dua kali: penandaan hanya mengisi baris yang `dibayar_pada IS NULL`.
- **BR-35 (baru, September 2026)**: Jumlah sesi per kelas (`kelas.jumlah_sesi`) bersifat konfigurasi per kelas/campaign oleh Admin, bukan konstanta tetap di kode — default 10 (online) / 8 (offline) hanya nilai awal saat kelas dibuat.

### AI Mentor
- **BR-21**: AI Mentor tidak memberi kepastian hasil seleksi atau menggantikan keputusan mentor manusia untuk hal berisiko tinggi — wajib eskalasi.
- **BR-22**: Indikasi distress psikologis berat dalam percakapan AI Mentor wajib memicu notifikasi ke Admin/Mentor terkait.

### Data & Privasi
- **BR-23**: Standar perlindungan data anak (mayoritas Student < 18 tahun): data minimal, tidak ada pemasaran manipulatif, visibilitas orang tua/wali direkomendasikan didiskusikan dengan tim legal (UU PDP).
- **BR-24**: Status "Mahasiswa/Alumni" mengubah fitur yang tampil otomatis begitu diverifikasi Admin (Fase 1) atau berbasis data self-report/tryout (Fase 2+).
- **BR-25**: Data lokasi (sekolah, kota, provinsi) untuk leaderboard granular dikumpulkan dengan consent eksplisit saat onboarding; siswa dapat memilih tidak membagikan (konsekuensi: tidak muncul di ranking granular).
- **BR-38 (baru, Oktober 2026 — Lead Capture, 7.4.6)**: Nomor WhatsApp pengunjung hanya boleh disimpan ke `leads` kalau pengunjung **sendiri** mengisinya dan mencentang persetujuan eksplisit (checkbox tidak boleh tercentang dari awal); `consent_wa` wajib `true`, `consent_versi` diambil dari konstanta server (bukan dari klien), dan `consent_at` dicatat. Hasil Assessment **tidak boleh dikunci** di balik pengisian nomor. Atribusi UTM bersifat first-touch: dibaca dari cookie `dm_attr` di server, tidak dari body request, dan data atribusi/persetujuan dari kiriman pertama tidak boleh ditimpa kiriman berikutnya. Tabel `leads` hanya diakses lewat server (RLS tanpa policy); hanya Admin aktif (dicek dari `user_roles` di DB) yang boleh melihat, mengubah status/catatan, dan meng-export; setiap perubahan status tercatat di `lead_status_log`. Export wajib aman dari CSV/formula injection. Teks persetujuan sudah final **v1** (`CONSENT_VERSI = "v1"`, sumber: `docs/legal/kebijakan-privasi-v1.md`, berlaku 23 Oktober 2026); baris `leads` lama dengan `consent_versi = 'v1-draf'` tetap apa adanya dan tidak diubah. Kebijakan Privasi `/kebijakan#privasi` kini v2 (teks persetujuan tetap v1), bisa dibuka tanpa login, dan ditautkan dari kartu WhatsApp dan halaman `/daftar`. **Bendera fitur:** kartu WhatsApp dan `POST /api/leads` hanya aktif kalau env `NEXT_PUBLIC_LEAD_CAPTURE_ENABLED` bernilai persis `"true"` (fail-closed; dicek di server — bendera mati = kartu tidak dirender dan API menolak 403). Halaman Admin `/leads` dan export **tetap aktif** walau bendera mati, supaya data yang sudah masuk tetap bisa dilihat.

---

# BAGIAN 9 — USER FLOWS

## 9.1 Flow: Register & Onboarding — Jalur Siswa
```
Landing Page → klik "Daftar" / "Coba AI Prediksi PTN"
   │
   ▼
Langkah 1: "Kamu mau daftar sebagai apa?" → pilih "Siswa"
   │
   ▼
Langkah 2: Sekarang kamu kelas berapa → pilih 10/11/12/Gap Year
   │
   ▼
Langkah 3: Mapel apa yang paling sulit → checklist multi-select
   │
   ▼
Langkah 4: Tulis nomor WhatsApp kamu
   │
   ▼
Langkah Terakhir: Email, Nama Lengkap, Password, Kode Referral (Opsional) → submit
   │
   ▼
Link verifikasi terkirim ke WA (fallback email)
   │
   ▼
User klik link → akun "Verified" → redirect ke Dashboard Student
   │
   ▼
Prompt: "Coba Assessment Prediksi PTN sekarang?"
```

## 9.2 Flow: Register & Onboarding — Jalur Mentor
```
Landing Page → klik "Daftar"
   │
   ▼
Langkah 1: pilih "Mentor"
   │
   ▼
Langkah 2: Kamu kuliah di PTN mana → pilih PTN
   │
   ▼
Langkah 3: Semester berapa dan jurusan apa → input
   │
   ▼
Langkah 4: Subtes apa yang mau kamu ampu → checklist multi-select
   │
   ▼
Langkah 5: Tulis nomor WhatsApp kamu
   │
   ▼
Langkah Terakhir: Email, Nama Lengkap, Password, Kode Referral (Opsional) → submit
   │
   ▼
Akun berstatus "Pending" (belum bisa login penuh)
   │
   ▼
Link verifikasi terkirim ke WA (fallback email) → user klik → email/WA terverifikasi
   │
   ▼
Admin menerima notifikasi pendaftaran mentor baru → review data (PTN, semester, jurusan, subtes)
   │
   ▼
Admin approve → status "Approved" → notifikasi ke mentor via email/WA
   │
   ▼
Admin assign mentor ke kelas/subtes yang relevan
   │
   ▼
Mentor login penuh ke Dashboard Mentor
```

## 9.3 Flow: Login Lintas Role (Shared Page) — DIREVISI September 2026
```
User buka satu halaman Login (sama untuk Student/Mentor/Admin)
   │
   ▼
Isi Email/Username + Password → submit (atau "Login dengan Google")
   │
   ▼
Backend validasi kredensial → ambil role dari database (bukan input user)
   │
   ▼
Redirect otomatis:
   ├── Student → /dashboard/siswa
   ├── Mentor (UserRole.status = Active)  → /dashboard/mentor (fitur mengajar penuh)
   ├── Mentor (UserRole.status = Pending) → /dashboard/mentor (mode "On Review" —
   │      fitur mengajar terkunci, tapi tetap bisa login & lengkapi profil)
   └── Admin → /dashboard/admin
```
*(Catatan: verifikasi email/WA dihapus dari alur ini untuk Fase 1 — lihat Bagian 7.0.3.)*

## 9.4 Flow: Assessment Prediksi PTN (SNBP — referensi implementasi)
```
Dashboard → menu "Assessment Prediksi PTN" → tab "SNBP" (default/aktif)
   │
   ▼
Disclaimer tampil permanen di atas form
   │
   ▼
Isi accordion "Nilai Raport" (Semester 1-5)
   │
   ▼
Isi accordion "Prestasi" (opsional)
   │
   ▼
Isi accordion "Pilihan Universitas dan Jurusan" — pilih 1 prodi (Pilihan 1, wajib), opsional tambah Pilihan 2
   │
   ▼
[Jika isi Pilihan 2] Submit → validasi backend: minimal 1 dari 2 pilihan wajib satu provinsi
dengan sekolah asal siswa (FR-3.10/BR-28) → gagal validasi = tolak submit, tampilkan pesan error
   │
   ▼
Submit (lolos validasi) → sistem ambil data Sekolah (akreditasi/kuota/ranking) otomatis dari profil siswa
   │
   ▼
Sistem hitung Keketatan (formula publik) + Peluang (personal) per pilihan
   │
   ▼
Tampilkan "Nilai Akhir" → "Hasil Prediksi" (1-2 pilihan, Keketatan + Peluang) → "Rekomendasi Jurusan" → "Rekomendasi Kelas" → "Rekomendasi Paket Tryout" → "Note"
   │
   ▼
[Jika belum bayar] → redirect ke Payment untuk akses kelas/tryout yang direkomendasikan
```

## 9.5 Flow Lain (tetap berlaku dari v2, tidak berubah)
Daftar Kelas & Payment, Mengerjakan Tryout, Penukaran Poin Gamifikasi, AI Pembuat Soal dengan Human Review, Admin Kelola Konten Beasiswa/Internship/Event — mengikuti struktur yang sudah didefinisikan di draf sebelumnya, tidak ada perubahan dari revisi desain kali ini.

---

# BAGIAN 10 — UX & STRATEGI RETENSI (Product Psychology)

| Prinsip | Penerapan | Status |
|---|---|---|
| **Commitment Effect** | Progressive profiling di Register (jawab pertanyaan ringan dulu sebelum buat akun) | ✅ Sudah diimplementasikan di desain |
| **Endowed Progress** | Progress bar di setiap langkah onboarding menunjukkan kemajuan | ✅ Sudah ada (perlu dibuat dinamis per jumlah langkah role) |
| **Goal Gradient Effect** | Progress bar menuju target belajar di Dashboard | Berlaku untuk fase berikutnya |
| **Social Proof** | Leaderboard, success story konkret | Sebagian sudah ada di Landing Page |
| **Achievement System** | Badge & level terhubung ke benefit nyata | Fase 2 |
| **Learning Streak** | Reminder dengan batas wajar, tidak guilt-tripping | Fase 2, perlu microcopy hati-hati untuk konteks ujian tinggi-stakes |
| **Study Battle (baru, ide Rio Agustus 2026)** | Belajar bareng format game multiplayer, lihat detail konsep di bawah | Fase 2, setelah bank soal Agensoal tersedia |

### Konsep "Study Battle" (Fase 2 — belum dieksekusi, didokumentasikan dulu)

Room quiz multiplayer real-time, maksimal 5 siswa per room, dirancang khusus menyasar selera Gen Z (kecepatan, kompetisi sosial, momen "flex" yang bisa di-share) — bukan sekadar kuis online biasa:

- **Alur**: Siswa buat room (pilih subtes + tingkat kesulitan + jumlah soal) → share kode/link ke WhatsApp → lobby "Ready Check" → game mulai serentak untuk semua peserta
- **Skor berbasis kecepatan**: jawaban benar lebih cepat = poin lebih besar (formula ala Kahoot), bukan cuma benar/salah biasa
- **Power-up** (didapat dari streak jawaban benar berturut-turut, ATAU dibeli pakai Poin Referral yang sudah ada — terhubung langsung ke sistem `gamifikasi_profiles` yang sudah dibangun):
  - Freeze — hentikan sementara timer lawan
  - 2x Poin — dobelkan poin untuk 1 soal
  - Peek — hilangkan 2 opsi jawaban salah
- **Leaderboard live** ditampilkan dramatis di antara soal (efek reveal)
- **Gelar personal di akhir game** (bukan cuma ranking angka) — mis. "Sultan Matematika", "Comeback King", "Speed Demon" — dirancang jadi momen yang orang mau screenshot
- **Kartu hasil siap di-share** ke Instagram Story/WhatsApp Status dengan branding Dimentoring — berpotensi jadi jalur pertumbuhan organik tambahan di luar sistem Referral yang sudah ada

**Prasyarat sebelum eksekusi**: (1) bank soal cukup banyak & variatif — bergantung ke integrasi Agensoal yang masih berjalan, (2) ini kategori teknis baru (real-time multiplayer, sinkronisasi state antar beberapa user sekaligus) — bukan pola CRUD seperti mayoritas fitur Fase 1, perlu dirancang arsitekturnya terpisah (kemungkinan perlu Supabase Realtime atau WebSocket) sebelum estimasi waktu development bisa diberikan akurat.

Catatan kehati-hatian tetap berlaku: mekanisme gamifikasi dan reminder wajib punya batas, tidak menciptakan kecemasan berlebihan bagi siswa remaja.

---

# BAGIAN 11 — NON-FUNCTIONAL REQUIREMENTS

| Kategori | Requirement |
|---|---|
| Performance | Halaman utama < 3 detik load di 4G. Tryout & leaderboard stabil saat lonjakan serentak. |
| Security | Password hashing, HTTPS, validasi server-side untuk role/timer/poin, rate-limiting login & generate kode referral. **Token verifikasi link punya masa berlaku terbatas.** |
| Scalability | Siap lonjakan musiman; leaderboard pakai caching/materialized view. |
| Availability | Uptime tinggi saat tryout serentak & periode early bird. |
| Compatibility | Mobile-first, responsive. |
| Data Privacy | Kepatuhan UU PDP, khusus data anak. |
| Maintainability | Modular, terdokumentasi — krusial karena developer tunggal (CTO). |
| Localization | Bahasa Indonesia sebagai bahasa utama. |
| Auditability | Perubahan sensitif (payment, reward, hasil tryout, approval soal AI, **approval mentor**) wajib log audit. |

---

# BAGIAN 12 — DESIGN SYSTEM / UI STYLE GUIDELINE

- **Warna primer**: biru indigo tegas (≈ `#0B1BD6`, konfirmasi hex pasti dari Figma).
- **Pola onboarding**: card putih di kanan, ilustrasi maskot + lingkaran dashed biru di kiri, headline besar bergaya tulisan tangan ("Isi Dulu Yups...", "Nah terakhir...") — pola ini konsisten di seluruh 6-11 langkah onboarding, pertahankan di seluruh alur termasuk halaman verifikasi (belum didesain, perlu dibuat menyusul pola yang sama).
- **Komponen form**: input field dengan background abu muda, label di atas field, dropdown dengan chevron icon, checklist grid 2 kolom untuk multi-select (Mapel Tersulit, Subtes Diampu).
- **Komponen baru wajib masuk design system**: Badge/Achievement card, Leaderboard row, Progress bar dinamis (jumlah segmen variabel), Referral share card, Poin/level indicator, Reward catalog card, PDF export button, Assessment result card (Keketatan + Peluang dengan kode warna merah/hijau/biru), Rekomendasi Paket Tryout card, Disclaimer banner dengan maskot (sudah ada polanya di Assessment), **Timer countdown component** (dengan varian warna normal/peringatan), **Navigator Soal grid** (kotak bernomor dengan minimal 2 varian status: terisi solid = sudah dikerjakan, outline kosong = belum dikerjakan).

### 12.2 Komponen Baru: Badge "On Review" (Mentor Pending)

Dipicu oleh BR-27 — tampil di seluruh antarmuka Mentor selama `UserRole.status = Pending`.

**Requirement fungsional untuk desain:**
- **Lokasi**: nempel di dekat nama/avatar Mentor di Navbar (pola sama seperti area akun yang sudah ada) — supaya terlihat tanpa perlu buka menu apa pun, dan konsisten di semua halaman Dashboard Mentor.
- **Visual**: badge kecil warna kuning/amber (bukan merah — ini status menunggu, bukan error/ditolak), teks "On Review" atau "Menunggu Approval".
- **Fitur yang terkunci** (Kelas Saya, Siswa Binaan, dst) tetap **terlihat di sidebar** (bukan disembunyikan total) tapi dalam kondisi disabled dengan tooltip singkat, mis. "Tersedia setelah akun disetujui Admin" — supaya Mentor tahu fitur itu ada dan menunggu, bukan bingung kenapa hilang.
- **Begitu status berubah jadi Active**: badge hilang otomatis di sesi berikutnya (atau real-time kalau arsitekturnya mendukung), fitur terbuka tanpa perlu logout/login ulang.

### 12.1 Komponen Baru: Role Switcher (belum ada preseden desain — spesifikasi awal)

Dipicu oleh fitur Upgrade Role (Bagian 7.0.6) — komponen ini **hanya muncul jika user memiliki lebih dari satu `UserRole` berstatus `Active`** (mis. Student + Mentor). Untuk user dengan satu role aktif, komponen ini tidak ditampilkan sama sekali (bukan ditampilkan tapi disabled).

**Requirement fungsional untuk desain:**
- **Lokasi**: menyatu dengan area akun/profil di header (dekat foto profil & nama, pola serupa dengan avatar+nama yang sudah ada di halaman Tryout — lihat pojok kanan atas), bukan menu tersembunyi yang sulit ditemukan.
- **Trigger**: klik pada nama/avatar user membuka dropdown/panel kecil berisi daftar role aktif (mis. "Mode Siswa", "Mode Mentor") dengan indikator jelas role mana yang sedang aktif saat ini (checkmark atau highlight).
- **Setelah memilih role lain**: redirect ke Dashboard sesuai role yang dipilih (`/dashboard/siswa` atau `/dashboard/mentor`), tanpa perlu logout/login ulang (satu sesi tetap berjalan, sesuai FR-1.12).
- **Role berstatus `Pending`** (misal pengajuan Mentor belum di-approve Admin) **tidak muncul sebagai opsi yang bisa dipilih** di switcher — cukup indikator kecil terpisah (mis. badge "Pengajuan Mentor sedang diproses") di halaman akun, bukan di dalam switcher itu sendiri, supaya switcher tetap berisi role yang benar-benar bisa langsung dipakai.
- **Analogi referensi pola**: mirip switcher workspace/akun yang umum dipakai (Slack, Google Account) — dropdown ringkas, bukan halaman terpisah.

*(Ini spesifikasi fungsional untuk memandu desain, bukan desain visual final — detail visual tetap ranah desainer/Figma, mengikuti Design System yang sudah ada.)*
- **Maskot Penguin**: konsisten di seluruh titik sesuai Bagian 7.9.
- **Konsistensi CTA**: status non-interaktif (Coming Soon/Ditutup/Terkunci/Pending) wajib disabled secara fungsional, bukan cuma visual.

---

# BAGIAN 13 — DATA MODEL (Diperluas & Direvisi)

**Harga coret kelas:** `kelas.harga_coret` (integer, opsional, > 0) adalah harga paket penuh normal sebelum potongan. Hanya tampilan pemasaran; tidak dipakai pembayaran, honor, diskon, kupon, atau laporan. Lihat `db/harga_coret_kelas.sql`.

**Klik menu (Analytics):** `klik_menu_harian(tanggal, menu_key, peran, jumlah)` adalah penghitung harian agregat klik menu siswa, navbar publik, dan tombol aksi utama. Peran hanya `siswa` atau `pengunjung` (ditentukan server; Admin/Mentor tidak dihitung). Tanpa identitas, IP, atau user agent. Disimpan permanen (`klik_menu_bersihkan()` tidak menghapus apa pun). Lihat `db/klik_menu.sql`.

**Pengunjung harian (Analytics):** `pengunjung_harian(tanggal, peran, pengunjung_unik, total_kunjungan, sebaran 1/2/3/4+)` permanen; `pengunjung_sidik_sementara` menyimpan sidik harian anonim (HMAC IP + user agent, kunci berganti tiap hari WIB) paling lama 1-2 hari. Menghormati GPC/DNT; Admin/Mentor/bot tidak dihitung. Lihat `db/pengunjung_harian.sql`.

- **User** — id, nama, email, no_wa, password_hash, **status_verifikasi_akun** (`Unverified`/`Verified` — status akun keseluruhan, terpisah dari status per-role), sub_status (Student: `calon_mahasiswa`/`mahasiswa`), sekolah_id (relasi ke `Sekolah`, khusus Student), kota_id, provinsi_id, nama_panggilan, consent_leaderboard_lokasi, opt_out_leaderboard, **mapel_tersulit** (array, khusus Student), dibuat_pada. *(Field `role` tunggal DIHAPUS dari User — digantikan `UserRole` di bawah, agar satu akun bisa memegang lebih dari satu role.)*
- **UserRole (baru)** — id, user_id, role_type (`Student`/`Mentor`/`Admin`), status (`Active`/`Pending`/`Rejected`), dibuat_pada, **sumber_pengajuan** (`register_publik`/`upgrade_dari_akun_existing`). Satu `user_id` dapat memiliki lebih dari satu baris dengan status `Active` sekaligus — dasar teknis fitur Role Switcher (FR-1.12) tanpa duplikasi akun.
- **Sekolah** — id, nama, kota_id, **akreditasi**, **kuota_snbp**, **ranking_data** (jika tersedia) — sumber data untuk auto-fill input SNBP (BR-16).
- **MentorProfile** — id, user_id, asal_ptn, semester, jurusan, **subtes_diampu** (array, hasil checklist onboarding), kelas_diampu (relasi ke Kelas). *(Status approval kini ada di `UserRole.status`, bukan field terpisah di sini, agar konsisten dengan role lain.)*
- **VerificationToken (baru)** — id, user_id, token, channel (`wa`/`email`), expired_at, used_at.
- **AdminInvitation** — id, invited_by_id, label, **email_target** (satu-satunya email yang boleh memakai undangan), **token_hash** (SHA-256; token asli hanya ditampilkan sekali saat dibuat; kolom `token` lama tidak diisi lagi), expired_at (48 jam), used_at, used_by_id, created_at. Sekali pakai. Migrasi: `db/add_undangan_admin_email.sql`.
- **PTNJurusan** — id, nama_universitas, nama_jurusan, kuota_tahun_berjalan, jumlah_peminat_tahun_lalu, jalur (SNBP/SNBT/Mandiri), sumber_data, tahun_data.
- **Assessment** — id, user_id, jalur, input_data (json), ptn_tujuan, jurusan_tujuan, **keketatan_score** (formula publik), **peluang_score** (personal, terpisah dari keketatan), hasil_breakdown, dibuat_pada. Jalur SNBP menyimpan di `input_data`: `rumus_versi` ('v2'), `w`, `u`, `nilai_w70`, `p_sumber` ('asumsi_sama_dengan_rapor'); tanpa `rumus_versi` = v1 (FR-3.8b). Hitung ulang hasil v1 (`db/hitung_ulang_nilai_snbp.sql`) menambah `dihitung_ulang_pada` dan mencadangkan nilai lama di `assessment_snbp_cadangan_v1` / `assessment_pilihan_cadangan_v1` (ikut terhapus bersama asesmennya).
- **RefKelompokProdi** (`ref_kelompok_prodi`) dan **PemetaanProdiKelompok** (`pemetaan_prodi_kelompok`) — referensi dan alat Admin untuk FR-3.8c; RLS aktif tanpa policy.
- **Referral** — id, referrer_id, referee_id, kode_referral, status, tanggal_daftar, tanggal_konversi, referee_device_hash, referee_ip_hash, ditandai_tinjau, alasan_tinjau. Perangkat sama dengan pengajak = `tidak_valid`; nama/HP/jaringan mirip = poin `ditahan` sampai diputuskan Admin.
- **UserDevice / UserLoginIp** — user_id, device_hash / ip_hash (HMAC, nilai mentah tidak disimpan), pertama_terlihat, terakhir_terlihat.
- **ReferralReward (penarikan)** — payment_id, poin_tak_tertarik; status pencairan `ditarik` bila pembelian di-refund. Saldo poin tidak pernah di bawah 0.
- **ReferralReward** — id, referral_id, jenis_reward, nominal_atau_poin, sesi_dibeli (nullable; sesi yang dipakai menghitung poin), status_pencairan, tanggal. Unik per (referral_id, penerima). Penulisan hanya lewat RPC `konversi_referral(payment_id)` (atomik, idempoten); penukaran poin lewat RPC `tukar_poin(user_id, reward_id)` (db/add_referral_penguatan.sql). Kolom `sumber` ('siswa_diajak' | 'mentor_bawa_siswa' | 'mentor_direkrut' | 'diajak') dan `referrals.jenis` ('siswa' | 'rekrut_mentor') (db/add_referral_poin_mentor.sql). Poin siswa hanya untuk pembelian KELAS pertama referee; persen & batas dari `referral_reward_config`. Mentor merekrut mentor (calon mentor mendaftar memakai kode mentor aktif): perekrut mendapat `poin_rekrut_mentor` (500) poin tertunda, aktif lewat RPC `proses_rekrut_mentor` setelah mentor direkrut punya `sesi_minimum_rekrut_mentor` (10) pertemuan confirmed (unik per kelas dan tanggal; pertemuan grup dihitung satu); yang direkrut tidak mendapat poin. Bila Admin menolak mentor yang direkrut, poin tertunda dihapus dan referralnya kembali menjadi referral siswa.
- **GamifikasiProfile** — id, user_id, total_poin, level, badge_list, streak_counter.
- **TryOutAttempt (diperluas)** — id, user_id, tryout_id, jawaban (json), **status_per_soal** (json/array — mapping nomor soal → `dikerjakan`/`belum`, dipakai untuk render Navigator Soal), skor, waktu_mulai, **waktu_tersisa_server** (source of truth untuk timer, di-update tiap interaksi), waktu_selesai, immutable_lock, pdf_export_url.
- **Kelas, Enrollment, TryOut, Payment, KontenInfo, AIMentorLog, SoalAI, Badge, RewardCatalog** — tetap sesuai definisi v2.0 (tidak berubah pada revisi ini).
- **KelasSubtesMentor (baru)** — kelas_id, subtes_id, mentor_id. Pasangan eksplisit "di Kelas ini, Subtes X diajar Mentor Y" untuk kelas paket (kelas_subtes > 1 baris) — beda dari `kelas_mentor` yang cuma daftar mentor datar tanpa hubungan ke subtes tertentu. Sumber utama notifikasi siswa baru (cuma mentor subtes yang dipilih siswa yang dapat notifikasi).
- **NotifikasiWaLog (baru, `db/add_notifikasi_wa.sql`)** — id, kunci_kejadian (UNIQUE, mis. `siswa_baru:<payment/enrollment id>:<mentor id>`), user_id, jenis, status (`pending`/`terkirim`/`gagal`/`dilewati`), provider_ref, error (kode singkat, tanpa isi pesan/token/nomor), created_at. RLS aktif tanpa policy. Kunci idempotensi + dasar batas harian WhatsApp. Kolom baru di `User`: `notif_wa_setuju` (boolean, default false) dan `notif_wa_setuju_at` — persetujuan Mentor menerima WhatsApp otomatis "siswa baru", terpisah dari `notif_wa` (toggle umum).
- **EnrollmentSubtes (baru)** — enrollment_id, subtes_id. Pilihan siswa dari pool `kelas_subtes` saat checkout kelas paket, maksimal 3 subtes per siswa. Diisi SETELAH payment berhasil (bukan saat checkout). Dasar filter Materi yang tampil ke siswa itu — materi dari subtes yang tidak dipilih tidak ditampilkan.
- **PaymentSubtesPilihan (baru)** — payment_id, subtes_id. Penampung sementara pilihan subtes siswa selagi payment masih `menunggu` (enrollment belum ada) — dipindahkan ke `EnrollmentSubtes` oleh webhook payment begitu status jadi `berhasil`, tidak pernah dibaca ulang setelahnya. **PENTING: tabel ini masih dipakai aktif oleh alur checkout online (`app/api/payment/create` dan `app/api/payment/webhook`) — jangan dihapus/diubah strukturnya tanpa review manual eksplisit, sesuai aturan Payment di CLAUDE.md.**
- **Kelas (diperluas, September 2026)** — tambahan field: **mode_pembelajaran** (`online`/`offline`, default `online`), **jumlah_sesi** (INT, default 10 — bisa diubah Admin per kelas/campaign, lihat 7.5.4).
- **Kelas (diperluas, Oktober 2026)** — tambahan field: **diskon_persen** (SMALLINT 0-100, default 0 — diisi Admin di form Kelola Kelas). Kalau > 0, card & detail kelas publik menampilkan harga setelah diskon sebagai fokus utama (bold, lebih besar) dengan harga asli dicoret di atasnya; harga diskon = `harga * (1 - diskon_persen/100)` dibulatkan ke rupiah terdekat. **TERPISAH dari `kode_promo`/`kode_promo_kelas`** (diskon yang ditebus siswa lewat kode) — `diskon_persen` melekat ke kelas dan tidak butuh kode apa pun; keduanya hidup berdampingan. Migration: `db/add_kelas_diskon.sql`. Kolom **link_lynkid** TIDAK di-rename (menghindari migration berisiko), tapi maknanya sekarang generik "link pendaftaran/checkout eksternal apa pun" — label UI-nya "Input Link Pendaftaran". Kelas yang link-nya terisi (http/https valid) **tidak bisa** checkout internal — `/checkout/[kelasId]` dialihkan ke detail kelas & `POST /api/payment/create` menolak (403). Checkout internal juga dikunci global oleh env `NEXT_PUBLIC_CHECKOUT_INTERNAL_READY` yang **fail-closed**: terbuka hanya kalau nilainya persis `"true"` (tidak ada/salah ketik/"True"/"1" = tertutup). Guard ini dicek di server, bukan cuma di tombol.
- **Kelas/Payment/Enrollment (diperluas, Oktober 2026 — Pilihan Jadwal, 7.5.8)** — `kelas.jadwal_pilih_siswa` (BOOLEAN, default false); `payments.jadwal_pilihan` (JSONB NULL, array `{hari, jam_mulai}` maks. 2 — CHECK constraint); `enrollments.jadwal_pilihan` (JSONB NULL, salinan dari payment oleh webhook), `enrollments.jadwal_ditetapkan` (JSONB NULL, satu `{hari, jam_mulai}` hasil penetapan Admin), `enrollments.jadwal_ditetapkan_at` (TIMESTAMPTZ NULL). Migration: `db/add_jadwal_pilihan.sql`.
- **Kelas (diperluas, Oktober 2026 — saklar katalog)** — tambahan field: **tampil_di_katalog** (BOOLEAN, default `true` — saklar "Tampilkan di katalog" di form Kelola Kelas). Kalau `false`, kelas **disembunyikan** dari: katalog publik (`/program`, `/program/[kategori]`, halaman detail publik `/program/kelas/[id]` → 404), rekomendasi (Kelas Saya & hasil Assessment), dan checkout (halaman checkout, `payment/create`, `validate-promo`, `offline-mentors`). Saklar ini **hanya** menutup katalog, rekomendasi, dan checkout — **tidak menyentuh kelas yang sudah diikuti**: siswa terdaftar (Kelas Saya, detail kelas), mentor pengampu (Kelas Saya mentor, absensi, materi), Honor, dan Siswa Binaan tetap menampilkan kelas itu seperti biasa. Siswa yang **belum** terdaftar tidak bisa membuka `/kelas/[id]` kelas tersembunyi. Admin tetap melihat semua kelas di Kelola Kelas, dengan badge "Tersembunyi". Dipakai mis. untuk kelas lama/legacy yang dibeli di luar katalog (`db/legacy_kelas_manual_TEMPLATE.sql`). Migration: `db/add_kelas_tampil_di_katalog.sql` — wajib dijalankan **sebelum** kode yang memfilter kolom ini di-deploy.
- **Subtes (ganti nama, Desember 2026)** — "Literasi dalam Bahasa Indonesia" menjadi **Literasi Ilmu Pengetahuan** (hanya nama tampilan; id dan kode `lbi` tetap). Nama lama tetap dikenali saat impor soal dan pemilihan subtes. SQL: `db/rename_subtes_literasi.sql`, dijalankan sesudah kode ter-deploy.
- **Subtes (redaksi nama diselaraskan, Oktober 2026)** — 3 baris `subtes.nama` disamakan dengan redaksi RESMI SNBT: `Pemahaman Bacaan & Menulis` → **Pemahaman Bacaan dan Menulis**, `Literasi B. Indonesia` → **Literasi dalam Bahasa Indonesia**, `Literasi B. Inggris` → **Literasi dalam Bahasa Inggris**. ID baris TIDAK berubah, jadi semua relasi (`user_mapel_tersulit`, `mentor_subtes_diampu`, `kelas_subtes`, `kelas_subtes_mentor`) tetap utuh. Migration: `db/rename_subtes_nama_resmi.sql`. Alias nama lama tetap dipertahankan di kode (`lib/shared/mapelSubtesOptions.ts`) sebagai jaring pengaman kalau migration belum dijalankan.
- **MentorProfile (diperluas, September 2026)** — tambahan field: **bisa_offline** (boolean, kesediaan mengajar tatap muka), **lokasi_lat**/**lokasi_lng** (lokasi tetap mentor, dipakai matching jarak), **foto_landing_url** (foto kurasi Admin untuk carousel landing page, lihat 7.5.6), **tampil_di_landing** (boolean).
- **Enrollment (diperluas, September 2026)** — tambahan field: **lokasi_siswa_lat**/**lokasi_siswa_lng** (khusus kelas offline), **mentor_offline_id** (relasi ke User/mentor yang ditugaskan mengajar tatap muka, hasil auto-matching jarak Haversine, lihat 7.5.4).
- **SesiKelas (baru, September 2026)** — id, enrollment_id, nomor_sesi (urut 1..N sesuai `kelas.jumlah_sesi`), tanggal_dilaksanakan, **dikonfirmasi_mentor** (boolean, checklist mentor), dikonfirmasi_mentor_pada, **status_siswa** (`belum`/`dikonfirmasi`/`disangkal` — konfirmasi balik siswa), dikonfirmasi_siswa_pada, **perlu_review_admin** (boolean, otomatis `true` kalau siswa menyangkal). Basis fitur absensi dua arah (7.5.5). `dikonfirmasi_siswa_pada` = waktu siswa menjawab (konfirmasi **maupun** sangkal). Status "terkonfirmasi otomatis" (24 jam tanpa jawaban) **tidak disimpan** sebagai kolom — dihitung saat dibaca (`lib/shared/statusSesi.ts`). **Tambahan Oktober 2026 (multi-mentor, `db/add_sesi_mentor_mapel.sql`):** **mentor_id** (FK users, `ON DELETE SET NULL` — mentor yang **menandai** sesi ini) dan **nama_mapel** (TEXT, snapshot nama Subtes mentor itu saat menandai, dari `kelas_subtes_mentor` atau subtes kelas). Keduanya NULL untuk baris lama/belum ditandai, dan dikosongkan lagi saat Admin membatalkan sesi.
- **Enrollment (diperluas, Oktober 2026 — Pendaftaran Manual, 7.5.10)** — `sumber` (TEXT NOT NULL DEFAULT `'checkout'`, CHECK `'checkout'`/`'manual'`; baris lama otomatis `checkout`), `nominal_dibayar` (INTEGER NULL, rupiah, informasi saja — belum dipakai rumus honor/pendapatan), `dibuat_oleh` (FK User NULL, Admin yang mendaftarkan; `ON DELETE SET NULL`). Migration: `db/add_enrollment_manual.sql`.
- **EnrollmentManualLog (baru, Oktober 2026)** — id, admin_id (FK User), aksi (`daftar_siswa`/`tugaskan_mentor`), enrollment_id / kelas_id / siswa_id (semua `ON DELETE SET NULL` supaya log tetap ada), metode_pembayaran (`transfer`/`tunai`/`mayar_luar`/`beasiswa`/`lainnya`, wajib untuk `daftar_siswa`), nominal (INT NULL), alasan (TEXT NOT NULL, CHECK min. 10 karakter), snapshot (JSONB — baris enrollment **tanpa** `lokasi_siswa_lat/lng` + subtes + jumlah sesi + harga/kapasitas kelas saat itu, atau mentor lama/baru), request_id (UUID NULL, UNIQUE — kunci idempotensi klik dobel; dipakai ulang untuk siswa/kelas lain = ditolak), created_at. Fungsi `daftar_siswa_manual` mengunci per `request_id` (advisory lock) lalu baris kelas (`FOR NO KEY UPDATE`) sebelum cek duplikat, checkout menunggu, dan kapasitas. RLS aktif tanpa policy (service_role saja). Diisi atomik oleh fungsi DB `daftar_siswa_manual` & `ubah_mentor_offline_manual` (service_role saja). Log audit BR-36.
- **SesiReviewLog (baru, Oktober 2026)** — id, sesi_id (FK `SesiKelas`, `ON DELETE SET NULL` supaya log tetap ada), admin_id, keputusan (`setujui`/`batalkan`), snapshot_sebelum (JSONB — baris `SesiKelas` sebelum keputusan), alasan (wajib untuk `batalkan`, ditegakkan CHECK constraint), created_at. Diisi atomik bersama perubahan `SesiKelas` lewat fungsi DB `putuskan_sesi_review` (`db/add_sesi_review_log.sql`). Log audit keputusan Admin BR-34.
- **SesiKelas & Enrollment (diperluas, Oktober 2026 — fondasi data honor, Tahap A)** — `SesiKelas`: **dibayar_pada** (TIMESTAMPTZ NULL — honor sesi sudah ditransfer; NULL = belum) dan **dibayar_batch** (TEXT NULL, periode bayar `'YYYY-MM'`), index parsial `idx_sesi_kelas_dibayar_batch` (WHERE `dibayar_pada IS NOT NULL`). `Enrollment`: **tanggal_keluar** (TIMESTAMPTZ NULL), **alasan_keluar** (TEXT NULL, CHECK `refund`/`pindah_kelas`/`pindah_mode`/`dikeluarkan_admin`/`lainnya`), **diskon_dari_mentor** (BOOLEAN NOT NULL DEFAULT `false`). Siswa dengan `tanggal_keluar` tidak dihitung aktif pada sesi sesudah tanggal itu (tier honor grup). Migration: `db/add_honor_fondasi.sql` (idempotent; uji `db/test_honor_fondasi_DRYRUN.sql`). **UI/API pengisi kolom ini belum dibangun (Tahap B)**; `putuskan_sesi_review` (batalkan) belum mengosongkan `dibayar_pada`.
- **Sesi pilihan siswa — kelas private online (diperluas, November 2026, migration `db/add_sesi_pilihan.sql`, rollback `db/rollback_add_sesi_pilihan.sql`, verifikasi `db/verify_add_sesi_pilihan.sql` — DISIAPKAN, belum dijalankan; dijalankan Rio SEBELUM deploy PR3)** — ADITIF: semua kolom nullable tanpa nilai bawaan, semua CHECK meloloskan NULL. `Payment`: **sesi_tambahan** (INT ≥ 0), **harga_per_sesi_tambahan** & **biaya_sesi_tambahan** (DECIMAL(12,2), sama dengan `jumlah`), **jumlah_sesi_dibeli** (INT ≥ 1, total sesi yang dibeli, bisa di bawah `kelas.jumlah_sesi`). `PaymentSubtesPilihan`: **jumlah_sesi** (INT ≥ 1). `Enrollment`: **jumlah_sesi_total** (INT ≥ 1; NULL = pakai `kelas.jumlah_sesi`), **sesi_tambahan** (INT ≥ 0). CHECK hanya batas BAWAH; batas atas (maks. 2 × `kelas.jumlah_sesi`) ditegakkan aplikasi (`hitungHargaSesi`), bukan database, agar tidak menolak pembayaran yang sudah masuk. `EnrollmentSubtes`: **kuota_sesi** (INT ≥ 1). `SesiKelas`: **subtes_id** (UUID NULL, FK ke `subtes`, tanpa ON DELETE CASCADE). Rumus harga: `lib/shared/hargaSesi.ts`; pagar margin: `lib/shared/marginKelas.ts`. Kolom baru belum dipakai kode mana pun sampai PR3.
- **Assessment (diperluas, Oktober 2026 — BR-38)** — tambahan field: **utm_source**, **utm_medium**, **utm_campaign** (TEXT NULL, atribusi first-touch dari cookie `dm_attr` saat submit). Migration: `db/add_leads.sql`.
- **Lead (baru, Oktober 2026 — 7.4.6, BR-38)** — id, **no_wa** (VARCHAR(20) NOT NULL UNIQUE, CHECK format `628` + 8–12 digit), nama (VARCHAR(100) NULL), **sumber** (TEXT, CHECK; `assessment_snbp`, `assessment_snbt`), assessment_id (FK Assessment, `ON DELETE SET NULL`), anonymous_trial_id (UUID NULL), user_id (FK User, `ON DELETE SET NULL`), utm_source/utm_medium/utm_campaign/utm_content, fbclid (TEXT NULL), **consent_wa** (BOOLEAN NOT NULL, CHECK `= true`), **consent_versi** (TEXT NOT NULL), **consent_at** (TIMESTAMPTZ NOT NULL), **status** (`baru`/`dihubungi`/`daftar`/`tidak_tertarik`, default `baru`), catatan, **jumlah_submit** (INT, default 1), created_at, updated_at. Indeks: status, created_at, utm_campaign. Ditulis lewat fungsi DB `simpan_lead` (insert-or-update atomik, service_role saja). RLS aktif tanpa policy. Migration: `db/add_leads.sql`.
- **LeadStatusLog (baru, Oktober 2026)** — id, lead_id (FK Lead, `ON DELETE CASCADE`), admin_id (FK User, `ON DELETE SET NULL`), status_lama, status_baru, created_at. Audit perubahan status lead oleh Admin.
- **SnbtKonfigurasi (baru, Desember 2026)** — tahun_seleksi, versi, aktif (maks. satu), status_kebijakan (`resmi`/`dugaan`/`belum_diumumkan`), diverifikasi_pada, aturan_dari_tahun, jadwal, maks_pilihan, komposisi, subtes, skor_min/skor_maks, aturan (teks, KIP, pola UIN & portofolio, maks_sarjana), disclaimer, snapshot_data, ambang (kolom `disclaimer` dan `ambang` tidak dipakai tampilan). Migration: `db/add_assessment_snbt_a1.sql`.
- **AssessmentSnbt / AssessmentSnbtPilihan / AssessmentSnbtSkor (baru, Desember 2026)** — pelengkap `assessments` berjalur `snbt` (`nilai_akhir` tetap NULL): konfigurasi_id, versi_konfigurasi, versi_model, konfigurasi_snapshot, status_peserta (NULL sejak patch 1: tidak ditanyakan; status peserta, KIP Kuliah, dan riwayat SNBP tidak disimpan); per pilihan: urutan 1–4, ptn_jurusan_id, atribut prodi, peminat, daya_tampung (NULL = belum tersedia), tahun data, rasio, kategori (tidak dipakai, NULL pada hasil baru); per skor (tidak diisi pada tahap 1, dipakai Tahap 2): subtes, jenis_sumber, skor. RLS aktif tanpa policy.
- **KontakLead (CRM, `db/leads_crm.sql`)** — id, user_id (FK User) atau lead_id (FK Lead), tepat satu; status_kontak (`belum_dihubungi`/`sudah_dihubungi`/`belum_balas`/`tertarik`/`tidak_tertarik`/`sudah_beli`/`minta_berhenti`), catatan (maks 300), dihubungi_terakhir, diubah_oleh, diubah_pada. Catatan dikosongkan saat akun dianonimkan.
- **KontakLeadLog** — hanya tambah: kontak_id, admin_id, aksi, status_lama, status_baru, catatan_diubah, dibuat_pada. Isi pesan tidak disimpan.
- **TemplatWa** — kode, nama, isi, aktif, urutan. Tulisan ke ketiga tabel hanya lewat fungsi yang memeriksa Admin aktif.
- **LeadRateLimit (baru, Oktober 2026)** — id, kunci (`trial:<uuid>` atau `ip:<hmac>` — IP tidak disimpan mentah), created_at. Catatan percobaan `POST /api/leads` untuk batas per jam; baris > 1 hari dibersihkan aplikasi.
- **User (koreksi dokumentasi, Oktober 2026)** — `no_wa` dan `password_hash` **nullable** sejak `db/make_no_wa_password_nullable.sql` (no_wa diisi di `/lengkapi-profil`; password_hash NULL untuk akun Google). `db/schema.sql` sudah diselaraskan.
- **User (diperluas, Desember 2026)** — **sesi_valid_sejak** (TIMESTAMPTZ NULL). Sesi yang terbit sebelum nilainya ditolak server; diisi saat password berubah (reset, ganti password, atau dibuang saat masuk Google). Token sesi sendiri berumur 7 hari. Migration: `db/add_sesi_valid_sejak.sql`.
- **PasswordResetToken (diperbarui, Desember 2026)** — id, user_id (FK User, `ON DELETE CASCADE`), **token_hash** (SHA-256; token asli hanya di tautan email), token (kolom lama, nullable, tidak diisi lagi), expired_at (30 menit), used_at, created_at. Sekali pakai; satu token belum terpakai per akun. Lupa Password dibatasi 5/jam per IP dan 3/jam per email. Migration: `db/add_password_reset_tokens.sql`, `db/add_token_reset_hash.sql`.
- **LandingCampaign (baru, September 2026)** — id, judul, isi, gambar_url, **status** (`draft`/`aktif`/`nonaktif`), tanggal_mulai, tanggal_selesai, dibuat_pada. Basis fitur popup→banner di landing page (7.5.7).
- **Subtes (diperluas)** — **ditawarkan** (BOOLEAN, default `true`; `false` = tidak tampil di checklist Subtes Kelola Kelas). Kolom sudah ada di database sejak `db/add_subtes_ditawarkan.sql`, baru disinkronkan ke `db/schema.sql` Oktober 2026.
- **Studio Soal SNBT (baru, Oktober 2026 — 7.7 revisi, BR-37; `db/add_studio_soal.sql`)** — terpisah dari `SoalAI`/`Materi` (enum `soal_ai_status`/`konten_sumber` tidak dipakai). Status semua pakai TEXT + CHECK. Konvensi **versi copy-on-write**: satu baris = satu versi, `keluarga_id` sama untuk semua versi, `versi` 1..N, `menggantikan_id` ke versi sebelumnya; maksimal satu versi terbit & satu versi terbuka per keluarga.
  - **SoalTopik** — id, subtes_id, nama (unik per subtes, tanpa beda huruf besar-kecil), dibuat_oleh_id.
  - **SoalStimulus** — id, keluarga_id, versi, menggantikan_id, subtes_id, judul_internal, **konten** (JSONB `{v, blok: [{jenis: 'teks', teks} | {jenis: 'tabel', judul?, kepala[], baris[][]}]}`; blok `gambar` menyusul), **sumber_rujukan** (wajib saat diajukan), status (`draf`/`diajukan`/`terpublikasi`/`ditolak`/`digantikan`/`diarsipkan`), penulis_id, peninjau_id, diajukan_pada, ditinjau_pada, alasan_tolak.
  - **SoalBank** — id, keluarga_id, versi, menggantikan_id, subtes_id, topik_id (opsional), stimulus_id + urutan_dalam_stimulus (opsional, berpasangan), **tipe** (`pilihan_ganda`/`majemuk_kompleks`/`isian`), redaksi (teks + LaTeX `\( \)`; isian memuat penanda `{{r1}}`), **konten** (JSONB bagian yang boleh dilihat siswa), **kunci** (JSONB, RAHASIA — tidak pernah dikirim ke siswa), pembahasan, sumber_rujukan (opsional), tingkat_kesulitan (`mudah`/`sedang`/`hots`), level_kognitif (1–3, opsional), estimasi_waktu_detik, **aturan_skor** (`semua_benar`; skor parsial menyusul lewat CHECK), bobot, sumber (`manual`), status (sama dengan stimulus), penulis_id, peninjau_id, diajukan_pada, ditinjau_pada, alasan_tolak.
  - **PaketSoal** — id, keluarga_id, versi, menggantikan_id, subtes_id, judul, deskripsi (≤ 500), durasi_menit (opsional), status (`draf`/`menunggu_soal`/`terpublikasi`/`digantikan`/`diarsipkan`), pembuat_id, dipublikasikan_pada.
  - **PaketSoalItem** — paket_id, soal_id (versi spesifik), urutan (unik per paket). Soal satu stimulus wajib berurutan.
  - **SoalTinjauanLog** — id, objek_jenis (`soal`/`stimulus`/`paket`), objek_id, aktor_id, peran (`mentor`/`admin`), aksi (`ajukan`/`tarik`/`setujui`/`tolak`/`publikasi_admin`/`arsipkan`/`publikasi_paket`/`versi_baru`), alasan, jumlah_peninjau_eligible, snapshot (JSONB), dibuat_pada.
  - **StudioSoalPenugasan** (baru, 25 Oktober 2026 — revisi K2; `db/add_studio_soal_penugasan.sql`) — mentor_id, subtes_id (PK ganda), ditugaskan_oleh (Admin), ditugaskan_pada. Sumber hak menulis & meninjau soal (menggantikan `mentor_subtes_diampu` untuk Studio Soal); hanya diubah lewat RPC `studio_soal_atur_penugasan`. Penugasan awal kosong.
  - **LatihanSesi** (baru, `db/add_latihan_siswa.sql`) — id, pemilik_tipe (`anon`/`siswa`/`dihapus`), pemilik_id (id anonim atau user id), asal_anon_id (terisi bila sesi anonim diklaim ke akun; tetap dihitung pada kuota anonim asal), subtes_id, status (`berjalan`/`selesai`), jumlah_soal, dibuat_pada, selesai_pada. Kuota freemium dihitung per pemilik lintas subtes: anonim 1, siswa login total 7 (1 latihan = 5 soal). **Akun dihapus = data latihan dianonimkan, bukan dihapus** (`db/add_trigger_anonim_data_latihan.sql`): trigger `trg_latihan_anonimkan_akun` (BEFORE DELETE pada `users`) memanggil `latihan_anonimkan_akun(user_id)` — sesi akun itu dan sisa sesi anonim yang pernah diklaimnya menjadi `pemilik_tipe='dihapus'`, `pemilik_id` UUID acak per baris, `asal_anon_id` NULL; baris `latihan_laju` berkunci id akun dihapus. Baris `dihapus` tidak pernah masuk hitungan kuota maupun pemilihan soal siapa pun.
  - **LatihanJawaban** (baru) — sesi_id, soal_id (versi persis yang ditampilkan), urutan, jawaban (JSONB), benar, dijawab_pada; unik (sesi_id, soal_id) & (sesi_id, urutan); tidak bisa diubah setelah terisi. Kedua tabel hanya diakses lewat RPC `latihan_mulai`, `latihan_catat_jawaban`, `latihan_klaim_anon`, `latihan_baca_sesi` (service_role). Penilaian di server aplikasi (`nilaiJawaban`).
  - **PaketLatihanProduk** (baru, `db/add_latihan_akses.sql`) — nama (bebas diubah), cakupan (`subtes`/`pilihan`/`semua`; `pilihan` = gabungan 2-6 subtes lewat tabel `paket_latihan_produk_subtes`, ditambah `db/add_latihan_paket_daftar.sql`), subtes_id, tingkat (`reguler`/`hots`), harga_normal, harga_diskon, dijual_mulai, diarsipkan_pada (hapus paket yang sudah pernah dipakai = diarsipkan, bukan dihapus permanen), berlaku_sampai (OPSIONAL sejak `db/add_latihan_akses_selamanya.sql`; kosong = akses yang dibeli TANPA BATAS WAKTU, terisi = akses berakhir akhir hari itu WIB), dijual_sampai, durasi_minimum_hari (hanya berlaku bila berlaku_sampai terisi: akses berakhir = yang lebih lambat dari tanggal akhir dan beli + durasi minimum; tidak diisi dari UI), aktif (cukup dengan harga normal). Beberapa paket aktif dengan cakupan + himpunan subtes + tingkat yang sama boleh ada asal jendela jualnya (dijual_mulai-dijual_sampai) tidak beririsan (dijaga database, aman untuk dua Admin bersamaan). Harga SEMUA paket diisi Admin sendiri (sejak `db/add_latihan_3a.sql` tidak ada penjaga harga; trigger `paket_latihan_jaga_harga` dihapus): untuk paket `pilihan`/`semua` form Admin hanya memberi SARAN harga (jumlah harga efektif satuan yang sedang dijual) dan peringatan non-blokir bila harga >= saran; paket gabungan boleh aktif tanpa paket satuan. Penjaga bentrok jendela jual dan himpunan 2-6 subtes tetap (`paket_latihan_jaga_bentrok`). Paket HOTS: peringatan non-blokir bila stok HOTS terbit satu subtes < 2x jumlah soal per latihan. Bonus kelas dibatasi kuota `pengaturan_latihan.bonus_kuota_soal` (bawaan 30 SOAL BERBEDA per subtes per masa bonus; masa bonus = gabungan jendela bonus kelas siswa yang bertumpuk/bersinggungan, TERMASUK yang sudah di-refund, dicabut, atau berakhir; kuota baru HANYA bila ada jeda tanpa satu pun jendela, jadi beli-refund-beli atau kelas B yang menyambung kelas A tidak mengembalikan kuota; ulangan soal tidak menambah hitungan; sesi ditinggalkan tetap terhitung; pemegang akses bayar/Admin tidak dibatasi, termasuk HOTS yang tetap bisa dikerjakan walau kuota bonus reguler habis), status `kuota_bonus_habis` tanpa membuat sesi bila jatah gratis (7 latihan) juga habis; selama jatah gratis masih ada siswa dengan bonus habis memakainya seperti siswa tanpa kelas (kartu: "Jatah gratis"). Batas jawaban per jam: 150 (gratis/bonus), 400 (akses bayar/Admin). Data akses ikut Unduh Data (tanpa alasan Admin); `log_paket_latihan` dianonimkan (user_id/oleh dikosongkan, alasan jadi '[dianonimkan]') saat akun dihapus. Jumlah soal per latihan tetap per SUBTES, bukan per paket. Tanpa hitungan selisih; paket latihan tidak mencairkan referral dan tidak ikut promo.
  - **LatihanAkses** (baru) — user_id, produk_id, cakupan, subtes_id, tingkat, sumber (`bayar`/`bonus_kelas`/`admin`), payment_id (unik), enrollment_id, mulai_pada, berakhir_pada (NULL hanya untuk bonus kelas), dicabut_pada, dicabut_alasan, dibuat_oleh. Akses efektif per subtes = gabungan semua akses yang masih berlaku (`latihan_akses_berlaku`); akses `bayar` hanya sah selama pembayarannya `berhasil`. Bonus kelas (semua subtes reguler, kelas total sesi >= 7) berlaku selama ada pendaftaran yang masih berjalan dan tidak di-refund, lalu + 30 hari; pindah kelas/mode dianggap kelanjutan; paling lama 120 hari sejak pendaftaran pertama pemicunya; hanya pembayaran `item_type = 'kelas'` yang dihitung; pemicunya di jalur pembayaran menyusul. Produk tidak bisa aktif dengan tanggal berakhir yang sudah lewat (WIB) bila tanggalnya diisi. Semantik `latihan_akses.berakhir_pada` NULL menurut sumber: `bayar` = tanpa batas waktu (sampai dicabut atau pembayarannya di-refund), `bonus_kelas` = mengikuti kelas (tetap dibatasi 120 hari), `admin` wajib bertanggal.
  - **PengaturanLatihan / PengaturanLatihanSubtes / LogPaketLatihan** (baru) — saklar penjualan, ambang sesi & hari bonus, jumlah soal per latihan berbayar per subtes (bawaan 20), dan log setiap perubahan Admin. `LatihanSesi.sumber_akses` (`gratis`/`berbayar`): hanya sesi `gratis` yang dihitung pada kuota freemium; pemegang akses melewati kuota (reguler = soal mudah + sedang, hots = soal hots). Semua perubahan lewat RPC `latihan_simpan_produk`, `latihan_simpan_penjualan`, `latihan_simpan_jumlah_soal`, `latihan_beri_akses_admin`, `latihan_cabut_akses`, `latihan_beri_akses_bonus_kelas`; menu Admin "Kelola Paket Latihan".
  - **LatihanLaju** (baru) — kunci (PK; aksi + pemilik atau HMAC IP), jumlah, berakhir_pada. Penghitung batas laju atomik (jendela tetap) lewat RPC `latihan_batas_laju`, termasuk batas 30 identitas anonim baru per IP per 24 jam. Hanya service_role.
  - **SoalImporBatch** (baru, `db/add_impor_soal.sql`) — id, admin_id, nama_berkas, jumlah_baris, jumlah_ok, jumlah_gagal, dibuat_pada. `soal_bank.impor_batch_id` dan `soal_stimulus.impor_batch_id` menunjuk ke batch; `soal_stimulus.sumber` baru (`manual`/`buatan_sendiri`); `soal_bank.sumber` kini `manual`/`buatan_sendiri`. Hanya diubah lewat RPC `studio_soal_impor_admin` dan `studio_soal_terbitkan_admin`.
  - **Cegah soal kembar saat impor** (`db/impor_tolak_kembar.sql`, Desember 2026) — `soal_impor_batch.sidik_berkas` (SHA-256 byte berkas; berkas ditolak seluruhnya selama batch lamanya masih punya soal yang tidak dibuang/diarsipkan) dan `soal_bank.sidik_impor` (sidik soal saat diimpor). Butir yang sama persis (tipe, redaksi, teks bacaan, pilihan berurutan, label kolom; hanya spasi diabaikan) dengan soal bank yang tidak diarsipkan, atau dengan butir sebelumnya di berkas, dilewati. Simpan lewat RPC `studio_soal_impor_unik`.
  - **StudioSoalPenugasanLog** — id, admin_id, mentor_id, subtes_id, aksi (`tugaskan`/`cabut`), created_at. Satu baris per perubahan nyata (permintaan yang tidak mengubah apa pun tidak dicatat); tidak bisa diubah/dihapus.

---

# BAGIAN 14 — API REQUIREMENTS

| Kategori API | Kebutuhan |
|---|---|
| **Auth & Onboarding API** | Register progresif per langkah (simpan draft), submit final, generate & kirim verification token (WA + email fallback), verify token, login, RBAC middleware, admin approve/reject mentor |
| **Assessment API** | Submit input per jalur, ambil data Sekolah otomatis untuk SNBP, hitung `keketatan_score` & `peluang_score` terpisah, generate rekomendasi |
| **Kelas/Enrollment API** | CRUD kelas, enroll, tracking progres |
| **Tryout API** | Ambil soal (timer server-side), submit jawaban, scoring, generate PDF hasil |
| **Payment API** | Integrasi gateway pihak ketiga, webhook idempotent |
| **Referral & Gamifikasi API** | Generate kode, validasi kode saat register, tracking konversi, hitung poin, leaderboard query dengan caching |
| **AI Mentor API** | Chat completion terhubung knowledge base, eskalasi ke mentor |
| **AI Question Generator API** | Generate soal (LLM), simpan Draft, endpoint approval terpisah |
| **Content API** | CRUD konten Beasiswa/Internship/Event, filter, notifikasi deadline |
| **Analytics API** | Aggregasi data, export CSV/Excel |

**Dependency data kuota & peminat**: SNBP/SNBT ditarik semi-otomatis dari snpmb.id (job tahunan, cek ToS dulu); Jalur Mandiri dikurasi manual per PTN prioritas oleh tim akademik.

---

# BAGIAN 15 — KEAMANAN, MONITORING & LOGGING

- Validasi server-side untuk seluruh aksi bernilai (timer tryout, poin, reward, status payment, **status approval mentor**, **verifikasi token**).
- Rate-limiting di endpoint autentikasi, generate kode referral, dan **request verification link** (cegah spam WA/email).
- Uptime monitoring untuk endpoint kritis (login, payment webhook, tryout submission, verification).
- Log audit untuk seluruh perubahan status sensitif termasuk approval/rejection mentor oleh Admin.

---

# BAGIAN 16 — ANALYTICS

- Analytics bisnis, akademik, marketing (sesuai v2.0).
- **(Baru)** Funnel analytics khusus onboarding: drop-off rate per langkah progressive profiling (mis. berapa persen user berhenti di Langkah 3 sebelum sampai Langkah Terakhir) — penting untuk mengukur efektivitas pola onboarding baru ini.
- Analytics performa referral, kualitas soal AI, keketatan (jurusan/PTN paling banyak dicek).
- **(Baru, Oktober 2026)** Lead Capture (7.4.6): atribusi first-touch `dm_attr` di `users`, `assessments`, dan `leads`; Analytics menampilkan "Leads WA" per Campaign Iklan (cocok persis `leads.utm_campaign` = `utm_campaign_tag`), terpisah dari "Leads" lama yang dihitung dari `users.utm_campaign`.

---

# BAGIAN 17 — SUCCESS METRICS (KPI)

Sesuai v2.0, ditambah:
- **Completion rate alur onboarding** (persentase user yang menyelesaikan seluruh langkah sampai akun terverifikasi) — metrik baru khusus untuk memvalidasi keputusan progressive profiling.
- **Waktu rata-rata dari klik "Daftar" sampai akun terverifikasi**.

---

# BAGIAN 18 — ASSUMPTIONS & DEPENDENCIES

- **(Baru, Agustus 2026)** Verifikasi akun & reset password sementara pakai Email (Resend) sebagai jalur utama, bukan WhatsApp — murni keputusan efisiensi anggaran pra-revenue. Ini **bukan keputusan permanen** — evaluasi ulang begitu campaign menghasilkan revenue, karena WA tetap kanal komunikasi utama Dimentoring secara bisnis dan lebih sesuai kebiasaan siswa.

- Tim tetap 3 orang inti — prioritas fitur non-inti pakai layanan pihak ketiga.
- Data kuota & peminat PTN/jurusan: SNBP/SNBT semi-otomatis dari snpmb.id, Jalur Mandiri manual per PTN prioritas.
- Leaderboard granular (kota/provinsi/nasional) baru bermakna statistik setelah jumlah pengguna cukup besar per wilayah — direkomendasikan aktif penuh di Fase 3.
- **(Baru)** Entitas `Sekolah` harus terisi cukup lengkap (akreditasi, kuota SNBP) untuk sekolah-sekolah asal siswa Dimentoring, agar auto-fill input SNBP berfungsi — ini pekerjaan kurasi data operasional, bukan cuma teknis, dan perlu dimulai sebelum fitur Assessment SNBP live.
- Kepatuhan hukum data anak memerlukan konsultasi lanjutan dengan pihak legal.

---

# BAGIAN 18B — INTEGRASI AGENSOAL (SSO)

**Status:** Implementasi kode selesai (server-side), MENUNGGU aktivasi fitur "Seamless SSO" dari sisi Agensoal untuk akun bimbel Dimentoring.

- **Mekanisme**: JWT HS256 dibuat server-side di `app/api/agensoal/sso-redirect/route.ts`, ditandatangani pakai `AGENSOAL_SSO_SECRET` (env var, server-only, JANGAN prefix `NEXT_PUBLIC_`). Payload: `email`, `name` (diambil dari sesi login server, BUKAN dari input/query param — cegah pemalsuan identitas), `redirectUrl`, `iat`, `exp` (berlaku 120 detik), `jti` (unik per token).
- **Alur**: User klik Try Out → `app/tryout/page.tsx` redirect ke `/api/agensoal/sso-redirect` → route ini generate token, redirect ke `https://tryout.dimentoring.id/auth/sso?token=...` → Agensoal verifikasi signature pakai secret yang sama, auto-login siswa.
- **Keputusan arsitektur**: Tombol/CTA Try Out di landing page dan sidebar TIDAK diubah link-nya langsung (tetap ke `/tryout`) karena CTA itu juga diakses pengunjung anonim — logic redirect SSO disentralkan di `app/tryout/page.tsx` saja, satu titik perubahan kalau nanti perlu direvisi.
- **Blocker saat ini**: Agensoal menolak token dengan alasan "Seamless SSO belum diaktifkan untuk akun bimbel Dimentoring" — ini toggle di sisi mereka, bukan bug di kode Dimentoring. Perlu konfirmasi dari tim Agensoal: (1) aktifkan fitur ini untuk akun Dimentoring, (2) pastikan `AGENSOAL_SSO_SECRET` yang mereka pakai untuk verifikasi PERSIS sama dengan yang ada di `.env.local`/Vercel Dimentoring.
- **Belum terjawab**: konfigurasi MCP Server yang diberikan Agensoal menunjuk ke `tryout.dimentoring.id/api/mcp` (domain Dimentoring sendiri, bukan server Agensoal) — janggal, sudah ditanyakan balik ke tim Agensoal, belum ada jawaban.

---

# BAGIAN 19 — ROADMAP & FASE PENGEMBANGAN

*(Catatan revisi: header bagian ini sebelumnya hilang meski isinya sudah ada dan dirujuk oleh Bagian 20 — "Prioritaskan sesuai Bagian 19". Ditambahkan kembali di v3.1, isi tidak diubah.)*

**Fase 1 (sebelum TKA 2026):** Register/Login/Onboarding (progressive profiling), Dashboard, Assessment Prediksi PTN (SNBP sebagai referensi, SNBT & Mandiri menyusul pola sama), Payment, Kelas Bimbingan, Tryout TKA & SNBT (Free+Premium), Riwayat Tryout+PDF, Referral dasar, Approval Mentor, AI Mentor terbatas (opsional).

**Fase 2 (menjelang SNBP/SNBT):** Info Beasiswa/Internship/Event, Analytics Dasar (termasuk funnel onboarding), Gamifikasi Referral & Tryout versi awal, Study Battle (game multiplayer, lihat Bagian 7).

**Fase 3 (2027+):** Tryout Jalur Mandiri per PTN, Leaderboard granular penuh, AI Pembuat Soal, AI Mentor Personal, Predictive Analytics, Community & Student Ambassador.

---

# BAGIAN 20 — CATATAN UNTUK CLAUDE DESIGN & CLAUDE CODE

**Untuk Claude Design:** rujuk Bagian 4.3 (landing page), Bagian 7.0 (pola onboarding progresif — pertahankan konsistensi visual maskot & progress bar dinamis), Bagian 7.4 (Assessment — pola accordion + dual metrik Keketatan/Peluang), dan Bagian 12 (design system). Halaman verifikasi (post-submit link) dan halaman SNBT/Mandiri belum didesain — desain baru sebaiknya mengikuti pola visual yang sama dengan SNBP.

**Untuk Claude Code:** rujuk Bagian 13 (Data Model — perhatikan `VerificationToken`, `keketatan_score` vs `peluang_score` sebagai field terpisah), Bagian 14 (API), Bagian 8 (Business Rules — BR-2 dan BR-15 krusial untuk arsitektur auth), dan Bagian 15. Prioritaskan sesuai Bagian 19 — webhook Payment & sistem verifikasi token adalah dependency hampir semua fitur lain.

---

*Dokumen ini adalah PRD v3.0 — konsolidasi tunggal, direkomendasikan direview bersama COO dan CTO sebelum dikunci sebagai baseline final development. Dua gap kecil masih perlu konfirmasi Rio: (1) section "Rekomendasi Paket Tryout" di hasil Assessment, (2) desain halaman verifikasi link yang belum dibuat.*