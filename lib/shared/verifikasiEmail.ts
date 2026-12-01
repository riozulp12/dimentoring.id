/** Verifikasi email — konstanta & tafsir respons yang dipakai browser dan server. */

export const JEDA_KIRIM_ULANG_DETIK = 60;
export const MASA_TAUTAN_JAM = 24;
export const PESAN_PERLU_VERIFIKASI = "Verifikasi emailmu dulu supaya bisa latihan, ya.";

export interface HasilKirimUlang {
  ok: boolean;
  pesan: string;
  /** true = jalankan hitung mundur sebelum boleh menekan lagi. */
  jeda: boolean;
}

/** Terjemahkan respons POST /api/auth/verifikasi/kirim-ulang. status 0 = jaringan putus. */
export function tafsirKirimUlang(status: number, body: unknown): HasilKirimUlang {
  const b = (typeof body === "object" && body !== null ? body : {}) as { message?: unknown; error?: unknown; kode?: unknown };
  const teks = (v: unknown, cadangan: string) => (typeof v === "string" ? v : cadangan);
  if (status === 200) return { ok: true, pesan: teks(b.message, "Tautannya sudah kami kirim."), jeda: true };
  return { ok: false, pesan: teks(b.error, "Email belum terkirim. Coba lagi sebentar, ya."), jeda: b.kode === "jeda" };
}
