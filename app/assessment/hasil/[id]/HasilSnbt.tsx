/** Halaman hasil Assessment SNBT: keketatan per pilihan prodi, setata letak dengan hasil SNBP. */
import { calculateKeketatan } from "@/lib/assessment/calculatePeluang";
import { LABEL_KATEGORI, peminatPerKursi, type Kategori } from "@/lib/assessment/snbt/persaingan";
import type { BarisPilihanSnbt } from "@/lib/assessment/snbt/pengajuan";
import type { TampilanHasilSnbt } from "@/lib/assessment/snbt/tampilan";
import { AccordionTerbuka, type KelasRekomendasiData } from "./AssessmentHasilAccordions";
import { CtaDaftar, DaftarKelas } from "./CtaHasil";
import { BingkaiHasil, BingkaiPilihan, KELAS_MAIN_HASIL, KepalaHasil } from "./KartuHasil";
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

const chip = "rounded-full border border-[#E3E3E3] px-3 py-1 text-xs text-[#555] sm:text-sm";
const angka = (n: number) => n.toLocaleString("id-ID");
const persen = (n: number) => n.toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Keketatan memakai rumus yang sama dengan SNBP; labelnya tidak dipakai (SNBT punya kategori sendiri). */
function Keketatan({ p }: { p: BarisPilihanSnbt }) {
  if (p.rasio === null || !p.peminat || !p.daya_tampung) {
    return <p className="mt-2 text-lg font-semibold text-[#555]">Data belum tersedia</p>;
  }
  return (
    <>
      <div className="mt-2 flex flex-col items-center gap-1 sm:gap-2">
        <p className="text-2xl font-semibold tracking-[-0.02em] text-[#081EEA] sm:text-3xl">
          {`Keketatan ${persen(calculateKeketatan(p.daya_tampung, p.peminat).score)}%`}
        </p>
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

function KartuProdi({ p, aktif }: { p: BarisPilihanSnbt; aktif: boolean }) {
  return (
    <BingkaiPilihan label={`Pilihan ${p.urutan}`} jenjang={p.jenjang} namaJurusan={p.nama_jurusan} namaUniversitas={p.nama_universitas}>
      <Keketatan p={p} />
      {p.kategori ? (
        <p data-kategori={p.kategori} className={`w-fit rounded-full px-4 py-1 text-base font-semibold ${WARNA[p.kategori]}`}>
          Tingkat persaingan: {LABEL_KATEGORI[p.kategori]}
        </p>
      ) : p.rasio !== null && !aktif ? (
        <p className="text-sm text-[#555]">Kategori belum ditampilkan.</p>
      ) : null}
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
        banner={
          data.banner ? (
            <p className="rounded-[20px] border border-[#081EEA] bg-[#EEF0FF] px-5 py-3 text-base font-medium text-[#081EEA]">{data.banner}</p>
          ) : null
        }
        disclaimer={
          <>
            {data.disclaimer}
            <span className="block">{`Data: peminat ${snapshotData.tahun_peminat}, daya tampung ${snapshotData.tahun_daya_tampung}.`}</span>
          </>
        }
      />

      <div className="flex flex-col gap-6 sm:gap-10">
        <BingkaiHasil
          jumlah={data.pilihan.length}
          pengantar={<p className="text-base font-medium text-black sm:text-xl">Pilihan program studimu, sesuai urutan prioritas</p>}
          catatan={
            <div className="flex flex-col gap-1 text-sm text-[#7E7C7C]">
              <p>
                Kategori persaingan adalah klasifikasi Dimentoring dibanding seluruh prodi SNBT (persentil rasio peminat per kursi),
                bukan istilah resmi SNPMB.
              </p>
              <p>Peminat dihitung dari semua pilihan siswa, bukan siswa unik.</p>
              {data.klasifikasiAktif ? null : (
                <p>Kategori belum ditampilkan karena batas klasifikasinya masih kami tinjau. Angka peminat dan daya tampung ditampilkan apa adanya.</p>
              )}
            </div>
          }
        >
          {data.pilihan.map((p) => (
            <KartuProdi key={p.urutan} p={p} aktif={data.klasifikasiAktif} />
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

        <AccordionTerbuka title="Rekomendasi Kelas">
          <DaftarKelas kelas={cta.kelasRekomendasi} personal={cta.kelasPersonal} isGuest={cta.isGuest} />
        </AccordionTerbuka>

        {cta.showLeadCapture ? <LeadCaptureCard assessmentId={cta.assessmentId} sudahTerkirim={cta.leadSudahTerkirim} /> : null}
        {cta.showDaftarCta ? <CtaDaftar assessmentId={cta.assessmentId} /> : null}
      </div>
    </main>
  );
}
