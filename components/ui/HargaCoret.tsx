/** Harga acuan dicoret, abu-abu — satu gaya untuk kartu paket latihan dan kelas. `teks` sudah diformat rupiah. */
export default function HargaCoret({ teks }: { teks: string }) {
  return <span className="text-sm whitespace-nowrap text-[#7E7C7C] line-through">{teks}</span>;
}
