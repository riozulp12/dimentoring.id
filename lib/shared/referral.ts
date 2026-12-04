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
