import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import PageTitle from "@/components/dashboard/PageTitle";
import { subtesDiizinkan } from "@/lib/ruangMentor/inti";
import { daftarSubtes, depsRuang, sesiSaatIni } from "@/lib/ruangMentor/data";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function RuangMentorPage() {
  const izin = await subtesDiizinkan(await sesiSaatIni(), depsRuang);
  if (izin.status === "ditolak") notFound();
  const subtes = izin.status === "boleh" ? await daftarSubtes(izin.subtes) : "gagal";

  return (
    <>
      <PageTitle value="Ruang Mentor" />
      <div className="mx-auto flex w-full max-w-[900px] flex-col gap-4 p-4 sm:p-6 lg:p-10">
        {subtes === "gagal" ? (
          <p className="text-sm text-muted">Data gagal dimuat. Coba muat ulang halaman.</p>
        ) : subtes.length === 0 ? (
          <p className="text-sm text-muted">Belum ada subtes yang kamu ajar di kelas aktif.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {subtes.map((s) => (
              <li key={s.id}>
                <Link href={`/ruang-mentor/${s.id}`} prefetch={false} className="flex min-h-16 items-center rounded-[16px] border border-line bg-white px-4 text-sm font-semibold">
                  {s.nama}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
