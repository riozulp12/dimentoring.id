import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ROLE_DASHBOARD_PATH, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { getAnomaliPembayaran, getAntreanRefund } from "@/lib/payment/refundData";
import PageTitle from "@/components/dashboard/PageTitle";
import RefundPembayaranClient from "@/components/admin/RefundPembayaranClient";

export const dynamic = "force-dynamic";

/** "Refund dan anomali pembayaran" (Admin) — db/add_latihan_3b1.sql. Uang ditransfer manual di luar aplikasi. */
export default async function RefundPembayaranPage() {
  const cookieStore = await cookies();
  const session = await bacaSesi(cookieStore.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return null;
  if (session.role !== "admin") {
    redirect(ROLE_DASHBOARD_PATH[session.role]);
  }

  const [refund, anomali] = await Promise.all([getAntreanRefund(), getAnomaliPembayaran()]);

  return (
    <>
      <PageTitle value="Refund dan anomali pembayaran" />
      <div className="mx-auto flex w-full max-w-[1000px] flex-col gap-6 p-4 sm:gap-8 sm:p-6 lg:p-10">
        <RefundPembayaranClient refund={refund} anomali={anomali} />
      </div>
    </>
  );
}
