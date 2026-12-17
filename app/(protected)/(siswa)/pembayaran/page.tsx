import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ROLE_DASHBOARD_PATH, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { getPembayaranSiswa } from "@/lib/payment/refundData";
import { getTagihanMenunggu } from "@/lib/payment/tagihanSiswa";
import PageTitle from "@/components/dashboard/PageTitle";
import PembayaranSayaClient from "@/components/siswa/PembayaranSayaClient";

// Status refund berubah saat Admin memutuskan: jangan disajikan dari cache.
export const dynamic = "force-dynamic";

/** "Pembayaran Saya" (Siswa) — riwayat pembayaran lunas dan pengajuan refund (db/add_latihan_3b1.sql). */
export default async function PembayaranSayaPage() {
  const cookieStore = await cookies();
  const session = await bacaSesi(cookieStore.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return null;
  if (session.role !== "student") {
    redirect(ROLE_DASHBOARD_PATH[session.role]);
  }

  // Data per siswa: jangan di-cache bersama (halaman ini force-dynamic).
  const [items, tagihan] = await Promise.all([getPembayaranSiswa(session.userId), getTagihanMenunggu(session.userId)]);

  return (
    <>
      <PageTitle value="Pembayaran Saya" />
      <div className="mx-auto flex w-full max-w-[900px] flex-col gap-6 p-4 sm:gap-8 sm:p-6 lg:p-10">
        <PembayaranSayaClient items={items} tagihan={tagihan} />
      </div>
    </>
  );
}
