import "server-only";
import { after } from "next/server";

/**
 * Jalankan pekerjaan SETELAH respons terkirim (after() dari Next; di Vercel memakai
 * waitUntil). Kegagalan hanya dicatat. Di luar lingkup permintaan Next (mis. tes
 * yang memanggil handler langsung) after() melempar galat; pekerjaan lalu berjalan
 * di latar dengan semantik yang sama (respons tidak menunggunya) dan bisa ditunggu
 * lewat tungguKerjaLatar().
 */
const berjalan = new Set<Promise<void>>();

export function setelahRespons(kerja: () => Promise<void>): void {
  const bungkus = async () => {
    try {
      await kerja();
    } catch (error) {
      console.error("[setelahRespons] pekerjaan latar gagal:", error);
    }
  };
  try {
    after(bungkus);
  } catch {
    const p: Promise<void> = bungkus().finally(() => berjalan.delete(p));
    berjalan.add(p);
  }
}

/** Untuk tes: tunggu semua pekerjaan latar yang berjalan di luar lingkup permintaan. */
export const tungguKerjaLatar = () => Promise.allSettled([...berjalan]).then(() => undefined);
