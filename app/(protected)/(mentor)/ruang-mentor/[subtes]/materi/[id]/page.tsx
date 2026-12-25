import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import PageTitle from "@/components/dashboard/PageTitle";
import PenampilPdf from "@/components/ruang-mentor/PenampilPdf";
import { bukaMateri, PESAN_TOLAKAN } from "@/lib/ruangMentor/inti";
import { depsRuang, namaPengguna, sesiSaatIni } from "@/lib/ruangMentor/data";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false } };

/** Membuka halaman ini = satu pembukaan materi (dicek, dibatasi, dicatat). Tautan ke sini memakai prefetch={false}. */
export default async function PenampilMateriPage({ params }: { params: Promise<{ subtes: string; id: string }> }) {
  const { subtes, id } = await params;
  const sesi = await sesiSaatIni();
  const nama = sesi ? await namaPengguna(sesi.userId) : "gagal";
  const buka = await bukaMateri(sesi, subtes, id, depsRuang);
  if (buka.status === "ditolak") notFound();
  const tanggal = new Date().toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "long", year: "numeric" });

  return (
    <>
      <PageTitle value="Materi" />
      <div className="mx-auto flex w-full max-w-[900px] flex-col gap-4 p-4 sm:p-6 lg:p-10">
        <Link href={`/ruang-mentor/${subtes}?tab=materi`} prefetch={false} className="text-sm text-muted print:hidden">
          &larr; Daftar materi
        </Link>
        {buka.status !== "boleh" || nama === "gagal" ? (
          <p className="text-sm text-muted">{PESAN_TOLAKAN[buka.status === "boleh" ? "gagal" : buka.status]}</p>
        ) : (
          <>
            <h2 className="text-lg font-bold">{buka.materi.judul}</h2>
            <PenampilPdf materiId={buka.materi.id} tiket={buka.logId} tanda={`${nama} · ${tanggal}`} />
          </>
        )}
      </div>
    </>
  );
}
