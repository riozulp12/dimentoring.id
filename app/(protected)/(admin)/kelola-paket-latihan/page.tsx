import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ROLE_DASHBOARD_PATH, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { getPaketLatihanData } from "@/lib/admin/paketLatihan";
import PageTitle from "@/components/dashboard/PageTitle";
import KelolaPaketLatihanClient from "@/components/admin/KelolaPaketLatihanClient";

export default async function KelolaPaketLatihanPage() {
  const cookieStore = await cookies();
  const session = await bacaSesi(cookieStore.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return null;
  if (session.role !== "admin") {
    redirect(ROLE_DASHBOARD_PATH[session.role]);
  }
  const data = await getPaketLatihanData();

  return (
    <>
      <PageTitle value="Kelola Paket Latihan" />
      <div className="mx-auto flex w-full max-w-[1000px] flex-col gap-6 p-4 sm:gap-8 sm:p-6 lg:p-10">
        {data ? (
          <KelolaPaketLatihanClient data={data} />
        ) : (
          <p className="rounded-[20px] border border-line bg-white p-5 text-center text-muted">
            Gagal memuat data. Muat ulang halaman ini.
          </p>
        )}
      </div>
    </>
  );
}
