/** Halaman hasil Assessment SNBT: perkiraan tingkat persaingan per pilihan prodi. */
import type { ReactNode } from "react";
import Mascot from "@/components/ui/Mascot";
import { LABEL_KATEGORI, peminatPerKursi, type Kategori } from "@/lib/assessment/snbt/persaingan";
import type { BarisPilihanSnbt } from "@/lib/assessment/snbt/pengajuan";
import type { TampilanHasilSnbt } from "@/lib/assessment/snbt/tampilan";
import type { KelasRekomendasiData } from "./AssessmentHasilAccordions";
import { CtaDaftar, DaftarKelas } from "./CtaHasil";
import LeadCaptureCard from "./LeadCaptureCard";

export interface CtaHasilSnbt {
  assessmentId: string;
  kelasRekomendasi: KelasRekomendasiData[];
  kelasPersonal: boolean;
  isGuest: boolean;
  showDaftarCta: boolean;
  showLeadCapture: boolean;
  leadSudahTerkirim: boolean;
}

const WARNA: Record<Kategori, string> = {
  rendah: "bg-[#E7FBE5] text-[#0A7A02]",
  sedang: "bg-[#EEF0FF] text-[#081EEA]",
  tinggi: "bg-[#FFF5BA] text-[#7A6500]",
  sangat_tinggi: "bg-[#FDE8E8] text-[#B00808]",
};

const angka = (n: number | null) => (n === null ? "data belum tersedia" : n.toLocaleString("id-ID"));
const chip = "rounded-full border border-[#E3E3E3] px-3 py-1 text-xs text-[#555] sm:text-sm";

function Bagian({ judul, children }: { judul: string; children: ReactNode }) {
  return (
    <section className="flex w-full flex-col gap-4 rounded-[32px] border-[0.6px] border-[#E3E3E3] bg-white px-5 py-6 shadow-[1px_2px_4px_rgba(0,0,0,0.1)] sm:px-10 sm:py-8">
      <h2 className="text-lg font-semibold text-[#081EEA] sm:text-xl">{judul}</h2>
      {children}
    </section>
  );
}

function KartuProdi({ p, aktif }: { p: BarisPilihanSnbt; aktif: boolean }) {
  return (
    <article className="flex flex-col gap-3 rounded-[20px] border border-[#CAC9C9] px-5 py-4">
      <p className="text-sm text-[#7E7C7C]">Pilihan {p.urutan}</p>
      <div>
        <p className="text-lg font-semibold text-black">
          {p.jenjang} {p.nama_jurusan}
        </p>
        <p className="text-base text-[#555]">{p.nama_universitas}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <span className={chip}>Jenjang {p.jenjang}</span>
        {p.rumpun ? <span className={`${chip} capitalize`}>{p.rumpun}</span> : null}
        {p.penanda_portofolio ? (
          <span className={chip}>Kemungkinan perlu portofolio {p.penanda_portofolio}, cek di laman SNPMB</span>
        ) : null}
      </div>
      {p.kategori ? (
        <p data-kategori={p.kategori} className={`w-fit rounded-full px-4 py-1 text-base font-semibold ${WARNA[p.kategori]}`}>
          Tingkat persaingan: {LABEL_KATEGORI[p.kategori]}
        </p>
      ) : (
        <p className="text-base font-medium text-[#555]">
          {p.rasio === null ? "Data belum tersedia, jadi tingkat persaingan tidak bisa diperkirakan." : aktif ? null : "Kategori belum ditampilkan."}
        </p>
      )}
      <dl className="grid grid-cols-2 gap-3">
        <div>
          <dt className="text-sm text-[#7E7C7C]">Peminat {p.tahun_peminat}</dt>
          <dd className="text-xl font-semibold text-black">{angka(p.peminat)}</dd>
        </div>
        <div>
          <dt className="text-sm text-[#7E7C7C]">Daya tampung {p.tahun_daya_tampung}</dt>
          <dd className="text-xl font-semibold text-black">{angka(p.daya_tampung)}</dd>
        </div>
      </dl>
      {p.rasio !== null ? <p className="text-base text-black">Rasio: {peminatPerKursi(p.rasio)}</p> : null}
      {p.skor_diterima_kosong ? <p className="text-sm text-[#7E7C7C]">Skor diterima: Tidak dipublikasikan panitia</p> : null}
    </article>
  );
}

