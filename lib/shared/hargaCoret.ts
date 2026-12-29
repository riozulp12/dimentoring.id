/**
 * Harga coret kelas (`kelas.harga_coret`): harga paket penuh NORMAL sebelum potongan, satuan sama dengan kelas.harga.
 * HANYA tampilan pemasaran — jangan dipakai di checkout, pembayaran, honor, laporan, diskon, atau kupon.
 * Fungsi murni.
 */
import { hargaMulaiDari } from "./hargaSesi";
import { kelasPrivateOnline } from "./marginKelas";

/**
 * Angka coret yang boleh tampil di samping harga utama; null = jangan tampilkan.
 * Bila harga utama = "Mulai dari" (private online, saklar hidup), coretnya dihitung dengan aturan yang SAMA
 * (1 sesi, 1 subtes) dari harga_coret; selain itu harga_coret dibandingkan dengan harga setelah diskon.
 * Harus LEBIH BESAR dari harga yang tampil.
 */
export function hargaCoretTampil(input: {
  hargaCoret: number | null | undefined;
  /** true = harga utama adalah "Mulai dari". */
  mulaiDari: boolean;
  tipeKelas: string | null | undefined;
  modeKelas: string | null | undefined;
  harga: number;
  hargaSetelahDiskon: number;
  jumlahSesi: number | null | undefined;
}): number | null {
  const coret = input.hargaCoret;
  if (typeof coret !== "number" || !Number.isInteger(coret) || coret <= 0) return null;
  if (!input.mulaiDari || !kelasPrivateOnline(input.tipeKelas, input.modeKelas)) {
    return coret > input.hargaSetelahDiskon ? coret : null;
  }
  if (typeof input.jumlahSesi !== "number") return null;
  const jumlahSesiKelas = input.jumlahSesi;
  const tampil = hargaMulaiDari({ hargaNormal: input.harga, hargaAktif: input.hargaSetelahDiskon, jumlahSesiKelas });
  const acuan = hargaMulaiDari({ hargaNormal: coret, hargaAktif: coret, jumlahSesiKelas });
  return tampil.valid && acuan.valid && acuan.harga > tampil.harga ? acuan.harga : null;
}
