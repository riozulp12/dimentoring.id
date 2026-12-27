import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ROLE_DASHBOARD_PATH, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { getKelompokProdi } from "@/lib/admin/kelompokProdi";
import PageTitle from "@/components/dashboard/PageTitle";
import KelompokProdiClient from "@/components/admin/KelompokProdiClient";

export default async function KelompokProdiPage() {
  const cookieStore = await cookies();
  const session = await bacaSesi(cookieStore.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return null;
  if (session.role !== "admin") {
    redirect(ROLE_DASHBOARD_PATH[session.role]);
  }
  const kelompok = await getKelompokProdi();

  return (
    <>
      <PageTitle value="Kelompok Prodi" />
      <div className="mx-auto flex w-full max-w-[1000px] flex-col gap-3 p-4 sm:gap-4 sm:p-6 lg:p-8">
        {kelompok ? (
          <KelompokProdiClient kelompok={kelompok} />
        ) : (
          <p className="rounded-[20px] border border-line bg-white p-5 text-center text-muted">
            Gagal memuat data. Pastikan db/kelompok_prodi_snbp.sql sudah dijalankan, lalu muat ulang.
          </p>
        )}
      </div>
    </>
  );
}
