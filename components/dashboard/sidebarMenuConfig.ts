/**
 * Data menu sidebar per role (Siswa/Mentor/Admin) — PRD Bagian 5 & 12.1.
 * Sengaja dipisah dari sidebar.tsx supaya penambahan/perubahan menu tidak
 * perlu menyentuh logic komponen, cukup edit data di sini.
 */

import type { FiturSegeraId } from "@/lib/shared/fiturSegera";

export type SidebarRole ="siswa" | "mentor" | "admin";

export type SidebarIconKey =
  | "dashboard"
  | "assessment"
  | "kelas"
  | "tryout"
  | "referral"
  | "beasiswa"
  | "ai-mentor"
  | "setting"
  | "analytics"
  | "promo"
  | "logout";

export interface SidebarMenuItem {
  icon: SidebarIconKey;
  label: string;
  href: string;
  /** BR-27: item ini dikunci (disabled + tooltip) selama UserRole Mentor berstatus 'pending'. */
  lockedForPendingMentor?: boolean;
  /** Menu ini menuju fitur yang bisa digembok (lib/shared/fiturSegera.ts): kalau belum dibuka, tampil lencana "Segera hadir". Tetap bisa diklik. */
  fiturId?: FiturSegeraId;
  /** Hanya tampil bila saklar Latihan Siswa menyala (lihat menuSidebar). */
  butuhLatihan?: boolean;
  /** Alamat lain yang juga menandai item ini aktif (halaman yang digabung dalam satu menu). */
  aktifJuga?: string[];
}

export interface SidebarMenuGroup {
  group: string;
  items: SidebarMenuItem[];
}

/** Item aktif bila path = href (atau salah satu aktifJuga) maupun turunannya. */
export function itemAktif(pathname: string, item: Pick<SidebarMenuItem, "href" | "aktifJuga">): boolean {
  return [item.href, ...(item.aktifJuga ?? [])].some((h) => pathname === h || pathname.startsWith(`${h}/`));
}

/** Halaman Admin di bawah menu "Studio Soal"; yang pertama tab bawaan. */
export const TAB_STUDIO_SOAL = [
  { label: "Bank Soal", href: "/bank-soal" },
  { label: "Unggah Soal", href: "/impor-soal" },
  { label: "Penugasan", href: "/penugasan-studio-soal" },
] as const;

export type RuteStudioSoal = (typeof TAB_STUDIO_SOAL)[number]["href"];

