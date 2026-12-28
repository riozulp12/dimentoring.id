import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import PageTitle from "@/components/dashboard/PageTitle";
import SoalRuang from "@/components/ruang-mentor/SoalRuang";
import { catatPembukaan, izinSubtes, PESAN_TOLAKAN, SOAL_PER_HALAMAN } from "@/lib/ruangMentor/inti";
import { daftarMateri, daftarSoal, daftarSubtes, depsRuang, sesiSaatIni } from "@/lib/ruangMentor/data";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false } };

const Pesan = ({ children }: { children: string }) => <p className="text-sm text-muted">{children}</p>;

export default async function RuangSubtesPage({
  params,
  searchParams,
}: {
  params: Promise<{ subtes: string }>;
  searchParams: Promise<{ tab?: string; halaman?: string }>;
}) {
  const subtesId = (await params).subtes;
  const { tab, halaman: h } = await searchParams;
  const materiTab = tab === "materi";
  const halaman = Math.min(1000, Math.max(1, Math.floor(Number(h)) || 1));
  const sesi = await sesiSaatIni();

  const izin = await izinSubtes(sesi, subtesId, depsRuang);
  if (izin.status === "ditolak") notFound();
  if (izin.status !== "boleh") return <div className="p-6"><Pesan>{PESAN_TOLAKAN[izin.status]}</Pesan></div>;
  const info = await daftarSubtes(new Set([subtesId]));
  if (info !== "gagal" && info.length === 0) notFound();

  const { peran } = izin;

  async function isiSoal() {
    // Daftar soal dihitung sebagai pembukaan: batas laju + log dulu, baru soal dibaca.
    const buka = await catatPembukaan(sesi, "soal_daftar", subtesId, subtesId, depsRuang);
    if (buka.status !== "boleh") return <Pesan>{PESAN_TOLAKAN[buka.status]}</Pesan>;
    const data = await daftarSoal(subtesId, halaman, peran);
    if (data === "gagal") return <Pesan>{PESAN_TOLAKAN.gagal}</Pesan>;
    const jumlahHalaman = Math.max(1, Math.ceil(data.total / SOAL_PER_HALAMAN));
    const tautan = (n: number, teks: string) => (
      <Link href={`/ruang-mentor/${subtesId}?halaman=${n}`} prefetch={false} className="min-h-11 rounded-full border border-line px-5 py-3 font-semibold">
        {teks}
      </Link>
    );
    return data.soal.length === 0 ? (
      <Pesan>{peran !== "admin" && data.total === 0 ? "Belum ada soal untuk subtes ini." : "Belum ada soal terbit di halaman ini."}</Pesan>
    ) : (
      <>
        <ol className="flex flex-col gap-3">
          {data.soal.map((s) => (
            <SoalRuang key={s.soalId} soal={s} />
          ))}
        </ol>
        <div className="flex items-center justify-between gap-3 text-sm">
          {halaman > 1 ? tautan(halaman - 1, "Sebelumnya") : <span />}
          <span className="text-muted">
            Halaman {halaman} dari {jumlahHalaman}
          </span>
          {halaman < jumlahHalaman ? tautan(halaman + 1, "Berikutnya") : <span />}
        </div>
      </>
    );
  }

  async function isiMateri() {
    const materi = await daftarMateri(subtesId);
    if (materi === "gagal") return <Pesan>{PESAN_TOLAKAN.gagal}</Pesan>;
    if (materi.length === 0) return <Pesan>Belum ada materi untuk subtes ini.</Pesan>;
    return (
      <ul className="flex flex-col gap-3">
        {materi.map((m) => (
          <li key={m.id}>
            <Link href={`/ruang-mentor/${subtesId}/materi/${m.id}`} prefetch={false} className="block rounded-[16px] border border-line bg-white p-4">
              <span className="text-sm font-semibold">{m.judul}</span>
              {m.deskripsi ? <span className="block text-sm text-muted">{m.deskripsi}</span> : null}
            </Link>
          </li>
        ))}
      </ul>
    );
  }

  const tabLink = (href: string, teks: string, aktif: boolean) => (
    <Link href={href} prefetch={false} aria-current={aktif ? "page" : undefined} className={`min-h-11 px-4 py-3 text-sm font-semibold ${aktif ? "border-b-2 border-black" : "text-muted"}`}>
      {teks}
    </Link>
  );
  const judul = info === "gagal" ? "Ruang Mentor" : info[0].nama;

  return (
    <>
      <PageTitle value={judul} />
      <div className="mx-auto flex w-full max-w-[900px] flex-col gap-4 p-4 sm:p-6 lg:p-10">
        <Link href="/ruang-mentor" className="text-sm text-muted">
          &larr; Semua subtes
        </Link>
        <nav className="flex gap-2 border-b border-line">
          {tabLink(`/ruang-mentor/${subtesId}`, "Soal", !materiTab)}
          {tabLink(`/ruang-mentor/${subtesId}?tab=materi`, "Materi", materiTab)}
        </nav>
        {materiTab ? await isiMateri() : await isiSoal()}
      </div>
    </>
  );
}
