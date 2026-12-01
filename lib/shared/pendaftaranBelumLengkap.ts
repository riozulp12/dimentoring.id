/**
 * Akun yang berhenti sebelum punya peran (users tanpa baris user_roles) —
 * bentuk data & teks yang dipakai server maupun tampilan Admin.
 */

export const AKHIRAN_AKUN_UJI = "@example.com";
export const BATAS_BELUM_LENGKAP = 200;

/** Hanya yang ditampilkan. Nomor WA hanya ikut di dalam tautannya. */
export interface PendaftarTertahan {
  nama: string | null;
  email: string;
  dibuatTeks: string;
  lalu: string;
  sumber: string | null;
  tautanWa: string | null;
  mintaHapus: boolean;
  akunUji: boolean;
}

/** `jumlah` = akun tertahan di luar akun uji (bisa lebih besar dari daftar yang dikirim). */
export type DataBelumLengkap = { ok: true; items: PendaftarTertahan[]; jumlah: number } | { ok: false };

/** Nomor seluler Indonesia dalam format 62…, atau null bila tidak bisa dipakai. */
export function nomorWa(mentah: string | null | undefined): string | null {
  const angka = (mentah ?? "").replace(/\D/g, "").replace(/^(62)?0*/, "");
  return /^8\d{7,12}$/.test(angka) ? `62${angka}` : null;
}

export function tautanWa(noWa: string | null | undefined, nama: string | null): string | null {
  const nomor = nomorWa(noWa);
  if (!nomor) return null;
  const sapaan = nama ? `Halo ${nama}` : "Halo";
  const pesan = `${sapaan}, kami lihat pendaftaran kamu di Dimentoring belum selesai. Ada yang bisa kami bantu?`;
  return `https://wa.me/${nomor}?text=${encodeURIComponent(pesan)}`;
}

const FORMAT_WIB = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function waktuWib(iso: string): string {
  const bagian = Object.fromEntries(FORMAT_WIB.formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
  return `${bagian.day} ${bagian.month} ${bagian.year}, ${bagian.hour}.${bagian.minute} WIB`;
}

export function waktuLalu(iso: string, kini: Date = new Date()): string {
  const jam = Math.floor((kini.getTime() - new Date(iso).getTime()) / 3_600_000);
  if (jam < 1) return "kurang dari 1 jam lalu";
  return jam < 24 ? `${jam} jam lalu` : `${Math.floor(jam / 24)} hari lalu`;
}