export default function HasilSnbt({ data, cta }: { data: TampilanHasilSnbt; cta: CtaHasilSnbt }) {
  const { portofolio, snapshotData } = data;
  return (
    <main className="mx-auto flex w-full max-w-[1100px] flex-col gap-6 px-5 py-8 sm:gap-8 sm:px-8 sm:py-12">
      <header className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold text-[#081EEA] sm:text-3xl">Perkiraan tingkat persaingan</h1>
          <p className="text-base text-[#7E7C7C] sm:text-lg">Assessment SNBT {data.tahunSeleksi}</p>
        </div>
        {data.banner ? (
          <p className="rounded-[20px] border border-[#081EEA] bg-[#EEF0FF] px-5 py-3 text-base font-medium text-[#081EEA]">{data.banner}</p>
        ) : null}
        <div className="flex items-center gap-4 rounded-[24px] border border-[#FDD803] bg-[#FFF5BA] px-5 py-4">
          <div className="flex min-w-0 flex-1 flex-col gap-1 text-sm text-[#6B5800] sm:text-base">
            <p>
              <span className="font-semibold">Disclaimer: </span>
              {data.disclaimer}
            </p>
            <p>
              Data: peminat {snapshotData.tahun_peminat}, daya tampung {snapshotData.tahun_daya_tampung}.
            </p>
          </div>
          <Mascot variant="Guidance" alt="" className="hidden h-14 w-auto shrink-0 sm:block" />
        </div>
        <p className="text-base text-black">{data.infoPendaftaran}</p>
      </header>

      {data.peringatan.length > 0 ? (
        <Bagian judul="Perlu kamu perhatikan">
          <ul className="flex list-disc flex-col gap-2 pl-5 text-base text-black">
            {data.peringatan.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </Bagian>
      ) : null}

      <Bagian judul="Pilihan program studimu">
        <div className="flex flex-col gap-1 text-sm text-[#7E7C7C]">
          <p>
            Kategori persaingan adalah klasifikasi Dimentoring dibanding seluruh prodi SNBT (persentil rasio peminat per kursi), bukan
            istilah resmi SNPMB.
          </p>
          <p>Peminat dihitung dari semua pilihan siswa, bukan siswa unik.</p>
          {data.klasifikasiAktif ? null : (
            <p>Kategori belum ditampilkan karena batas klasifikasinya masih kami tinjau. Angka peminat dan daya tampung ditampilkan apa adanya.</p>
          )}
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {data.pilihan.map((p) => (
            <KartuProdi key={p.urutan} p={p} aktif={data.klasifikasiAktif} />
          ))}
        </div>
      </Bagian>

      <Bagian judul="Ringkasan portofolio">
        {portofolio.campuran.length > 0 ? (
          <p className="text-base text-black">
            Campuran persaingan: {portofolio.campuran.map((c) => `${LABEL_KATEGORI[c.kategori]} ${c.jumlah}`).join(", ")}.
          </p>
        ) : (
          <p className="text-base text-[#555]">Campuran persaingan belum bisa ditampilkan.</p>
        )}
        {portofolio.saranUrutan.length > 0 ? (
          <div className="flex flex-col gap-2 text-base text-black">
            <p>Saran urutan, dari persaingan tertinggi ke terendah. Urutan pilihan adalah prioritas, jadi ikuti hanya kalau sesuai dengan prodi yang paling kamu inginkan.</p>
            <ol className="list-decimal pl-5">
              {portofolio.saranUrutan.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ol>
          </div>
        ) : data.pilihan.length >= 2 && data.pilihan.every((p) => p.rasio !== null) ? (
          <p className="text-base text-black">Urutanmu sudah tersusun dari persaingan tertinggi ke terendah.</p>
        ) : null}
        {portofolio.catatan.map((t) => (
          <p key={t} className="text-base text-black">
            {t}
          </p>
        ))}
      </Bagian>

      {data.skor.length > 0 ? (
        <Bagian judul="Skor yang kamu isi">
          <p className="text-sm text-[#7E7C7C]">Hanya catatan pribadimu. Tidak memengaruhi tingkat persaingan.</p>
          {data.skor.map((g) => (
            <div key={g.jenisSumber} className="flex flex-col gap-1">
              <h3 className="font-semibold text-black">{g.label}</h3>
              <ul className="text-base text-black">
                {g.butir.map((b) => (
                  <li key={b.subtes}>
                    {b.subtes}: {b.skor.toLocaleString("id-ID")}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </Bagian>
      ) : null}

      <Bagian judul="Rekomendasi Kelas">
        <DaftarKelas kelas={cta.kelasRekomendasi} personal={cta.kelasPersonal} isGuest={cta.isGuest} />
      </Bagian>

      {cta.showLeadCapture ? <LeadCaptureCard assessmentId={cta.assessmentId} sudahTerkirim={cta.leadSudahTerkirim} /> : null}
      {cta.showDaftarCta ? <CtaDaftar assessmentId={cta.assessmentId} /> : null}
    </main>
  );
}
