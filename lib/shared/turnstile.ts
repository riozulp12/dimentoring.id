/**
 * Opsi widget Cloudflare Turnstile — modul MURNI. Token sekali pakai: saat
 * kedaluwarsa atau galat, token dikosongkan dan widget direset.
 */

export const PESAN_CAPTCHA_KEDALUWARSA = "Pemeriksaan keamanannya kedaluwarsa. Kami ulang sebentar, ya.";
export const PESAN_CAPTCHA_GALAT = "Pemeriksaan keamanan belum berhasil. Kami coba lagi, ya.";
export const PESAN_CAPTCHA_BUNTU = "Pemeriksaan keamanan tetap gagal. Muat ulang halaman atau daftar dengan Google.";

/** Reset otomatis dibatasi supaya galat yang menetap tidak berputar tanpa henti. */
const MAKS_ULANG = 3;

/** Lebar minimum widget "flexible" menurut Cloudflare. */
const LEBAR_MINIMUM = 300;

export function opsiTurnstile(
  sitekey: string,
  aksi: { onToken: (token: string | null) => void; onMasalah: (pesan: string | null) => void; ulang: () => void },
  /** Lebar wadah dalam px; lebih sempit dari minimum = ukuran ringkas (150px). */
  lebarWadah = LEBAR_MINIMUM,
) {
  let sudahUlang = 0;
  const bermasalah = (pesan: string) => () => {
    aksi.onToken(null);
    if (sudahUlang >= MAKS_ULANG) {
      aksi.onMasalah(PESAN_CAPTCHA_BUNTU);
    } else {
      sudahUlang += 1;
      aksi.onMasalah(pesan);
      aksi.ulang();
    }
    return true;
  };
  return {
    sitekey,
    size: lebarWadah < LEBAR_MINIMUM ? ("compact" as const) : ("flexible" as const),
    language: "id",
    theme: "light" as const,
    callback: (token: string) => {
      aksi.onMasalah(null);
      aksi.onToken(token);
    },
    "expired-callback": bermasalah(PESAN_CAPTCHA_KEDALUWARSA),
    "timeout-callback": bermasalah(PESAN_CAPTCHA_KEDALUWARSA),
    "error-callback": bermasalah(PESAN_CAPTCHA_GALAT),
  };
}
