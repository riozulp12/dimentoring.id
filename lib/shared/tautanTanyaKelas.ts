import { BASE_URL_BAWAAN, TAUTAN_WA } from "@/lib/email/layoutEmail";

/** Tautan WhatsApp admin untuk satu kelas. Pesannya hanya judul dan URL publik kelas, tanpa data pengguna. */
export function tautanTanyaKelas(kelasId: string, judul: string): string {
  const pesan = `Halo Dimentoring, saya mau tanya tentang kelas ${judul}. ${BASE_URL_BAWAAN}/program/kelas/${encodeURIComponent(kelasId)}`;
  return `${TAUTAN_WA}?text=${encodeURIComponent(pesan)}`;
}
