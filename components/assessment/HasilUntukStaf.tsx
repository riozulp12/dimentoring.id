/** Tampilan hanya-baca hasil Assessment terakhir untuk Admin/Mentor. Tanpa kontak, tanpa unduh/cetak. */
import type { ReactNode } from "react";
import Link from "next/link";
import PageTitle from "@/components/dashboard/PageTitle";
import { DisclaimerEstimasi, DisclaimerSnbt, labelColorClass } from "@/app/assessment/hasil/[id]/KartuHasil";
import { JALUR_LABEL } from "@/lib/shared/ptnJurusanLabels";
import IkonInfo from "@/components/assessment/IkonInfo";
import { KALIMAT_ASUMSI_NILAI } from "@/lib/assessment/calculatePeluang";
import { faktaPersaingan } from "@/components/assessment/KolomPosisiBersaing";
import { KALIMAT_TANPA_KEKETATAN, LABEL_POSISI, pitaKeketatan } from "@/lib/assessment/posisiBersaing";
import type { HasilAksesStaf } from "@/lib/assessment/aksesStaf";
import type { HasilSnbpStaf, IsiAssessmentStaf } from "@/lib/assessment/aksesStafData";
import type { TampilanHasilSnbt } from "@/lib/assessment/snbt/tampilan";

const kartu = "flex flex-col gap-2 rounded-[20px] border-[0.8px] border-[#E3E3E3] bg-white px-5 py-4 text-sm text-black sm:px-8";
const redup = "text-[#7E7C7C]";
const angka = (n: number | null | undefined) => (n === null || n === undefined ? "-" : n.toLocaleString("id-ID"));

function Bagian({ judul, children }: { judul: string; children: ReactNode }) {
  return (
    <section className={kartu}>
      <h2 className="text-base font-semibold">{judul}</h2>
      {children}
    </section>
  );
}

function Snbp({ data }: { data: HasilSnbpStaf }) {
  const tahun = data.pilihan.reduce((t, p) => Math.max(t, p.prodi?.tahun_data ?? 0), 0);
  return (
    <>
      <p className={`${kartu} ${redup}`}>
        <span>
          <DisclaimerEstimasi tahunData={tahun || "-"} />
        </span>
      </p>
      <Bagian judul="Data yang dimasukkan siswa">
        <p>Nilai rapor semester 1-5: {data.nilaiRapor.map(angka).join(" · ") || "-"}</p>
        <p>
          Prestasi:{" "}
          {data.prestasi
            ? [data.prestasi.jenisPrestasi, data.prestasi.tingkatKejuaraan, data.prestasi.juaraBerapa].filter(Boolean).join(", ")
            : "-"}
        </p>
      </Bagian>
      <Bagian judul="Hasil perhitungan">
        <p>Rata-rata rapor: {angka(data.rataRataRapor)}</p>
        {data.nilaiPrestasi === undefined ? null : <p>Nilai prestasi: {angka(data.nilaiPrestasi)}</p>}
        <div className="flex items-center gap-1">
          <p>
            Nilai akhir: {angka(data.nilaiAkhir)}
            {data.nilaiAkhirLabel ? ` (${data.nilaiAkhirLabel})` : ""}
          </p>
          {data.keterangan ? <IkonInfo label="Keterangan nilai akhir" teks={data.keterangan} rata="kiri" /> : null}
        </div>
        {!data.keterangan && data.rumus?.rentang ? (
          <p>
            Rentang: {angka(data.rumus.rentang[0])} sampai {angka(data.rumus.rentang[1])}
          </p>
        ) : null}
        {!data.keterangan && data.rumus ? <p className={redup}>{KALIMAT_ASUMSI_NILAI}</p> : null}
      </Bagian>
      {data.pilihan.map((p) => (
        <Bagian key={p.urutan} judul={`Pilihan ${p.urutan}`}>
          <p>{p.prodi ? `${p.prodi.jenjang} ${p.prodi.nama_jurusan}, ${p.prodi.nama_universitas}` : "-"}</p>
          <p className={labelColorClass(pitaKeketatan(p.keketatanScore) ?? "")}>
            Keketatan {angka(p.keketatanScore)}%{pitaKeketatan(p.keketatanScore) ? ` - ${pitaKeketatan(p.keketatanScore)}` : ""}
          </p>
          <p>Posisi bersaing (perkiraan): {p.posisi ? LABEL_POSISI[p.posisi] : KALIMAT_TANPA_KEKETATAN}</p>
          {p.posisi ? <p className={redup}>{faktaPersaingan(p.keketatanScore)}</p> : null}
        </Bagian>
      ))}
    </>
  );
}

function Snbt({ data }: { data: TampilanHasilSnbt }) {
  return (
    <>
      <p className={`${kartu} ${redup}`}>
        <span>
          <DisclaimerSnbt tahunPeminat={data.snapshotData.tahun_peminat} tahunDayaTampung={data.snapshotData.tahun_daya_tampung} />
        </span>
      </p>
      {data.pilihan.map((p) => (
        <Bagian key={p.urutan} judul={`Pilihan ${p.urutan}`}>
          <p>{`${p.jenjang} ${p.nama_jurusan}, ${p.nama_universitas}`}</p>
          {p.keketatan ? (
            <p className={labelColorClass(p.keketatan.label)}>
              Keketatan {angka(p.keketatan.score)}% - {p.keketatan.label}
            </p>
          ) : (
            <p className={redup}>Data keketatan belum tersedia</p>
          )}
          <p className={redup}>
            Daya tampung {p.tahun_daya_tampung}: {angka(p.daya_tampung)} · Peminat {p.tahun_peminat}: {angka(p.peminat)}
          </p>
        </Bagian>
      ))}
      {data.skor.map((g) => (
        <Bagian key={g.jenisSumber} judul={`Skor yang diisi siswa: ${g.label}`}>
          {g.butir.map((b) => (
            <p key={b.subtes}>
              {b.subtes}: {angka(b.skor)}
            </p>
          ))}
        </Bagian>
      ))}
    </>
  );
}

export default function HasilUntukStaf({
  hasil,
  kembali,
}: {
  hasil: Exclude<HasilAksesStaf<IsiAssessmentStaf>, { status: "ditolak" }>;
  kembali: string;
}) {
  return (
    <div className="mx-auto flex w-full max-w-[800px] flex-col gap-4 p-4 sm:p-6 lg:p-10">
      <Link href={kembali} className="w-fit text-sm text-[#081EEA]">
        Kembali
      </Link>
      {hasil.status === "gagal" ? (
        <p className={kartu}>Hasil belum bisa dibuka. Muat ulang halaman ini sebentar lagi.</p>
      ) : (
        <>
          <PageTitle value={hasil.isi.nama} />
          <h1 className="text-xl font-semibold text-black">Assessment terakhir {hasil.isi.nama}</h1>
          {!hasil.ringkas ? (
            <p className={kartu}>Siswa ini belum punya hasil Assessment.</p>
          ) : (
            <>
              <p className={`text-sm ${redup}`}>
                {JALUR_LABEL[hasil.ringkas.jalur] ?? hasil.ringkas.jalur} ·{" "}
                {new Date(hasil.ringkas.dibuatPada).toLocaleDateString("id-ID", {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                  timeZone: "Asia/Jakarta",
                })}
              </p>
              {hasil.isi.snbp ? <Snbp data={hasil.isi.snbp} /> : null}
              {hasil.isi.snbt ? <Snbt data={hasil.isi.snbt} /> : null}
            </>
          )}
        </>
      )}
    </div>
  );
}
