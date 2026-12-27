/** Halaman hasil Assessment SNBT: keketatan per pilihan prodi, setata letak dengan hasil SNBP. */
import { artiKeketatan, peminatPerKursi } from "@/lib/assessment/snbt/persaingan";
import type { PilihanTampil, TampilanHasilSnbt } from "@/lib/assessment/snbt/tampilan";
import { AccordionTerbuka } from "./AssessmentHasilAccordions";
import LatihanLebihLengkap from "@/components/latihan/LatihanLebihLengkap";
import type { KartuRekomendasi } from "@/lib/shared/kartuRekomendasi";
import type { LatihanLengkap } from "@/lib/shared/latihan/titikMasuk";
import { CtaDaftar, DaftarKelas } from "./CtaHasil";
import { BingkaiHasil, BingkaiPilihan, DisclaimerSnbt, KELAS_MAIN_HASIL, KepalaHasil, labelColorClass } from "./KartuHasil";
import LeadCaptureCard from "./LeadCaptureCard";

export interface CtaHasilSnbt {
  assessmentId: string;
  latihan?: LatihanLengkap;
  /** Catatan personal; tidak ada untuk hasil lama. */
  noteAi?: string | null;
  kelasRekomendasi: KartuRekomendasi[];
  kelasPersonal: boolean;
  isGuest: boolean;
  showDaftarCta: boolean;
  showLeadCapture: boolean;
  leadSudahTerkirim: boolean;
}

const chip = "rounded-full border border-[#E3E3E3] px-3 py-1 text-xs text-[#555] sm:text-sm";
const angka = (n: number) => n.toLocaleString("id-ID");
const persen = (n: number) => n.toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Angka, label, dan warna keketatan sama dengan SNBP. */
function Keketatan({ p }: { p: PilihanTampil }) {
  const k = p.keketatan;
  if (!k || p.rasio === null || !p.peminat || !p.daya_tampung) {
    return <p className="mt-2 text-lg font-semibold text-[#555]">Data belum tersedia</p>;
  }
  return (
    <>
      <div className="mt-2 flex flex-col items-center gap-1 sm:gap-2">
        <p className={`text-center text-2xl font-semibold tracking-[-0.02em] sm:text-3xl ${labelColorClass(k.label)}`}>
          {`Keketatan ${k.score > 100 ? "Lebih dari 100%" : `${persen(k.score)}%`} - ${k.label}`}
        </p>
        <p className="max-w-xs text-sm text-black">{artiKeketatan(k.score)}</p>
        <p className="max-w-xs text-sm text-[#7E7C7C]">Rasio: {peminatPerKursi(p.rasio, p.tahun_peminat, p.tahun_daya_tampung)}</p>
      </div>
      <div className="flex w-full items-start justify-center gap-6 text-sm text-[#7E7C7C] sm:gap-10">
        <p>
          Daya tampung {p.tahun_daya_tampung}: <span className="font-medium text-black">{angka(p.daya_tampung)}</span>
        </p>
        <p>
          Peminat {p.tahun_peminat}: <span className="font-medium text-black">{angka(p.peminat)}</span>
        </p>
      </div>
    </>
  );
}

function KartuProdi({ p }: { p: PilihanTampil }) {
  return (
    <BingkaiPilihan label={`Pilihan ${p.urutan}`} jenjang={p.jenjang} namaJurusan={p.nama_jurusan} namaUniversitas={p.nama_universitas}>
      <Keketatan p={p} />
      {p.terindikasi_kemenag || p.penanda_portofolio ? (
        <div className="flex flex-wrap justify-center gap-2">
          {p.terindikasi_kemenag ? (
            <span data-terdampak-kip className={chip}>
              Tidak boleh dipilih pendaftar KIP Kuliah
            </span>
          ) : null}
          {p.penanda_portofolio ? <span className={chip}>Kemungkinan perlu portofolio {p.penanda_portofolio}</span> : null}
        </div>
      ) : null}
    </BingkaiPilihan>
  );
}

export default function HasilSnbt({ data, cta }: { data: TampilanHasilSnbt; cta: CtaHasilSnbt }) {
  const { portofolio, snapshotData } = data;
  return (
    <main className={KELAS_MAIN_HASIL}>
      <KepalaHasil
        judul="Perkiraan tingkat persaingan"
        subjudul={`Assessment SNBT ${data.tahunSeleksi}`}
        disclaimer={<DisclaimerSnbt tahunPeminat={snapshotData.tahun_peminat} tahunDayaTampung={snapshotData.tahun_daya_tampung} />}
        catatan={data.catatan}
      />

      <div className="flex flex-col gap-6 sm:gap-10">
        <BingkaiHasil
          jumlah={data.pilihan.length}
          pengantar={<p className="text-base font-medium text-black sm:text-xl">Pilihan program studimu, sesuai urutan prioritas</p>}
          catatan={<p className="text-sm text-[#7E7C7C]">Peminat dihitung dari semua pilihan siswa, bukan siswa unik.</p>}
        >
          {data.pilihan.map((p) => (
            <KartuProdi key={p.urutan} p={p} />
          ))}
        </BingkaiHasil>

        <AccordionTerbuka title="Info penting">
          <ul className="flex list-disc flex-col gap-2 pl-5 text-base text-black">
            {data.info.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </AccordionTerbuka>

        <AccordionTerbuka title="Ringkasan portofolio">
          <div className="flex flex-col gap-4">
            {portofolio.campuran.length > 0 ? (
              <p className="text-base text-black">
                Campuran keketatan: {portofolio.campuran.map((c) => `${c.tingkat} ${c.jumlah}`).join(", ")}.
              </p>
            ) : (
              <p className="text-base text-[#555]">Campuran keketatan belum bisa ditampilkan.</p>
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
          </div>
        </AccordionTerbuka>

        {data.skor.length > 0 ? (
          <AccordionTerbuka title="Skor yang kamu isi">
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
          </AccordionTerbuka>
        ) : null}

        {cta.latihan && cta.latihan.paket.length > 0 ? (
          <AccordionTerbuka title="Latihan Lebih Lengkap" lihatSemua="/latihan/paket" rapat>
            <LatihanLebihLengkap {...cta.latihan} tanpaJudul />
          </AccordionTerbuka>
        ) : null}

        <AccordionTerbuka title="Rekomendasi Kelas" lihatSemua={cta.kelasRekomendasi.length > 0 ? "/program" : null} rapat>
          <DaftarKelas kelas={cta.kelasRekomendasi} personal={cta.kelasPersonal} isGuest={cta.isGuest} />
        </AccordionTerbuka>

        {cta.noteAi ? (
          <AccordionTerbuka title="Note">
            <div className="flex flex-col gap-2">
              <p className="whitespace-pre-line text-base leading-[1.5] tracking-[-0.02em] text-black sm:text-xl">{cta.noteAi}</p>
              <p className="text-xs text-[#7E7C7C] sm:text-sm">Catatan dibuat otomatis</p>
            </div>
          </AccordionTerbuka>
        ) : null}

        {cta.showLeadCapture ? <LeadCaptureCard assessmentId={cta.assessmentId} sudahTerkirim={cta.leadSudahTerkirim} /> : null}
        {cta.showDaftarCta ? <CtaDaftar assessmentId={cta.assessmentId} /> : null}
      </div>
    </main>
  );
}
