import Link from "next/link";
import { HargaRingkas } from "@/components/program/HargaMulaiDari";
import { buttonClassName } from "@/components/ui/buttonClassName";
import { MAKS_KELAS_REKOMENDASI, type KartuRekomendasi } from "@/lib/shared/kartuRekomendasi";
import { hrefKelasJualan } from "@/lib/shared/kelasHref";

/**
 * Daftar rekomendasi kelas: SATU bentuk kartu untuk semua tempat (bagian teks kartu /program, tanpa gambar),
 * maksimal 5 kartu. Judul section dan "Lihat semua" milik pemanggil (KepalaRekomendasi). Kosong = tidak dirender.
 * Aman dipakai di komponen klien; isinya disiapkan server (lib/shared/kartuRekomendasi.ts).
 */
export default function RekomendasiKelas({ kelas, satuKolom = false }: { kelas: KartuRekomendasi[]; satuKolom?: boolean }) {
  if (kelas.length === 0) return null;
  return (
    // Kartu pada satu baris grid sama tinggi; tombol menempel di dasar (mt-auto).
    <ul className={satuKolom ? "flex flex-col gap-3" : "grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3"}>
      {kelas.slice(0, MAKS_KELAS_REKOMENDASI).map((k) => (
        <li
          key={k.id}
          className="relative flex min-w-0 flex-col gap-1.5 rounded-[20px] border-[0.8px] border-[#E3E3E3] bg-white p-4 shadow-[1px_2px_4px_0px_rgba(0,0,0,0.1)] transition-shadow hover:shadow-[1px_2px_8px_0px_rgba(0,0,0,0.15)]"
        >
          {k.status ? <span className="w-fit rounded-full bg-[#FFF5BA] px-3 py-1 text-xs font-medium text-[#988101]">{k.status}</span> : null}
          <p className="line-clamp-2 text-base leading-[1.5] font-semibold tracking-[-0.36px] break-words text-black">{k.nama}</p>
          {k.deskripsi ? <p className="line-clamp-2 text-sm break-words text-[#7E7C7C]">{k.deskripsi}</p> : null}
          <HargaRingkas label="Mulai dari" angka={k.hargaMulai} coret={k.hargaCoret} />
          {/* after:inset-0 = seluruh kartu bisa diklik. Gaya tombol ada di span: drop-shadow (filter) pada <a> akan
              mengurung after:inset-0 di dalam tombol. */}
          <Link href={hrefKelasJualan(k.id)} className="mt-auto block rounded-[18px] pt-2 after:absolute after:inset-0">
            <span className={buttonClassName({ size: "lg", className: "relative z-10 w-full" })}>Lihat kelas →</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
