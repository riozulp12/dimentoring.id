import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ROLE_DASHBOARD_PATH, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { hasRoleAktif } from "@/lib/admin/enrollmentManual";
import { getRekapAmbassador } from "@/lib/admin/rekapAmbassador";
import { parseFilterRekap } from "@/lib/shared/rekapAmbassador";
import PageTitle from "@/components/dashboard/PageTitle";
import RekapAmbassadorClient from "@/components/admin/RekapAmbassadorClient";

/** "Rekap Ambassador" (Admin), baca-saja: ajakan dan poin per pengajak. */
export default async function RekapAmbassadorPage() {
  const cookieStore = await cookies();
  const session = await bacaSesi(cookieStore.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return null;
  if (session.role !== "admin") {
    redirect(ROLE_DASHBOARD_PATH[session.role]);
  }
  if ((await hasRoleAktif(session.userId, "admin")) !== true) {
    redirect("/login");
  }

  const awal = await getRekapAmbassador(parseFilterRekap(new URLSearchParams()));

  return (
    <>
      <PageTitle value="Rekap Ambassador" />
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6 p-4 sm:gap-8 sm:p-6 lg:p-10">
        <RekapAmbassadorClient awal={awal === "gagal" ? null : awal} />
      </div>
    </>
  );
}
