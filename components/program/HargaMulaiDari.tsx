import type { ReactNode } from "react";
import HargaCoret from "@/components/ui/HargaCoret";
import { formatRupiah } from "@/lib/shared/kelasDiskon";
import { TEKS_AJAKAN_SESI, type ringkasanHargaKartu } from "@/lib/shared/kartuHargaMulai";

/**
 * Tampilan harga "Mulai dari" kelas private online (saklar SESI_PILIHAN_AKTIF hidup) — SATU komponen untuk kartu kelas
 * (KelasCardMeta) dan halaman detail kelas. Angka dari `ringkasanHargaKartu` (lib/shared/kartuHargaMulai.ts →
 * hargaMulaiDari di lib/shared/hargaSesi.ts), tidak ada rumus di sini. Komponen server, tanpa state.
 *
 * Susunan: "Mulai dari" kecil regular abu-abu; harga bold warna primary (lebih besar dari judul); kalimat ajakan kecil;
 * bila kelas diskon: satu baris "Paket N sesi: <harga coret> <harga setelah diskon>" untuk paket penuh.
 */
/** Angka coret di samping harga utama; tanpa coret, harga utama dirender apa adanya. */
export function DenganCoret({ coret, kanan = false, children }: { coret?: string | null; kanan?: boolean; children: ReactNode }) {
  if (!coret) return <>{children}</>;
  return (
    <span className={`flex flex-wrap items-baseline gap-x-2 ${kanan ? "sm:justify-end" : ""}`}>
      <HargaCoret teks={coret} />
      {children}
    </span>
  );
}

export default function HargaMulaiDari({
  ringkasan,
  harga,
  diskonAktif,
  varian,
  compact = false,
}: {
  ringkasan: NonNullable<ReturnType<typeof ringkasanHargaKartu>>;
  /** kelas.harga (harga tercantum, dicoret bila diskon). */
  harga: number;
  diskonAktif: boolean;
  varian: "kartu" | "detail";
  compact?: boolean;
}) {
  const detail = varian === "detail";
  const kecil = compact ? "text-[11px] sm:text-xs" : "text-xs";
  return (
    <div className={`flex min-w-0 flex-col ${detail ? "shrink-0 sm:items-end" : ""}`}>
      <span className={`font-normal text-[#7E7C7C] ${detail ? "text-sm" : kecil}`}>Mulai dari</span>
      <DenganCoret coret={ringkasan.mulaiCoret} kanan={detail}>
        <span
          className={[
            "font-bold whitespace-nowrap text-[#081EEA]",
            detail ? "text-2xl sm:text-3xl" : compact ? "text-lg sm:text-xl" : "text-xl",
          ].join(" ")}
        >
          {ringkasan.mulaiDari}
        </span>
      </DenganCoret>
      <span className={`text-[#7E7C7C] ${detail ? "text-sm" : kecil}`}>{TEKS_AJAKAN_SESI}</span>
      {diskonAktif ? (
        <span className={`mt-1 text-[#7E7C7C] ${detail ? "text-sm" : kecil}`}>
          Paket {ringkasan.jumlahSesi} sesi: <s className="decoration-[#DC2626]">{formatRupiah(harga)}</s>{" "}
          <span className="font-semibold text-[#DC2626]">{ringkasan.hargaPaket}</span>
        </span>
      ) : null}
    </div>
  );
}

/**
 * Harga kartu rekomendasi kelas dan kartu paket: gaya yang SAMA dengan harga kartu /program (HargaMulaiDari ukuran
 * compact): label kecil abu-abu, angka tebal primary. `label` kosong = angka saja (harga satu paket).
 */
export function HargaRingkas({ angka, label, coret }: { angka: string; label?: string; coret?: string }) {
  return (
    <div className="flex min-w-0 flex-col">
      {label ? <span className="font-normal text-[#7E7C7C] text-[11px] sm:text-xs">{label}</span> : null}
      <DenganCoret coret={coret}>
        <span className="font-bold whitespace-nowrap text-[#081EEA] text-lg sm:text-xl">{angka}</span>
      </DenganCoret>
    </div>
  );
}

/**
 * Harga satu angka untuk kartu kelas NON-private-online (mis. offline, grup): tipografi IDENTIK dengan HargaMulaiDari
 * (label kecil abu-abu, harga tebal primary lebih besar), label "Harga paket" menggantikan "Mulai dari", tanpa kalimat
 * ajakan sesi. Nilai TIDAK berubah: `hargaSetelahDiskon` (sama dengan yang ditagih; = harga bila tanpa diskon).
 * Bila diskon aktif: satu baris kecil dengan harga asli dicoret di bawahnya.
 */
export function HargaPaket({
  harga,
  hargaSetelahDiskon,
  diskonAktif,
  compact = false,
  coret = null,
}: {
  /** Angka coret dari hargaCoretTampil; menggantikan coret diskon (satu angka coret saja). */
  coret?: number | null;
  harga: number;
  hargaSetelahDiskon: number;
  diskonAktif: boolean;
  compact?: boolean;
}) {
  const kecil = compact ? "text-[11px] sm:text-xs" : "text-xs";
  return (
    <div className="flex min-w-0 flex-col">
      <span className={`font-normal text-[#7E7C7C] ${kecil}`}>Harga paket</span>
      <DenganCoret coret={coret === null ? null : formatRupiah(coret)}>
        <span className={["font-bold whitespace-nowrap text-[#081EEA]", compact ? "text-lg sm:text-xl" : "text-xl"].join(" ")}>
          {formatRupiah(diskonAktif ? hargaSetelahDiskon : harga)}
        </span>
      </DenganCoret>
      {diskonAktif && coret === null ? (
        <span className={`mt-1 text-[#7E7C7C] ${kecil}`}>
          <s className="decoration-[#DC2626]">{formatRupiah(harga)}</s>
        </span>
      ) : null}
    </div>
  );
}
