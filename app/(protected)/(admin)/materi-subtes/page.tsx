import { redirect } from "next/navigation";
import Link from "next/link";
import PageTitle from "@/components/dashboard/PageTitle";
import MateriSubtesClient, { type MateriAdmin } from "@/components/admin/MateriSubtesClient";
import { ROLE_DASHBOARD_PATH } from "@/lib/auth/session";
import { hasRoleAktif } from "@/lib/admin/enrollmentManual";
import { daftarSubtes, sesiSaatIni } from "@/lib/ruangMentor/data";
import { supabaseServer } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function MateriSubtesPage() {
  const session = await sesiSaatIni();
  if (!session) return null;
  if (session.role !== "admin") redirect(ROLE_DASHBOARD_PATH[session.role]);
  if ((await hasRoleAktif(session.userId, "admin")) !== true) redirect("/login");

  const [subtes, materi] = await Promise.all([
    daftarSubtes("semua"),
    supabaseServer
      .from("materi_subtes")
      .select("id, subtes_id, judul, deskripsi, urutan, status, ukuran_bytes")
      .is("diarsipkan_pada", null)
      .order("urutan")
      .order("dibuat_pada"),
  ]);
  if (materi.error) console.error("[materi-subtes] baca daftar gagal:", materi.error);

  return (
    <>
      <PageTitle value="Materi Subtes" />
      <div className="mx-auto flex w-full max-w-[900px] flex-col gap-6 p-4 sm:p-6 lg:p-10">
        <Link href="/ruang-mentor" prefetch={false} className="text-sm font-semibold underline">
          Lihat Ruang Mentor
        </Link>
        {subtes === "gagal" || materi.error ? (
          <p className="text-sm text-muted">Data gagal dimuat. Coba muat ulang halaman.</p>
        ) : (
          <MateriSubtesClient subtes={subtes} materi={(materi.data ?? []) as MateriAdmin[]} />
        )}
      </div>
    </>
  );
}