export const sidebarMenus: Record<SidebarRole, SidebarMenuGroup[]> = {
  siswa: [
    {
      group: "Belajar",
      items: [
        { icon: "dashboard", label: "Dashboard", href: "/dashboard/siswa" },
        { icon: "assessment", label: "Assessment Prediksi PTN", href: "/assessment" },
        { icon: "kelas", label: "Kelas Saya", href: "/kelas" },
        { icon: "assessment", label: "Latihan Soal", href: "/latihan-soal", butuhLatihan: true },
        { icon: "tryout", label: "Try Out", href: "/tryout", fiturId: "tryout" },
        { icon: "referral", label: "Pembayaran Saya", href: "/pembayaran" },
      ],
    },
    {
      group: "Lainnya",
      items: [
        { icon: "referral", label: "Referral & Poin", href: "/referral" },
        { icon: "beasiswa", label: "Beasiswa & Event", href: "/beasiswa-event" },
        // AI Mentor sengaja disembunyikan dari sidebar — fitur belum pernah
        // dibangun (belum ada spesifikasi PRD), entry ini dulu link mati ke
        // /ai-mentor yang tidak punya halaman. Route/file TIDAK dihapus
        // karena memang belum pernah ada, cuma entry menu ini yang ditahan.
      ],
    },
  ],
  mentor: [
    {
      group: "Mengajar",
      items: [
        { icon: "dashboard", label: "Dashboard", href: "/dashboard/mentor" },
        { icon: "kelas", label: "Kelas Saya", href: "/kelas-saya", lockedForPendingMentor: true },
        { icon: "referral", label: "Siswa Saya", href: "/siswa-binaan", lockedForPendingMentor: true },
        {
          icon: "assessment",
          label: "Materi & Latihan Soal",
          href: "/review-konten",
          lockedForPendingMentor: true,
        },
        { icon: "tryout", label: "Studio Soal", href: "/studio-soal", lockedForPendingMentor: true },
        { icon: "kelas", label: "Ruang Mentor", href: "/ruang-mentor", lockedForPendingMentor: true },
        { icon: "beasiswa", label: "Honor", href: "/honor", lockedForPendingMentor: true },
        { icon: "beasiswa", label: "Beasiswa & Event", href: "/beasiswa-event" },
      ],
    },
  ],
  admin: [
    {
      group: "Operasional",
      items: [
        { icon: "dashboard", label: "Dashboard", href: "/dashboard/admin" },
        { icon: "tryout", label: "Manajemen Mentor", href: "/approval-mentor" },
        { icon: "ai-mentor", label: "Manajemen Siswa", href: "/manajemen-siswa" },
        { icon: "kelas", label: "Kelola Kelas", href: "/kelola-kelas" },
        { icon: "tryout", label: "Kelola Paket Latihan", href: "/kelola-paket-latihan" },
        { icon: "kelas", label: "Sesi Perlu Ditinjau", href: "/sesi-review" },
        { icon: "referral", label: "Referral Perlu Ditinjau", href: "/referral-tinjauan" },
        { icon: "referral", label: "Rekap Ambassador", href: "/rekap-ambassador" },
        { icon: "assessment", label: "Kelola Assessment", href: "/kelola-assessment" },
        { icon: "assessment", label: "Pemetaan Prodi", href: "/pemetaan-prodi" },
        { icon: "assessment", label: "Kelompok Prodi", href: "/kelompok-prodi" },
        { icon: "tryout", label: "Studio Soal", href: TAB_STUDIO_SOAL[0].href, aktifJuga: TAB_STUDIO_SOAL.map((t) => t.href) },
        { icon: "kelas", label: "Materi Subtes", href: "/materi-subtes" },
        { icon: "setting", label: "Undang Admin", href: "/undang-admin" },
      ],
    },
    {
      group: "Bisnis",
      items: [
        { icon: "beasiswa", label: "Kelola Konten", href: "/kelola-konten" },
        { icon: "referral", label: "Riwayat Transaksi", href: "/riwayat-transaksi" },
        { icon: "referral", label: "Refund & Anomali", href: "/refund-pembayaran" },
        { icon: "promo", label: "Kode Promo", href: "/kode-promo" },
        { icon: "analytics", label: "Analytics", href: "/analytics" },
        { icon: "referral", label: "Leads", href: "/leads" },
      ],
    },
  ],
};

/** Menu satu role sesudah item yang saklarnya mati dibuang. Saklar dibaca di server. */
export function menuSidebar(role: SidebarRole, { latihanAktif = false }: { latihanAktif?: boolean } = {}): SidebarMenuGroup[] {
  return sidebarMenus[role].map((g) => ({ ...g, items: g.items.filter((i) => latihanAktif || !i.butuhLatihan) }));
}

/** Item bawah (Pengaturan/Keluar) — sama polanya di semua role, cuma href beda. */
export const sidebarBottomMenus: Record<SidebarRole, SidebarMenuItem[]> = {
  siswa: [
    { icon: "setting", label: "Pengaturan", href: "/pengaturan" },
    { icon: "logout", label: "Keluar", href: "/api/auth/logout" },
  ],
  mentor: [
    { icon: "setting", label: "Pengaturan", href: "/pengaturan" },
    { icon: "logout", label: "Keluar", href: "/api/auth/logout" },
  ],
  admin: [
    { icon: "setting", label: "Pengaturan", href: "/pengaturan" },
    { icon: "logout", label: "Keluar", href: "/api/auth/logout" },
  ],
};
