/** Logika murni CRM Leads (Analytics > Leads). Dipakai server dan tab Admin. */

export const STATUS_KONTAK = [
  "belum_dihubungi",
  "sudah_dihubungi",
  "belum_balas",
  "tertarik",
  "tidak_tertarik",
  "sudah_beli",
  "minta_berhenti",
] as const;
export type StatusKontak = (typeof STATUS_KONTAK)[number];

export const STATUS_KONTAK_LABEL: Record<StatusKontak, string> = {
  belum_dihubungi: "Belum dihubungi",
  sudah_dihubungi: "Sudah dihubungi",
  belum_balas: "Belum balas",
  tertarik: "Tertarik",
  tidak_tertarik: "Tidak tertarik",
  sudah_beli: "Sudah beli",
  minta_berhenti: "Minta berhenti",
};

export const SEGMEN = ["semua", "belum_lengkap", "baru", "asesmen", "beli"] as const;
export type Segmen = (typeof SEGMEN)[number];

export const SEGMEN_LABEL: Record<Segmen, string> = {
  semua: "Semua",
  belum_lengkap: "Belum lengkap",
  baru: "Baru daftar",
  asesmen: "Sudah isi assessment",
  beli: "Sudah beli atau aktif",
};

export const CATATAN_KONTAK_MAX = 300;
export const TEMPLAT_NAMA_MAX = 80;
export const TEMPLAT_ISI_MAX = 1000;
export const TEMPLAT_KODE_RE = /^[a-z0-9_]{2,40}$/;

export interface TemplatWa {
  kode: string;
  nama: string;
  isi: string;
  aktif: boolean;
  urutan: number;
}

/** Baris tabel. Nomor penuh sengaja tidak pernah dikirim ke browser. */
export interface BarisCrm {
  kunci: string; // "u:<userId>" atau "l:<leadId>"
  nama: string;
  noWaSamar: string | null;
  jalur: string | null;
  labelHasil: string | null;
  status: StatusKontak;
  catatan: string | null;
  dihubungiTerakhir: string | null;
  notifWaMati: boolean;
}

/** 6281234567890 -> 0812*****890 */
export function samarkanNoWa(noWa: string): string {
  const lokal = noWa.startsWith("62") ? `0${noWa.slice(2)}` : noWa;
  if (lokal.length <= 7) return "*".repeat(lokal.length);
  return `${lokal.slice(0, 4)}${"*".repeat(lokal.length - 7)}${lokal.slice(-3)}`;
}

/** Alasan tombol Hubungi nonaktif; null = boleh dihubungi. */
export function alasanTakBisaHubungi(b: Pick<BarisCrm, "status" | "noWaSamar" | "notifWaMati">): string | null {
  if (b.status === "minta_berhenti") return "Siswa minta berhenti dihubungi.";
  if (b.notifWaMati) return "Siswa mematikan notifikasi WhatsApp.";
  if (!b.noWaSamar) return "Nomor WhatsApp belum diisi atau tidak sah.";
  return null;
}

export function isiTemplat(isi: string, nilai: { nama: string; kelas: string; tautan: string }): string {
  // Fungsi pengganti: "$&" di dalam nama tidak boleh ditafsirkan.
  return isi.replace(/\{(nama|kelas|tautan)\}/g, (_, k: "nama" | "kelas" | "tautan") => nilai[k]);
}

/** noWa wajib sudah 62xx (lib/shared/noWa.ts). */
export function urlWa(noWa: string, pesan: string): string {
  return `https://wa.me/${noWa}?text=${encodeURIComponent(pesan)}`;
}
