"use client";

import { useState } from "react";
import TampilanSoal from "@/components/studio-soal/TampilanSoal";
import TeksKaya from "@/components/studio-soal/TeksKaya";
import { barisIsi } from "@/lib/shared/latihan/klien";
import { petaGambarSoal } from "@/lib/shared/studio-soal/gambar";
import type { SoalMuatan } from "@/lib/latihan/muatan";
import type { PembahasanSoal } from "@/lib/ruangMentor/data";

/** Satu soal terbit (tanpa kunci). Kunci + pembahasan baru diminta saat tombol diklik, dan pembukaannya dicatat. */
export default function SoalRuang({ soal }: { soal: SoalMuatan }) {
  const [isi, setIsi] = useState<PembahasanSoal | null>(null);
  const [sibuk, setSibuk] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function buka() {
    setSibuk(true);
    setError(null);
    try {
      const res = await fetch("/api/ruang-mentor/pembahasan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ soalId: soal.soalId }),
      });
      const data = await res.json();
      if (data.success) setIsi(data.pembahasan);
      else setError(data.error ?? "Gagal memuat pembahasan.");
    } catch {
      setError("Gagal memuat pembahasan.");
    }
    setSibuk(false);
  }

  const gambar = isi ? petaGambarSoal(isi.konten, isi.media) : undefined;

  return (
    <li className="flex flex-col gap-4 rounded-[16px] border border-line bg-white p-4">
      <p className="text-sm font-semibold">Soal {soal.urutan}</p>
      <TampilanSoal
        mode="siswa"
        soal={{ tipe: soal.tipe, redaksi: soal.redaksi, konten: soal.konten }}
        stimulus={soal.bacaan}
        media={soal.media}
        terkunci
      />
      {isi ? (
        <div className="flex flex-col gap-3 rounded-[16px] border border-line bg-surface p-4 text-sm">
          <div>
            <p className="font-semibold">Jawaban yang benar</p>
            {barisIsi(isi.tipe, isi.konten, isi.kunci).map((b) => (
              <div key={b.label} className="flex flex-wrap items-baseline gap-x-2">
                {b.label ? <span className="text-muted">{b.label}:</span> : null}
                {b.kaya ? <TeksKaya teks={b.teks} gambar={gambar} sebaris /> : <span className="break-words">{b.teks}</span>}
              </div>
            ))}
          </div>
          <div>
            <p className="font-semibold">Pembahasan</p>
            <TeksKaya teks={isi.pembahasan} gambar={gambar} kosong="Pembahasan belum tersedia." />
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={buka}
          disabled={sibuk}
          className="min-h-11 self-start rounded-full border border-line px-5 text-sm font-semibold disabled:opacity-60"
        >
          {sibuk ? "Memuat..." : "Tampilkan pembahasan"}
        </button>
      )}
      {error ? <p className="text-sm text-danger">{error}</p> : null}
    </li>
  );
}
