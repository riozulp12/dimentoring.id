"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import HasilSoal from "@/components/latihan/HasilSoal";
import TampilanSoal from "@/components/studio-soal/TampilanSoal";
import Button from "@/components/ui/Button";
import { buttonClassName } from "@/components/ui/buttonClassName";
import type { SoalMuatan } from "@/lib/latihan/muatan";
import type { SesiMuatan } from "@/lib/latihan/server";
import { jawabanLengkap, kirimJson, PESAN_PUTUS, PESAN_STOK_MENIPIS, type JawabanSiswa } from "@/lib/shared/latihan/klien";

const pertamaBelumDijawab = (soal: SoalMuatan[]) => soal.findIndex((s) => !s.dijawab);

const lembar = (s: SoalMuatan) => ({ tipe: s.tipe, redaksi: s.redaksi, konten: s.konten });

/** Satu soal per layar; sesudah soal terakhir tampil hasil. Muat ulang = lanjut dari soal yang belum dijawab. */
export default function LatihanSesi({
  sesi,
  tautanKonsultasi,
  stokMenipis = false,
}: {
  sesi: SesiMuatan;
  tautanKonsultasi: string;
  stokMenipis?: boolean;
}) {
  const [soal, setSoal] = useState(sesi.soal);
  // -1 = layar hasil.
  const [posisi, setPosisi] = useState(() => pertamaBelumDijawab(sesi.soal));
  const [jawaban, setJawaban] = useState<JawabanSiswa | null>(null);
  const [mengirim, setMengirim] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const judul = useRef<HTMLHeadingElement>(null);
  const kotakHasil = useRef<HTMLDivElement>(null);
  const berpindah = useRef(false);

  const kini = posisi >= 0 ? soal[posisi] : null;
  const terjawab = kini?.dijawab === true;

  // Fokus hanya dipindah sesudah tindakan siswa, tidak saat halaman pertama dibuka.
  useEffect(() => {
    if (!berpindah.current) return;
    if (terjawab) kotakHasil.current?.focus();
    else {
      judul.current?.focus();
      window.scrollTo({ top: 0 });
    }
  }, [posisi, terjawab]);

  async function jawab() {
    if (!kini || !jawaban) return;
    setMengirim(true);
    setGalat(null);
    const r = await kirimJson(fetch.bind(window), `/api/latihan/${sesi.sesiId}/jawab`, { soalId: kini.soalId, jawaban });
    const isi = r?.body as { soal?: SoalMuatan; error?: string; kode?: string } | null | undefined;
    // Sudah dijawab di tab lain: ambil keadaan terbaru dari server.
    if (isi?.kode === "sudah_dijawab") return window.location.reload();
    const baru = r?.status === 200 ? isi?.soal : undefined;
    if (baru) {
      berpindah.current = true;
      setSoal((lama) => lama.map((s) => (s.soalId === baru.soalId ? baru : s)));
    } else {
      setGalat(r ? (isi?.error ?? "Jawaban belum terkirim. Coba lagi, ya.") : PESAN_PUTUS);
    }
    setMengirim(false);
  }

  function lanjut() {
    berpindah.current = true;
    setJawaban(null);
    setPosisi(pertamaBelumDijawab(soal));
  }

  if (!kini) {
    const benar = soal.filter((s) => s.hasil?.benar).length;
    return (
      <div className="flex flex-col gap-5">
        <div className="flex flex-col items-center gap-1 rounded-[20px] border border-primary-line bg-primary-soft p-6 text-center">
          <h1 ref={judul} tabIndex={-1} className="text-lg font-semibold text-black outline-none">
            Hasil latihan {sesi.subtes.nama}
          </h1>
          <p className="text-4xl font-bold text-primary">{`${benar} dari ${soal.length}`}</p>
          <p className="text-sm text-black">jawabanmu benar</p>
        </div>

        {stokMenipis ? (
          <p className="rounded-[16px] border border-primary-line bg-primary-soft p-4 text-sm text-black">{PESAN_STOK_MENIPIS}</p>
        ) : null}

        <ol className="flex flex-col gap-3">
          {soal.map((s) => (
            <li key={s.soalId}>
              <details className="rounded-[16px] border border-line bg-white" open={!s.hasil?.benar}>
                <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-3 px-4 py-3 text-sm font-semibold">
                  <span>Soal {s.urutan}</span>
                  <span className={s.hasil?.benar ? "text-success" : "text-danger"}>{s.hasil?.benar ? "✓ Benar" : "✗ Salah"}</span>
                </summary>
                <div className="flex flex-col gap-4 border-t border-line p-4">
                  <TampilanSoal mode="siswa" soal={lembar(s)} stimulus={s.bacaan} media={s.media} jawaban={s.hasil?.jawaban} terkunci />
                  <HasilSoal soal={s} />
                </div>
              </details>
            </li>
          ))}
        </ol>

        <div className="flex flex-col gap-3 rounded-[20px] border border-line bg-surface p-4">
          <Link href="/latihan" className={buttonClassName({ size: "lg", className: "w-full" })}>
            Latihan lagi
          </Link>
          <p className="text-center text-sm text-black">Masih bingung? Ngobrol saja dengan tim Dimentoring.</p>
          <a
            href={tautanKonsultasi}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClassName({ variant: "secondary", size: "lg", className: "w-full" })}
          >
            Konsultasi lewat WhatsApp
          </a>
        </div>
      </div>
    );
  }

  const adaLagi = pertamaBelumDijawab(soal) !== -1;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <p className="text-sm text-muted">{sesi.subtes.nama}</p>
        <h1 ref={judul} tabIndex={-1} className="text-lg font-semibold text-black outline-none">
          {`Soal ${posisi + 1} dari ${soal.length}`}
        </h1>
        <div aria-hidden="true" className="h-2 w-full overflow-hidden rounded-full bg-chip">
          <div
            className="h-full rounded-full bg-primary transition-[width]"
            style={{ width: `${(soal.filter((s) => s.dijawab).length / soal.length) * 100}%` }}
          />
        </div>
      </div>

      {/* form: tombol Enter di kotak isian ikut mengirim jawaban. */}
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!terjawab && !mengirim && jawabanLengkap(kini.tipe, kini.konten, jawaban)) jawab();
        }}
      >
        <TampilanSoal
          key={kini.soalId}
          mode="siswa"
          soal={lembar(kini)}
          stimulus={kini.bacaan}
          media={kini.media}
          jawaban={kini.hasil?.jawaban}
          onUbah={setJawaban}
          terkunci={terjawab || mengirim}
        />

        {/* Wadah aria-live selalu ada supaya hasil yang baru masuk dibacakan. */}
        <div ref={kotakHasil} tabIndex={-1} aria-live="polite" className="outline-none empty:hidden">
          {terjawab ? <HasilSoal soal={kini} /> : null}
        </div>

        <p role="alert" className="text-sm text-danger empty:hidden">
          {galat}
        </p>

        {terjawab ? (
          <Button key="lanjut" type="button" size="lg" className="w-full" onClick={lanjut}>
            {adaLagi ? "Lanjut" : "Lihat hasil"}
          </Button>
        ) : (
          <Button key="jawab" type="submit" size="lg" className="w-full" disabled={mengirim || !jawabanLengkap(kini.tipe, kini.konten, jawaban)}>
            {mengirim ? "Mengirim…" : "Jawab"}
          </Button>
        )}
      </form>
    </div>
  );
}
