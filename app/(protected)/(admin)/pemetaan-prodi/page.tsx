import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ROLE_DASHBOARD_PATH, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { getKelompokProdi, getPemetaanProdi } from "@/lib/admin/kelompokProdi";
import PageTitle from "@/components/dashboard/PageTitle";
import PemetaanProdiClient from "@/components/admin/PemetaanProdiClient";

export default async function PemetaanProdiPage() {
  const cookieStore = await cookies();
  const session = await bacaSesi(cookieStore.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return null;
  if (session.role !== "admin") {
    redirect(ROLE_DASHBOARD_PATH[session.role]);
  }
  const [baris, kelompok] = await Promise.all([getPemetaanProdi(), getKelompokProdi()]);

  return (
    <>
      <PageTitle value="Pemetaan Prodi" />
      <div className="mx-auto flex w-full max-w-[1000px] flex-col gap-3 p-4 sm:gap-4 sm:p-6 lg:p-8">
        {baris && kelompok ? (
          <PemetaanProdiClient baris={baris} kelompok={kelompok.map(({ id, nama }) => ({ id, nama }))} />
        ) : (
          <p className="rounded-[20px] border border-line bg-white p-5 text-center text-muted">
            Gagal memuat data. Pastikan db/kelompok_prodi_snbp.sql sudah dijalankan, lalu muat ulang.
          </p>
        )}
      </div>
    </>
  );
}
