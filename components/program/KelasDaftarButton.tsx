import Link from "next/link";
import { AKSI } from "@/lib/analytics/kunciMenu";
import TombolTanyaAdmin from "@/components/program/TombolTanyaAdmin";
import Button from "@/components/ui/Button";
import { buttonClassName } from "@/components/ui/buttonClassName";
import type { SessionRole } from "@/lib/auth/session";
import { resolveKelasDaftarAction } from "@/lib/shared/kelasDaftarTarget";
import { isCheckoutInternalReady } from "@/lib/shared/checkoutGuard";

/**
 * Tombol "Daftar Sekarang" kelas — dipakai card /program (lewat KelasCardMeta)
 * DAN halaman detail publik app/program/kelas/[kelasId]/page.tsx.
 * Aturan tujuannya ada di SATU tempat: lib/shared/kelasDaftarTarget.ts.
 *
 * Dirender sebagai <a>/<Link> dengan href asli (bukan router.push di onClick)
 * supaya bisa dibuka di tab baru dan cocok dengan pola stretched-link
 * KelasCardFrame — tombol ini BUKAN anak dari Link kartu, cuma ditumpuk di
 * atasnya (lihat KelasCardFrame.tsx), jadi klik tombol tidak pernah ikut ke
 * halaman detail.
 */

export interface KelasDaftarButtonProps {
  kelasId: string;
  /** Kelas penuh menurut SATU aturan kapasitas (lib/shared/kapasitasKelas.ts). */
  penuh: boolean;
  /** kelas.pendaftaran_ditutup (lewat kapasitasInfo.ditutup) — tombol disabled "Pendaftaran Ditutup", bukan link. */
  ditutup?: boolean;
  sessionRole: SessionRole | null;
  /** Kolom kelas.link_lynkid ("Input Link Pendaftaran" di Kelola Kelas). */
  linkLynkid: string | null;
  /** "card" = tombol kecil di card listing; "detail" = tombol besar full-width
   * di halaman detail, dengan keterangan di bawahnya saat disabled. */
  variant?: "card" | "detail";
  /** Card dirender 2 kolom di mobile (grid /program) — padding tombol
   * dikecilkan & label panjang dipendekkan HANYA di breakpoint dasar supaya
   * teks `whitespace-nowrap` tidak keluar dari card. Mulai `sm:` kembali
   * normal, jadi tablet/desktop tidak berubah. */
  compact?: boolean;
  /** Hanya halaman detail: judul kelas untuk tombol WhatsApp "Tanya Admin" di sampingnya. */
  judulTanyaAdmin?: string;
}

export default function KelasDaftarButton({
  kelasId,
  penuh,
  ditutup = false,
  sessionRole,
  linkLynkid,
  variant = "card",
  compact = false,
  judulTanyaAdmin,
}: KelasDaftarButtonProps) {
  const action = resolveKelasDaftarAction({
    kelasId,
    penuh,
    ditutup,
    linkPendaftaran: linkLynkid,
    sessionRole,
    isCheckoutInternalReady: isCheckoutInternalReady(),
  });

  const isDetail = variant === "detail";
  const size = isDetail ? "lg" : "sm";
  // Ponsel: atas-bawah selebar penuh. Mulai md: berdampingan 2:1.
  const bersandingan = isDetail && judulTanyaAdmin !== undefined;
  const widthClass = bersandingan ? "w-full md:flex-[2_1_0%]" : isDetail ? "w-full" : compact ? "w-full px-3 sm:px-5" : "w-full";
  const sebaris = (utama: React.ReactNode) =>
    bersandingan ? (
      <div className="flex flex-col gap-2 md:flex-row">
        {utama}
        <TombolTanyaAdmin kelasId={kelasId} judul={judulTanyaAdmin} className="w-full md:flex-[1_1_0%]" />
      </div>
    ) : (
      utama
    );

  if (action.kind === "disabled") {
    const label =
      compact && action.labelCompact !== action.label ? (
        <>
          <span className="sm:hidden">{action.labelCompact}</span>
          <span className="hidden sm:inline">{action.label}</span>
        </>
      ) : (
        action.label
      );

    const button = (
      <Button type="button" variant="primary" size={size} className={widthClass} disabled title={action.keterangan}>
        {label}
      </Button>
    );

    if (!isDetail) return button;
    return (
      <>
        {sebaris(button)}
        <p className="text-center text-sm text-[#7E7C7C]">{action.keterangan}</p>
      </>
    );
  }

  const className = buttonClassName({ variant: "primary", size, className: widthClass });

  if (action.kind === "external") {
    return sebaris(
      <a href={action.href} data-menu-key={AKSI.daftarKelas} target="_blank" rel="noopener noreferrer" className={className}>
        Daftar Sekarang
      </a>,
    );
  }

  return sebaris(
    <Link href={action.href} data-menu-key={AKSI.daftarKelas} className={className}>
      Daftar Sekarang
    </Link>,
  );
}
