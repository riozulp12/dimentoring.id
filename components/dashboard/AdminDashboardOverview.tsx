import Link from "next/link";
import type { ReactNode } from "react";
import type {
  AdminStats,
  MentorPengajuan,
  SiswaTerbaru,
} from "@/lib/admin/dashboardData";
import type { PembeliKelas } from "@/lib/admin/getRiwayatTransaksiData";
import ApprovalMentorList from "@/components/admin/ApprovalMentorList";
import { PAYMENT_STATUS_BADGE_CLASS, PAYMENT_STATUS_LABEL } from "@/lib/shared/paymentLabels";

/** Dashboard Admin — PRD Bagian 5, Bagian 8 BR-2 & BR-31. */

export interface AdminDashboardOverviewProps {
  adminName: string;
  stats: AdminStats;
  mentorPengajuan: MentorPengajuan[];
  siswaTerbaru: SiswaTerbaru[];
  pembeliKelas: PembeliKelas[];
}

function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={`flex flex-col rounded-[20px] border-[0.8px] border-[#E3E3E3] bg-white px-5 py-4 sm:px-8 sm:py-5 ${className}`}
    >
      {children}
    </div>
  );
}

function EmptyState({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
      <p className="text-base text-[#7E7C7C]">{text}</p>
    </div>
  );
}

function StatCard({
  label,
  value,
  unit,
  href,
}: {
  label: string;
  value: string;
  unit: string;
  href?: string;
}) {
  const content = (
    <Card
      className={`items-center justify-center gap-3 text-center transition-colors sm:gap-4 ${
        href ? "cursor-pointer hover:border-[#081EEA]" : ""
      }`}
    >
      <p className="whitespace-nowrap text-base text-[#7E7C7C]">{label}</p>
      <p className="flex items-end gap-2 text-xl font-semibold tracking-[-0.02em] text-black">
        {value}
        <span className="text-base font-normal">{unit}</span>
      </p>
    </Card>
  );

  if (href) {
    return (
      <Link href={href} className="block">
        {content}
      </Link>
    );
  }
  return content;
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
}

function formatWaktuBayar(iso: string) {
  const teks = new Date(iso).toLocaleString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta",
  });
  return `${teks} WIB`;
}

export default function AdminDashboardOverview({
  adminName,
  stats,
  mentorPengajuan,
  siswaTerbaru,
  pembeliKelas,
}: AdminDashboardOverviewProps) {
  return (
    <div
      className={`font-inter mx-auto flex w-full max-w-[1600px] flex-col gap-6 p-4 sm:gap-8 sm:p-6 lg:gap-10 lg:p-10`}
    >
      <div className="flex flex-col gap-1 sm:gap-2">
        <h1 className="text-2xl font-bold tracking-[-0.02em] text-black sm:text-3xl">
          Haloo {adminName} 👋
        </h1>
        <p className="text-base text-black">Ringkasan operasional Dimentoring hari ini</p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-4 lg:gap-8">
        <StatCard label="Siswa Terdaftar" value={String(stats.siswaTerdaftar)} unit="Siswa" />
        <StatCard label="Mentor Aktif" value={String(stats.mentorAktif)} unit="Mentor" />
        <StatCard
          label="Mentor Menunggu Approval"
          value={String(stats.mentorMenungguApproval)}
          unit="Mentor"
          href="/approval-mentor"
        />
        <StatCard
          label="Konten AI Menunggu Review"
          value={String(stats.kontenMenungguReview)}
          unit="Item"
          href="/kelola-konten?tab=review"
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 lg:gap-10">
        <Card className="gap-5 sm:gap-6 lg:col-span-2">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-lg font-semibold tracking-[-0.02em] text-black sm:text-xl">
              Antrian Approval Mentor
            </h3>
            <Link href="/approval-mentor" className="shrink-0 text-sm font-medium text-[#081EEA]">
              Lihat Semua
            </Link>
          </div>
          <ApprovalMentorList items={mentorPengajuan} />
        </Card>

        <div className="flex flex-col gap-6 lg:gap-10">
          <Card className="gap-4 sm:gap-5">
            <h3 className="text-lg font-semibold tracking-[-0.02em] text-black sm:text-xl">
              Pendaftaran Siswa Terbaru
            </h3>
            {siswaTerbaru.length === 0 ? (
              <EmptyState text="Belum ada siswa yang daftar." />
            ) : (
              <div className="flex flex-col">
                {siswaTerbaru.map((s, index) => (
                  <div key={`${s.nama}-${index}`}>
                    {index > 0 ? <div className="h-px w-full bg-[#E3E3E3]" /> : null}
                    <div className="flex items-center justify-between gap-3 py-2.5 sm:py-3">
                      <p className="min-w-0 truncate text-base text-black">{s.nama}</p>
                      <p className="shrink-0 text-base text-[#7E7C7C]">{formatDate(s.tanggalDaftar)}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>

      <Card className="gap-4 sm:gap-5">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-lg font-semibold tracking-[-0.02em] text-black sm:text-xl">Pembeli kelas terbaru</h3>
          <Link href="/riwayat-transaksi" className="shrink-0 text-sm font-medium text-[#081EEA]">
            Lihat semua
          </Link>
        </div>
        {pembeliKelas.length === 0 ? (
          <EmptyState text="Belum ada pembelian kelas yang lunas." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-left text-sm">
              <thead>
                <tr className="border-b border-[#E3E3E3] text-[#7E7C7C]">
                  {["Nama siswa", "Nama kelas", "Waktu bayar", "Status"].map((judul) => (
                    <th key={judul} className="py-2 pr-4 font-medium">
                      {judul}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pembeliKelas.map((p) => (
                  <tr key={p.id} className="border-b border-[#E3E3E3] text-black last:border-0">
                    <td className="py-2.5 pr-4">
                      <Link href={`/riwayat-transaksi?id=${p.id}`} className="font-medium text-[#081EEA]">
                        {p.namaSiswa}
                      </Link>
                    </td>
                    <td className="py-2.5 pr-4">{p.kelasNama ?? "(kelas terhapus)"}</td>
                    <td className="whitespace-nowrap py-2.5 pr-4">{p.waktuBayar ? formatWaktuBayar(p.waktuBayar) : "-"}</td>
                    <td className="py-2.5">
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${PAYMENT_STATUS_BADGE_CLASS[p.status]}`}>
                        {PAYMENT_STATUS_LABEL[p.status]}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
