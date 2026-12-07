/** Hal referral yang dipakai server maupun klien. */

/** Titipan kode dari tautan /r/[kode], dibaca server saat akun baru dibuat. */
export const COOKIE_REFERRAL = "dm_ref";
export const UMUR_COOKIE_REFERRAL_DETIK = 7 * 24 * 60 * 60;

export const PESAN_KODE_TIDAK_DIKENALI = "Kode referral tidak dikenali, kamu tetap bisa mendaftar.";
export const PESAN_KODE_GAGAL_DICATAT = "Kode referral gagal dicatat, kamu tetap sudah terdaftar.";

/** Bentuk baku: tanpa spasi tepi, huruf besar. null = tidak mungkin kode (termasuk karakter pola). */
export function bakukanKode(mentah: unknown): string | null {
  if (typeof mentah !== "string") return null;
  const kode = mentah.trim().toUpperCase();
  return /^[A-Z0-9]{1,30}$/.test(kode) ? kode : null;
}

export type SumberPoin = "siswa_diajak" | "mentor_bawa_siswa" | "mentor_direkrut" | "diajak";

export const LABEL_SUMBER_POIN: Record<SumberPoin, string> = {
  siswa_diajak: "Siswa yang kamu ajak",
  mentor_bawa_siswa: "Mentor membawa siswa baru",
  mentor_direkrut: "Mentor yang kamu rekrut",
  diajak: "Daftar pakai kode referral",
};

export const LABEL_STATUS_POIN = { tertunda: "Tertunda", cair: "Aktif", ditahan: "Ditahan", ditarik: "Ditarik" } as const;

export const KETERANGAN_STATUS_POIN: Partial<Record<keyof typeof LABEL_STATUS_POIN, string>> = {
  ditahan: "Sedang kami periksa. Biasanya selesai dalam beberapa hari.",
  ditarik: "Pembelian dikembalikan, jadi poin ini ditarik.",
};

export function alasanPoinTertunda(nama: string, pertemuanMinimum: number): string {
  return `menunggu ${nama} menyelesaikan ${pertemuanMinimum} pertemuan`;
}
