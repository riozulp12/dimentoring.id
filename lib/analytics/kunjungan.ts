/** Satu sinyal "kunjungan" per sesi browser (flag sessionStorage, tanpa cookie). Sisi klien. */
export const KUNCI_KUNJUNGAN = "kunjungan_terkirim";

/** Halaman Admin dan Mentor: tidak dihitung. Dijaga tests/pengunjung.test.ts terhadap folder app/. */
export const HALAMAN_STAF = [
  "analytics", "approval-mentor", "bank-soal", "impor-soal", "kelola-assessment", "kelola-kelas", "kelola-konten",
  "kelola-paket-latihan", "kelompok-prodi", "kode-promo", "leads", "manajemen-siswa", "materi-subtes", "pemetaan-prodi",
  "penugasan-studio-soal", "prodi", "referral-tinjauan", "refund-pembayaran", "rekap-ambassador", "riwayat-transaksi",
  "sesi-review", "undang-admin",
  "honor", "kelas-saya", "review-konten", "ruang-mentor", "siswa-binaan", "studio-soal",
  "dashboard/admin", "dashboard/mentor",
];

export const halamanStaf = (pathname: string) =>
  HALAMAN_STAF.some((h) => pathname === `/${h}` || pathname.startsWith(`/${h}/`));

export function kirimKunjungan(
  pathname: string,
  nav: { globalPrivacyControl?: boolean; doNotTrack?: string | null },
  simpanan: Pick<Storage, "getItem" | "setItem">,
  kirim: () => void,
): void {
  // Sinyal privasi dihormati: tidak mengirim apa pun.
  if (nav.globalPrivacyControl === true || nav.doNotTrack === "1" || halamanStaf(pathname)) return;
  try {
    if (simpanan.getItem(KUNCI_KUNJUNGAN)) return;
    simpanan.setItem(KUNCI_KUNJUNGAN, "1");
  } catch {
    return; // Tanpa sessionStorage tiap muatan akan terhitung; lebih baik tidak dihitung.
  }
  kirim();
}
