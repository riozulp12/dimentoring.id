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
export const TEMPLAT_NAMA_MAX = 60;
export const TEMPLAT_ISI_MAX = 600;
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

export const PENAMPUNG = ["{nama}", "{kelas}", "{tautan}"] as const;

/** Data fiktif untuk pratinjau templat; jangan diganti data siswa asli. */
export const CONTOH_PRATINJAU = { nama: "Rani", kelas: "Kelas SNBT Intensif", tautan: "https://dimentoring.id" };

/** Alasan templat ditolak; null = sah. Dipakai server (penentu) dan form. */
export function validasiTemplat(nama: string, isi: string): string | null {
  if (!nama.trim() || [...nama.trim()].length > TEMPLAT_NAMA_MAX) return `Nama wajib, maksimal ${TEMPLAT_NAMA_MAX} karakter.`;
  if (!isi.trim() || [...isi.trim()].length > TEMPLAT_ISI_MAX) return `Isi wajib, maksimal ${TEMPLAT_ISI_MAX} karakter.`;
  // Kurawal yang tersisa sesudah penampung sah dibuang = penampung asing atau salah ketik.
  if (/[{}]/.test(isi.replace(/\{(nama|kelas|tautan)\}/g, ""))) return `Penampung yang diizinkan hanya ${PENAMPUNG.join(" ")}.`;
  return null;
}

/** Hanya untuk peringatan; templat tanpa kalimat ini tetap boleh disimpan. */
export const adaKalimatBerhenti = (isi: string) => /balas\s+\W*berhenti/i.test(isi);

export const urutkanTemplat = (daftar: TemplatWa[]) => [...daftar].sort((a, b) => a.urutan - b.urutan || a.kode.localeCompare(b.kode));

/** Isi dropdown "Templat pesan". */
export const templatAktif = (daftar: TemplatWa[]) => urutkanTemplat(daftar).filter((t) => t.aktif);

/** Geser satu templat; hasilnya hanya baris yang nomor urutnya berubah. */
export function geserTemplat(daftar: TemplatWa[], kode: string, arah: -1 | 1): TemplatWa[] {
  const urut = urutkanTemplat(daftar);
  const i = urut.findIndex((t) => t.kode === kode);
  const j = i + arah;
  if (i < 0 || j < 0 || j >= urut.length) return [];
  [urut[i], urut[j]] = [urut[j], urut[i]];
  return urut.flatMap((t, n) => (t.urutan === n + 1 ? [] : [{ ...t, urutan: n + 1 }]));
}

/** Kode internal templat baru, diturunkan dari nama dan tidak menimpa yang ada. */
export function kodeTemplatBaru(nama: string, dipakai: string[]): string {
  const dasar = nama.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 36);
  const awal = dasar.length >= 2 ? dasar : "templat";
  let kode = awal;
  for (let n = 2; dipakai.includes(kode); n += 1) kode = `${awal}_${n}`;
  return kode;
}
