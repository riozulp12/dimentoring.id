import TeksKaya from "@/components/studio-soal/TeksKaya";
import type { SoalMuatan } from "@/lib/latihan/muatan";
import { barisIsi } from "@/lib/shared/latihan/klien";
import { petaGambarSoal } from "@/lib/shared/studio-soal/gambar";

/** Benar/salah, jawaban siswa, kunci, dan pembahasan SATU soal yang sudah dijawab. */
export default function HasilSoal({ soal }: { soal: SoalMuatan }) {
  const { hasil, tipe, konten } = soal;
  if (!hasil) return null;
  const gambar = petaGambarSoal(konten, soal.media);

  const blok = (judul: string, sumber: unknown) => (
    <div>
      <p className="font-semibold">{judul}</p>
      {barisIsi(tipe, konten, sumber).map((b) => (
        <div key={b.label} className="flex flex-wrap items-baseline gap-x-2">
          {b.label ? <span className="text-muted">{b.label}:</span> : null}
          {b.kaya ? <TeksKaya teks={b.teks} gambar={gambar} sebaris /> : <span className="break-words">{b.teks}</span>}
        </div>
      ))}
    </div>
  );

  return (
    <div
      className={`flex flex-col gap-3 rounded-[16px] border p-4 text-sm text-black ${
        hasil.benar ? "border-success-line bg-success-soft" : "border-danger-line bg-danger-soft"
      }`}
    >
      <p className={`text-lg font-bold ${hasil.benar ? "text-success" : "text-danger"}`}>
        {hasil.benar ? "✓ Benar!" : "✗ Belum tepat"}
      </p>
      {blok("Jawabanmu", hasil.jawaban)}
      {blok("Jawaban yang benar", hasil.kunci)}
      <div>
        <p className="font-semibold">Pembahasan</p>
        <TeksKaya teks={hasil.pembahasan} gambar={gambar} kosong="Pembahasan belum tersedia." />
      </div>
    </div>
  );
}
