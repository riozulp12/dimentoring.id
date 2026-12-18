import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ROLE_DASHBOARD_PATH, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { supabaseServer } from "@/lib/supabase/server";
import { getKelasSaya, getRekomendasiKelas, type KelasSayaItem } from "@/lib/siswa/getKelasSayaData";
import { getInfoBeasiswaEvent } from "@/lib/dashboard/getInfoBeasiswaEvent";
import { formatDeadline } from "@/lib/shared/formatDeadline";
import { kartuRekomendasi } from "@/lib/shared/kartuRekomendasi";
import PageTitle from "@/components/dashboard/PageTitle";
import { ListCard } from "@/components/dashboard/DashboardOverview";
import KelasSayaCard from "@/components/siswa/KelasSayaCard";
import KepalaRekomendasi from "@/components/program/KepalaRekomendasi";
import RekomendasiKelas from "@/components/program/RekomendasiKelas";

/**
 * "Kelas Saya" — PRD Bagian 7.5 (Kelas Bimbingan). Kelas yang sudah lunas
 * dipisah "Sedang Berjalan"/"Selesai" berdasar Progress KEHADIRAN
 * (lib/shared/progresSesi.ts, sama dengan detail kelas), Rekomendasi Kelas
 * (maks 5, components/program/RekomendasiKelas.tsx), lalu "Event dan Beasiswa".
 * Siswa yang belum punya kelas lunas melihat rekomendasi itu sebagai ajakan.
 */

const MAX_EVENT_BEASISWA = 6;

function KelasSayaGroup({ judul, items, indexOffset }: { judul: string; items: KelasSayaItem[]; indexOffset: number }) {
  if (items.length === 0) return null;
  return (
    <div className="flex flex-col gap-3 sm:gap-4">
      <h3 className="text-lg font-semibold tracking-[-0.02em] text-black sm:text-xl">{judul}</h3>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3">
        {items.map((kelas, idx) => (
          <KelasSayaCard key={kelas.id} index={indexOffset + idx} {...kelas} />
        ))}
      </div>
    </div>
  );
}

export default async function KelasSayaPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;

  const cookieStore = await cookies();
  const session = await bacaSesi(cookieStore.get(SESSION_COOKIE_NAME)?.value);

  // (protected)/layout.tsx sudah memastikan session ada — di sini cuma jaga
  // supaya role LAIN tidak bisa buka halaman ini lewat URL.
  if (!session) return null;
  if (session.role !== "student") {
    redirect(ROLE_DASHBOARD_PATH[session.role]);
  }

  const { data: user } = await supabaseServer
    .from("users")
    .select("tingkat_kelas")
    .eq("id", session.userId)
    .maybeSingle();

  const [kelasSaya, eventBeasiswa] = await Promise.all([
    getKelasSaya(session.userId),
    getInfoBeasiswaEvent(MAX_EVENT_BEASISWA),
  ]);

  const punyaKelas = kelasSaya.length > 0;
  // Kelas yang belum diikuti: mapel tersulit + tingkat kelas, fallback kelas katalog lain.
  const kelasTawaran = kartuRekomendasi(
    await getRekomendasiKelas(session.userId, (user?.tingkat_kelas as string | null) ?? null),
  );

  const kelasBerjalan = kelasSaya.filter((kelas) => !kelas.selesai);
  const kelasSelesai = kelasSaya.filter((kelas) => kelas.selesai);

  return (
    <>
      <PageTitle value="Kelas Saya" />
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-8 p-4 sm:gap-10 sm:p-6 lg:gap-12 lg:p-10">
        {error ? (
          <p className="w-full rounded-[16px] bg-[#FFEBEB] px-4 py-3 text-center text-sm text-[#E70A0A] sm:text-base">
            {error}
          </p>
        ) : null}

        <section className="flex flex-col gap-4 sm:gap-6">
          {/* Belum punya kelas: section ini berisi rekomendasi, jadi "Lihat semua" ada di barisnya. */}
          <KepalaRekomendasi href={!punyaKelas && kelasTawaran.length > 0 ? "/program" : null}>
            <h2 className="text-xl font-semibold tracking-[-0.02em] text-black sm:text-2xl">Kelas Saya</h2>
          </KepalaRekomendasi>
          {punyaKelas ? (
            <>
              <KelasSayaGroup judul="Sedang Berjalan" items={kelasBerjalan} indexOffset={0} />
              <KelasSayaGroup judul="Selesai" items={kelasSelesai} indexOffset={kelasBerjalan.length} />
            </>
          ) : (
            <>
              <p className="rounded-[20px] border-[0.8px] border-[#E3E3E3] bg-white px-5 py-6 text-center text-base text-[#7E7C7C]">
                Kamu belum ikut kelas apa pun nih. Yuk telusuri kelas yang cocok untukmu dibawah ini
              </p>
              <RekomendasiKelas kelas={kelasTawaran} />
            </>
          )}
        </section>

        {punyaKelas && kelasTawaran.length > 0 ? (
          <section className="flex flex-col gap-4 sm:gap-6">
            <KepalaRekomendasi href="/program">
              <h2 className="text-xl font-semibold tracking-[-0.02em] text-black sm:text-2xl">
                Rekomendasi Kelas
              </h2>
            </KepalaRekomendasi>
            <RekomendasiKelas kelas={kelasTawaran} />
          </section>
        ) : null}

        {eventBeasiswa.length > 0 ? (
          <section>
            <ListCard
              title="Event dan Beasiswa"
              headerAction={{ href: "/beasiswa-event", label: "Lihat Semua" }}
              rows={eventBeasiswa.map((item) => ({
                left: item.judul,
                right: formatDeadline(item.deadline),
                rightColor: "text-[#E70A0A]",
              }))}
              emptyText=""
            />
          </section>
        ) : null}
      </div>
    </>
  );
}
