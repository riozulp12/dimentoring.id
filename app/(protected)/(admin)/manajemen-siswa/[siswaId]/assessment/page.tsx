import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { bukaAssessmentSiswa } from "@/lib/assessment/aksesStaf";
import { depsAksesStaf } from "@/lib/assessment/aksesStafData";
import HasilUntukStaf from "@/components/assessment/HasilUntukStaf";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function AssessmentSiswaAdminPage({ params }: { params: Promise<{ siswaId: string }> }) {
  const { siswaId } = await params;
  const session = await bacaSesi((await cookies()).get(SESSION_COOKIE_NAME)?.value);
  // Izin, lalu log, lalu data: urutannya di lib/assessment/aksesStaf.ts.
  const hasil = await bukaAssessmentSiswa(session, "admin", siswaId, depsAksesStaf);
  if (hasil.status === "ditolak") notFound();
  return <HasilUntukStaf hasil={hasil} kembali={`/manajemen-siswa/${siswaId}`} />;
}
