import { hariIniWib, kontenMasihBuka, sudahLewatTenggat } from "@/lib/shared/kontenInfoTerbuka";

/** Filter daftar konten_info untuk halaman siswa /beasiswa-event (pencarian judul + jenis + status). Murni, tanpa efek samping. */
export interface KontenInfoFilterable {
  judul: string;
  tipe: string;
  status: string;
  deadline: string | null;
}

/**
 * Urutan tab "Semua" menurut status efektif: yang masih buka dulu (tenggat terdekat, tanpa tenggat sesudahnya),
 * lalu yang berakhir (tenggat lewat terbaru dulu). Yang ditutup sebelum tenggatnya tidak punya tanggal
 * berakhir, jadi paling bawah.
 */
function bandingkanStatusEfektif(a: KontenInfoFilterable, b: KontenInfoFilterable, hariIni: string): number {
  const buka = kontenMasihBuka(a, hariIni);
  if (buka !== kontenMasihBuka(b, hariIni)) return buka ? -1 : 1;
  if (buka) return (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999");
  const berakhir = (x: KontenInfoFilterable) => (sudahLewatTenggat(x.deadline, hariIni) ? (x.deadline ?? "") : "");
  return berakhir(b).localeCompare(berakhir(a));
}

export function filterKontenInfo<T extends KontenInfoFilterable>(
  items: T[],
  opsi: { search: string; tipe: string; status: string },
  hariIni: string = hariIniWib(),
): T[] {
  const q = opsi.search.trim().toLowerCase();
  const hasil = items.filter((item) => {
    if (q && !item.judul.toLowerCase().includes(q)) return false;
    if (opsi.tipe !== "semua" && item.tipe !== opsi.tipe) return false;
    // "aktif" = Masih Buka; "ditutup" = Berakhir (status ditutup ATAU tenggat lewat), sama dengan lencana kartu.
    if (opsi.status !== "semua" && kontenMasihBuka(item, hariIni) !== (opsi.status === "aktif")) return false;
    return true;
  });
  return opsi.status === "semua" ? hasil.sort((a, b) => bandingkanStatusEfektif(a, b, hariIni)) : hasil;
}
