import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ROLE_DASHBOARD_PATH, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { getPoinDitarik, getReferralTinjauan } from "@/lib/admin/getReferralTinjauan";
import PageTitle from "@/components/dashboard/PageTitle";
import ReferralTinjauanClient from "@/components/admin/ReferralTinjauanClient";

/** "Referral Perlu Ditinjau" (Admin): poin yang ditahan dan poin yang ditarik karena refund. */
export default async function ReferralTinjauanPage() {
  const cookieStore = await cookies();
  const session = await bacaSesi(cookieStore.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return null;
  if (session.role !== "admin") {
    redirect(ROLE_DASHBOARD_PATH[session.role]);
  }

  const [tinjauan, ditarik] = await Promise.all([getReferralTinjauan(), getPoinDitarik()]);

  return (
    <>
      <PageTitle value="Referral Perlu Ditinjau" />
      <div className="mx-auto flex w-full max-w-[1000px] flex-col gap-6 p-4 sm:gap-8 sm:p-6 lg:p-10">
        <ReferralTinjauanClient initialItems={tinjauan} ditarik={ditarik} />
      </div>
    </>
  );
}
