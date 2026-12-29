/**
 * Data kartu rekomendasi kelas, dipakai SEMUA tempat yang menyarankan kelas (components/program/RekomendasiKelas.tsx).
 * Harga memakai helper yang sama dengan kartu /program (KelasCardMeta): `ringkasanHargaKartu` untuk "Mulai dari"
 * kelas private online, selain itu harga setelah diskon kelas.
 *
 * Panggil HANYA di server (saklar SESI_PILIHAN_AKTIF dibaca dari env); hasilnya teks jadi, aman dikirim ke klien.
 */
import type { KelasCardPreview } from "@/lib/dashboard/getProgramData";
import { hargaCoretTampil } from "./hargaCoret";
import { ringkasanHargaKartu } from "./kartuHargaMulai";
import { formatRupiah } from "./kelasDiskon";
import { sesiPilihanAktif } from "./sesiPilihanFlag";

export const MAKS_KELAS_REKOMENDASI = 5;

export interface KartuRekomendasi {
  id: string;
  nama: string;
  /** Deskripsi kelas; bila kosong, daftar subtesnya. */
  deskripsi: string;
  /** Sudah diformat rupiah. */
  hargaMulai: string;
  /** Harga coret, sudah diformat rupiah. */
  hargaCoret?: string;
  /** Penanda pada kartu, mis. "Menunggu pembayaran". */
  status?: string;
}

/** Kelas penuh atau pendaftarannya ditutup tidak disarankan (kartunya tidak punya penanda status). */
export const bisaDitawarkan = (k: Pick<KelasCardPreview, "kapasitasInfo">): boolean =>
  !k.kapasitasInfo.penuh && !k.kapasitasInfo.ditutup;

/**
 * Maksimal 5 kartu, urutan masukan dipertahankan. `menunggu` = kelas yang pembayarannya masih menunggu: diberi label
 * dan tetap tampil walau penuh/ditutup (kursinya bisa jadi milik pendaftaran itu sendiri).
 */
export function kartuRekomendasi(
  kelas: readonly KelasCardPreview[],
  subtesPerKelas?: ReadonlyMap<string, readonly string[]>,
  menunggu?: ReadonlySet<string>,
): KartuRekomendasi[] {
  const aktif = sesiPilihanAktif();
  return kelas
    .filter((k) => menunggu?.has(k.id) || bisaDitawarkan(k))
    .slice(0, MAKS_KELAS_REKOMENDASI)
    .map((k) => {
      const mulai = ringkasanHargaKartu({
        aktif,
        tipeKelas: k.tipeKelas,
        modeKelas: k.modePembelajaran,
        harga: k.harga,
        hargaSetelahDiskon: k.hargaSetelahDiskon,
        jumlahSesi: k.jumlahSesi,
        hargaCoret: k.hargaCoret,
      });
      const coretPaket = hargaCoretTampil({
        hargaCoret: k.hargaCoret,
        mulaiDari: false,
        tipeKelas: k.tipeKelas,
        modeKelas: k.modePembelajaran,
        harga: k.harga,
        hargaSetelahDiskon: k.hargaSetelahDiskon,
        jumlahSesi: k.jumlahSesi,
      });
      const coret = mulai ? mulai.mulaiCoret : coretPaket === null ? null : formatRupiah(coretPaket);
      return {
        id: k.id,
        nama: k.nama,
        deskripsi: k.deskripsi?.trim() || subtesPerKelas?.get(k.id)?.join(", ") || k.subtesNama || "",
        hargaMulai: mulai?.mulaiDari ?? formatRupiah(k.hargaSetelahDiskon),
        ...(coret ? { hargaCoret: coret } : {}),
        ...(menunggu?.has(k.id) ? { status: "Menunggu pembayaran" } : {}),
      };
    });
}
