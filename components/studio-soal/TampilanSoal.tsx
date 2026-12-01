"use client";

import { useState } from "react";
import TeksKaya from "@/components/studio-soal/TeksKaya";
import StimulusPratinjau from "@/components/studio-soal/StimulusPratinjau";
import SoalPratinjau from "@/components/studio-soal/SoalPratinjau";
import { LABEL_KESULITAN, LABEL_TIPE } from "@/lib/shared/studio-soal/formSoal";
import { LABEL_STATUS_SOAL, type StatusSoal } from "@/lib/shared/studio-soal/studioMentor";
import { penandaGambar, petaGambarSoal, type MediaTampil } from "@/lib/shared/studio-soal/gambar";
import type { BlokStimulus, TipeSoal } from "@/lib/shared/studio-soal/tipe";
import type { JawabanSiswa } from "@/lib/shared/latihan/klien";

/**
 * Satu soal seperti dilihat siswa (bacaan, redaksi, pilihan/pernyataan/kotak
 * isian). Murni presentasi: tanpa data fetching.
 *
 *  - mode "siswa": jenis prop TIDAK memuat kunci & pembahasan, dan cabang ini
 *    hanya meneruskan tipe, redaksi, dan konten. Jawaban disimpan lokal dan
 *    dilaporkan lewat `onUbah`; `terkunci` + `jawaban` untuk soal yang sudah dijawab.
 *  - mode "admin": metadata + coba jawab & periksa (nilaiJawaban, di browser,
 *    untuk pratinjau saja) + tombol buka kunci & pembahasan.
 *
 * Di layar siswa (components/latihan) kunci tidak ikut terkirim dari server,
 * bukan sekadar tidak dirender.
 */

type Obj = Record<string, unknown>;

export interface SoalSiswa {
  tipe: string;
  redaksi: string;
  konten: Obj;
  kunci?: never;
  pembahasan?: never;
}
export interface SoalAdminTampil {
  tipe: string;
  redaksi: string;
  konten: Obj;
  kunci: Obj;
  pembahasan: string;
}
export interface MetadataSoal {
  subtes: string;
  topik: string | null;
  kesulitan: string;
  level: number | null;
  estimasiDetik: number | null;
  versi: number;
  status: string;
}

interface PropsBersama {
  stimulus?: BlokStimulus[] | null;
  /** Gambar yang alamatnya sudah diselesaikan server, per media_id. Komponen tidak memanggil Storage. */
  media?: Record<string, MediaTampil>;
}
interface PropsJawaban {
  /** Isian awal (dibaca sekali saat soal dipasang). */
  jawaban?: unknown;
  onUbah?: (jawaban: JawabanSiswa) => void;
  terkunci?: boolean;
}
export type PropsTampilanSoal =
  | (PropsBersama & PropsJawaban & { mode: "siswa"; soal: SoalSiswa; metadata?: never })
  | (PropsBersama & { mode: "admin"; soal: SoalAdminTampil; metadata: MetadataSoal; awalTampilKunci?: boolean });

const daftar = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

export default function TampilanSoal(props: PropsTampilanSoal) {
  if (props.mode === "siswa") {
    const { tipe, redaksi, konten } = props.soal;
    return (
      <LembarSiswa
        tipe={tipe}
        redaksi={redaksi}
        konten={konten}
        stimulus={props.stimulus ?? null}
        media={props.media}
        jawaban={props.jawaban}
        onUbah={props.onUbah}
        terkunci={props.terkunci}
      />
    );
  }
  const m = props.metadata;
  const baris: [string, string][] = [
    ["Subtes", m.subtes],
    ["Topik", m.topik ?? "—"],
    ["Jenis", LABEL_TIPE[props.soal.tipe as TipeSoal] ?? props.soal.tipe],
    ["Kesulitan", LABEL_KESULITAN[m.kesulitan] ?? m.kesulitan],
    ["Level kognitif", m.level === null ? "—" : `L${m.level}`],
    ["Estimasi waktu", m.estimasiDetik === null ? "—" : `${m.estimasiDetik} detik`],
    ["Versi", String(m.versi)],
    ["Status", LABEL_STATUS_SOAL[m.status as StatusSoal] ?? m.status],
  ];
  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-2 gap-3 rounded-[16px] border border-line bg-surface p-4 text-sm sm:grid-cols-4">
        {baris.map(([nama, isi]) => (
          <div key={nama} className="min-w-0">
            <dt className="text-xs text-muted">{nama}</dt>
            <dd className="break-words text-black">{isi}</dd>
          </div>
        ))}
      </dl>
      <SoalPratinjau
        soal={props.soal}
        stimulus={props.stimulus}
        media={props.media}
        teksKunci="kunci dan pembahasan"
        awalTampilKunci={props.awalTampilKunci}
      />
    </div>
  );
}

