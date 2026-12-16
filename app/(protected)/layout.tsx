import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE_NAME, type SessionRole } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { getMentorRoleStatus } from "@/lib/mentor/getMentorRoleStatus";
import { getAccountMenuData } from "@/lib/dashboard/getAccountMenuData";
import { getAccountMenuItems } from "@/lib/dashboard/getAccountMenuItems";
import DashboardLayout from "@/components/dashboard/dashboardLayout";
import type { SidebarRole } from "@/components/dashboard/sidebarMenuConfig";
import { bolehTampilPaketUntuk } from "@/lib/latihan/titikMasuk";
import { isLatihanSiswaAktif } from "@/lib/shared/latihanSiswaFlag";

/**
 * Layout bersama untuk semua halaman yang butuh login (Siswa/Mentor/Admin).
 * Sidebar + Header dirender SEKALI di sini untuk seluruh (siswa)/(mentor)/(admin)
 * route group di bawahnya — role dibaca dari session cookie di server (bukan
 * dari client), sesuai aturan CLAUDE.md soal role tidak boleh dari input client.
 */

const SESSION_ROLE_TO_SIDEBAR_ROLE: Record<Exclude<SessionRole, "unassigned">, SidebarRole> = {
  student: "siswa",
  mentor: "mentor",
  admin: "admin",
};

export default async function ProtectedLayout({ children }: { children: ReactNode }) {
  const cookieStore = await cookies();
  const session = await bacaSesi(cookieStore.get(SESSION_COOKIE_NAME)?.value);

  if (!session) {
    redirect("/login");
  }

  // FR-1.15: session sah TAPI profiling belum selesai (role masih "unassigned")
  // -> paksa balik ke /lengkapi-profil, cegah akses dashboard/fitur manapun lewat
  // ganti URL manual. `redirect()` bertipe `never`, jadi TypeScript otomatis
  // mempersempit session.role jadi selain "unassigned" di bawah baris ini.
  if (session.role === "unassigned") {
    redirect("/lengkapi-profil");
  }

  const role = SESSION_ROLE_TO_SIDEBAR_ROLE[session.role];

  // BR-27: cuma relevan untuk role Mentor — status tidak disimpan di session
  // cookie (cuma userId+role), jadi dibaca dari DB di sini.
  const mentorPendingPromise =
    session.role === "mentor"
      ? getMentorRoleStatus(session.userId).then((status) => status === "pending")
      : Promise.resolve(false);

  // Menu "Paket Latihan" (siswa): hanya bila penjualan aktif atau admin. Bendera dibaca dari cache singkat (60 detik), jadi tidak ada query tambahan per navigasi.
  const paketAktifPromise = session.role === "student" ? bolehTampilPaketUntuk(session.role) : Promise.resolve(false);

  const [mentorPending, accountData, paketAktif] = await Promise.all([
    mentorPendingPromise,
    getAccountMenuData(session.userId, session.role),
    paketAktifPromise,
  ]);

  const menuItems = getAccountMenuItems(session.role, accountData.canApplyMentor);

  return (
    <DashboardLayout
      role={role}
      mentorPending={mentorPending}
      firstName={accountData.firstName}
      fullName={accountData.fullName}
      avatarUrl={accountData.avatarUrl}
      menuItems={menuItems}
      referralLevel={accountData.referralLevel}
      latihanAktif={isLatihanSiswaAktif()}
      paketAktif={paketAktif}
    >
      {children}
    </DashboardLayout>
  );
}
