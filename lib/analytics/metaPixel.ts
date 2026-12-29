/**
 * Meta Pixel — helper murni (tanpa data pribadi).
 *
 * - ID Pixel dari env NEXT_PUBLIC_META_PIXEL_ID; kosong/bukan angka = Pixel mati.
 * - Halaman privat (dashboard, admin, mentor, checkout, auth, dsb) TIDAK dilacak:
 *   URL-nya bisa memuat ID user/transaksi, dan mayoritas user adalah siswa < 18 th.
 * - Event hanya membawa kategori umum (mis. tipe konten), tidak pernah
 *   email/nama/telepon/ID user.
 */

type Fbq = (...args: unknown[]) => void;

declare global {
  interface Window {
    fbq?: Fbq;
    _fbq?: Fbq;
  }
}

/**
 * SATU daftar rute yang tidak boleh sampai ke Meta: segmen pertama path. Diturunkan dari app/:
 * grup (protected), grup (auth), api, auth, r/[kode], dan latihan (URL sesi memuat ID).
 * Halaman baru yang butuh login atau memuat ID pribadi WAJIB ditambahkan (dijaga tests/meta-pixel.test.ts).
 */
const PREFIX_PRIVAT = [
  // area login
  "dashboard", "pengaturan", "profil",
  // siswa
  "checkout", "kelas", "latihan", "latihan-soal", "payment-status", "pembayaran", "referral",
  // mentor
  "honor", "kelas-saya", "review-konten", "siswa-binaan", "studio-soal", "ruang-mentor",
  // admin
  "analytics", "approval-mentor", "bank-soal", "kelola-assessment", "kelola-kelas", "kelola-konten",
  "kelola-paket-latihan", "pemetaan-prodi", "kelompok-prodi", "prodi",
  "impor-soal", "kode-promo", "leads", "manajemen-siswa", "materi-subtes", "penugasan-studio-soal", "riwayat-transaksi",
  "referral-tinjauan", "rekap-ambassador", "refund-pembayaran", "sesi-review", "undang-admin",
  // auth & API
  "login", "daftar", "daftar-admin", "forgot-password", "lengkapi-profil", "reset-password",
  "verifikasi", "auth", "api", "r",
] as const;

/** Halaman publik yang URL-nya memuat ID pribadi. */
const AWALAN_PRIVAT = ["/assessment/hasil"] as const;

/** ID Pixel valid (hanya digit) atau null kalau env kosong/tidak valid. */
export function parseMetaPixelId(raw: string | undefined): string | null {
  const id = (raw ?? "").trim();
  return /^\d{5,20}$/.test(id) ? id : null;
}

export function getMetaPixelId(): string | null {
  return parseMetaPixelId(process.env.NEXT_PUBLIC_META_PIXEL_ID);
}

export function isPathTrackable(pathname: string): boolean {
  const bagian = pathname.split("/").filter(Boolean);
  if (bagian.length === 0) return true; // beranda
  const path = `/${bagian.join("/")}`;
  if (AWALAN_PRIVAT.some((a) => path === a || path.startsWith(`${a}/`))) return false;
  return !(PREFIX_PRIVAT as readonly string[]).includes(bagian[0]);
}

/** Pixel mengirim document.referrer: jangan dimuat bila asalnya halaman privat situs ini. */
function referrerAman(referrer: string, origin: string): boolean {
  if (!referrer) return true;
  try {
    const asal = new URL(referrer);
    return asal.origin !== origin || isPathTrackable(asal.pathname);
  } catch {
    return false;
  }
}

/**
 * Base code Meta, dipasang hanya dari halaman publik. disablePushState mematikan PageView otomatis
 * fbevents saat URL berganti di sisi klien; autoConfig=false mematikan peristiwa otomatis (klik, metadata).
 */
function pasangPixel(pixelId: string): void {
  const antrean: unknown[][] = [];
  const fbq = ((...args: unknown[]) => {
    if (fbq.callMethod) fbq.callMethod(...args);
    else antrean.push(args);
  }) as Fbq & { callMethod?: Fbq; queue: unknown[][]; loaded: boolean; version: string; push: Fbq; disablePushState: boolean };
  fbq.queue = antrean;
  fbq.loaded = true;
  fbq.version = "2.0";
  fbq.push = fbq;
  fbq.disablePushState = true;
  window.fbq = fbq;
  window._fbq ??= fbq;
  const skrip = document.createElement("script");
  skrip.async = true;
  skrip.src = "https://connect.facebook.net/en_US/fbevents.js";
  document.head.appendChild(skrip);
  fbq("set", "autoConfig", false, pixelId);
  fbq("init", pixelId);
}

/** Dipanggil tiap path berganti: muat Pixel bila perlu, lalu kirim PageView hanya untuk halaman publik. */
export function kunjungiHalaman(pixelId: string, pathname: string): void {
  if (typeof window === "undefined" || !isPathTrackable(pathname)) return;
  if (!window.fbq) {
    if (!referrerAman(document.referrer, window.location.origin)) return;
    pasangPixel(pixelId);
  }
  trackPageView(pathname);
}

export function trackPageView(pathname: string): void {
  if (typeof window === "undefined" || !window.fbq) return;
  if (!isPathTrackable(pathname)) return;
  window.fbq("track", "PageView");
}

/** Peristiwa klik kustom, hanya nama peristiwa (tanpa parameter). */
export function trackKlik(nama: string): void {
  if (typeof window === "undefined" || !window.fbq) return;
  if (!isPathTrackable(window.location.pathname)) return;
  window.fbq("trackCustom", nama);
}

/** Lead dari klik daftar/klaim di halaman detail Beasiswa & Event. Hanya kategori umum. */
export function trackLead(params?: { kategori?: string }): void {
  if (typeof window === "undefined" || !window.fbq) return;
  if (!isPathTrackable(window.location.pathname)) return;
  if (params?.kategori) window.fbq("track", "Lead", { content_category: params.kategori });
  else window.fbq("track", "Lead");
}
