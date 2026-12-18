"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import HasilSoal from "@/components/latihan/HasilSoal";
import { PanelPenawaran, RekomendasiHasil } from "@/components/latihan/PenawaranLatihan";
import PanelNomor from "@/components/latihan/PanelNomor";
import TinjauanSoal from "@/components/latihan/TinjauanSoal";
import TampilanSoal from "@/components/studio-soal/TampilanSoal";
import Button from "@/components/ui/Button";
import { buttonClassName } from "@/components/ui/buttonClassName";
import type { SoalMuatan } from "@/lib/latihan/muatan";
import type { SesiMuatan } from "@/lib/latihan/server";
import { jawabanLengkap, kirimJson, PESAN_PUTUS, PESAN_STOK_MENIPIS, type JawabanSiswa } from "@/lib/shared/latihan/klien";
import type { PenawaranHasil } from "@/lib/shared/latihan/titikMasuk";

const pertamaBelumDijawab = (soal: SoalMuatan[]) => soal.findIndex((s) => !s.dijawab);

const lembar = (s: SoalMuatan) => ({ tipe: s.tipe, redaksi: s.redaksi, konten: s.konten });

/** Satu soal per layar; sesudah soal terakhir tampil hasil. Muat ulang = lanjut dari soal yang belum dijawab. */
export default function LatihanSesi({
  sesi,
  tautanKonsultasi,
  hrefPilih = "/latihan/subtes",
  stokMenipis = false,
  penawaranAwal = null,
}: {
  sesi: SesiMuatan;
  tautanKonsultasi: string;
  hrefPilih?: string;
  stokMenipis?: boolean;
  /** Hanya untuk uji tampilan; di pemakaian nyata penawaran diminta ke server saat layar hasil terbuka. */
  penawaranAwal?: PenawaranHasil | null;
}) {
  const [soal, setSoal] = useState(sesi.soal);
  // -1 = layar hasil.
  const [posisi, setPosisi] = useState(() => pertamaBelumDijawab(sesi.soal));
  const [jawaban, setJawaban] = useState<JawabanSiswa | null>(null);
  const [mengirim, setMengirim] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const judul = useRef<HTMLHeadingElement>(null);
  const kotakHasil = useRef<HTMLDivElement>(null);
  // Tindakan siswa terakhir: menentukan ke mana fokus dipindah.
  const berpindah = useRef<"jawab" | "pindah" | null>(null);

  // Penawaran paket & kelas: diputuskan server (bendera, peran, kepemilikan), diminta sekali saat layar hasil terbuka.
  const [penawaran, setPenawaran] = useState<PenawaranHasil | null>(penawaranAwal);
  const lihatHasil = posisi < 0;
  useEffect(() => {
    if (!lihatHasil) return;
    let batal = false;
    fetch(`/api/latihan/${sesi.sesiId}/penawaran`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { penawaran?: PenawaranHasil | null } | null) => {
        if (!batal && j?.penawaran) setPenawaran(j.penawaran);
      })
      .catch(() => undefined);
    return () => {
      batal = true;
    };
  }, [lihatHasil, sesi.sesiId]);

  const kini = posisi >= 0 ? soal[posisi] : null;
  const terjawab = kini?.dijawab === true;

  // Fokus hanya dipindah sesudah tindakan siswa, tidak saat halaman pertama dibuka.
  useEffect(() => {
    if (!berpindah.current) return;
    if (terjawab && berpindah.current === "jawab") kotakHasil.current?.focus();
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
      berpindah.current = "jawab";
      setSoal((lama) => lama.map((s) => (s.soalId === baru.soalId ? baru : s)));
    } else {
      setGalat(r ? (isi?.error ?? "Jawaban belum terkirim. Coba lagi, ya.") : PESAN_PUTUS);
    }
    setMengirim(false);
  }

  function pindah(ke: number) {
    if (ke === posisi) return;
    berpindah.current = "pindah";
    setJawaban(null);
    setGalat(null);
    setPosisi(ke);
  }

  if (!kini) {
    const benar = soal.filter((s) => s.hasil?.benar).length;
    const salah = soal.filter((s) => !s.hasil?.benar);
    const adaPanel = penawaran !== null && (penawaran.paket.length > 0 || penawaran.kelas.length > 0);
    return (
      // Dengan panel: hasil di kiri, panel menempel di kanan (lg); di HP panel di bawah hasil.
      <div
        {...(adaPanel ? { "data-dua-kolom": "" } : {})}
        className={adaPanel ? "flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-x-6" : "flex flex-col gap-5"}
      >
      <div className="flex min-w-0 flex-col gap-5">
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

        {salah.length > 0 ? (
          <p className="text-sm text-black">
            Soal yang salah:{" "}
            {salah.map((x) => (
              <a key={x.soalId} href={`#soal-${x.urutan}`} className="mr-3 inline-block py-1 font-semibold text-primary underline">
                Soal {x.urutan}
              </a>
            ))}
          </p>
        ) : null}

        <TinjauanSoal soal={soal} />

        {penawaran ? <RekomendasiHasil penawaran={penawaran} /> : null}

        <div className="flex flex-col gap-3 rounded-[20px] border border-line bg-surface p-4">
          <Link href={hrefPilih} className={buttonClassName({ size: "lg", className: "w-full" })}>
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
      {adaPanel ? <PanelPenawaran penawaran={penawaran} /> : null}
      </div>
    );
  }

  const adaLagi = pertamaBelumDijawab(soal) !== -1;
  return (
    // lg: soal di kiri, daftar soal menempel di kanan. Baris kedua 1fr supaya panel tinggi tidak merenggangkan judul.
    <div data-dua-kolom className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_300px] lg:grid-rows-[auto_1fr] lg:gap-x-6">
      <div className="flex min-w-0 flex-col gap-2">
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

      <PanelNomor soal={soal} posisi={posisi} onPilih={pindah} terkunci={mengirim} />

      {/* form: tombol Enter di kotak isian ikut mengirim jawaban. */}
      <form
        className="flex min-w-0 flex-col gap-4"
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
          <Button key="lanjut" type="button" size="lg" className="w-full" onClick={() => pindah(pertamaBelumDijawab(soal))}>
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