function LembarSiswa({
  tipe,
  redaksi,
  konten,
  stimulus,
  media,
  jawaban,
  onUbah,
  terkunci = false,
}: PropsJawaban & {
  tipe: string;
  redaksi: string;
  konten: Obj;
  stimulus: BlokStimulus[] | null;
  media?: Record<string, MediaTampil>;
}) {
  // Hanya gambar yang penandanya ada di teks soal; gambar pembahasan tidak diteruskan.
  const diSoal = new Set(penandaGambar(redaksi));
  const semua = petaGambarSoal(konten, media);
  const gambar = semua && Object.fromEntries(Object.entries(semua).filter(([kode]) => diSoal.has(kode)));
  const awal = (jawaban ?? {}) as { opsi?: string; per_baris?: Record<string, number>; rumpang?: Record<string, string> };
  const [opsi, setOpsi] = useState<string | null>(awal.opsi ?? null);
  const [perBaris, setPerBaris] = useState<Record<string, number>>(awal.per_baris ?? {});
  const [isian, setIsian] = useState<Record<string, string>>(awal.rumpang ?? {});
  const pilihOpsi = (label: string) => {
    setOpsi(label);
    onUbah?.({ opsi: label });
  };
  const pilihBaris = (id: string, kolom: number) => {
    const baru = { ...perBaris, [id]: kolom };
    setPerBaris(baru);
    onUbah?.({ per_baris: baru });
  };
  const isiRumpang = (id: string, nilai: string) => {
    const baru = { ...isian, [id]: nilai };
    setIsian(baru);
    onUbah?.({ rumpang: baru });
  };
  const label = daftar<string>(konten.label_kolom);
  const jenisRumpang = new Map(daftar<{ id: string; jenis: string }>(konten.rumpang).map((r) => [r.id, r.jenis]));
  const tombol = (aktif: boolean) => (aktif ? "border-primary bg-primary-soft" : "border-line bg-white enabled:hover:border-primary");

  return (
    <div className="flex flex-col gap-4">
      {stimulus && stimulus.length > 0 ? (
        <div className="rounded-[16px] border border-line bg-surface p-4">
          <StimulusPratinjau blok={stimulus} media={media} />
        </div>
      ) : null}

      <div className="text-sm text-black sm:text-base">
        <TeksKaya
          teks={redaksi}
          gambar={gambar}
          rumpang={
            tipe === "isian"
              ? (id) =>
                  jenisRumpang.has(id) ? (
                    <input
                      value={isian[id] ?? ""}
                      onChange={(e) => isiRumpang(id, e.target.value)}
                      disabled={terkunci}
                      maxLength={200}
                      inputMode={jenisRumpang.get(id) === "angka" ? "decimal" : "text"}
                      aria-label={`Jawaban kotak ${id}`}
                      className="mx-1 w-28 rounded-[8px] border border-subtle px-2 py-2 text-base outline-none focus:border-primary disabled:bg-surface-muted"
                    />
                  ) : null
              : undefined
          }
        />
      </div>

      {tipe === "pilihan_ganda" ? (
        <div role="radiogroup" aria-label="Pilihan jawaban" className="flex flex-col gap-2">
          {daftar<{ label: string; teks: string }>(konten.opsi).map((o) => (
            <button
              key={o.label}
              type="button"
              role="radio"
              aria-checked={opsi === o.label}
              onClick={() => pilihOpsi(o.label)}
              disabled={terkunci}
              className={`flex min-h-12 items-start gap-3 rounded-[12px] border px-3 py-3 text-left text-sm transition-colors ${tombol(opsi === o.label)}`}
            >
              <span className="font-medium">{o.label}.</span>
              <TeksKaya teks={o.teks} className="flex-1" sebaris />
            </button>
          ))}
        </div>
      ) : null}

      {tipe === "majemuk_kompleks" ? (
        <div className="flex flex-col gap-2">
          {daftar<{ id: string; teks: string }>(konten.pernyataan).map((p, i) => (
            <div key={p.id} className="flex flex-col gap-2 rounded-[12px] border border-line bg-white px-3 py-2">
              <div className="flex items-start gap-2 text-sm">
                <span className="font-medium">{i + 1}.</span>
                <TeksKaya teks={p.teks} className="flex-1" />
              </div>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={`Jawaban pernyataan ${i + 1}`}>
                {[0, 1].map((k) => (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={perBaris[p.id] === k}
                    onClick={() => pilihBaris(p.id, k)}
                    disabled={terkunci}
                    className={`min-h-11 rounded-full border px-5 py-2 text-sm font-medium transition-colors ${
                      perBaris[p.id] === k ? "border-primary bg-primary text-white" : "border-line-strong bg-white text-black"
                    }`}
                  >
                    {label[k] ?? `Kolom ${k + 1}`}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
