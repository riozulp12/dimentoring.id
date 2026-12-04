import DaftarLeadLink from "@/components/beasiswa-event/DaftarLeadLink";
import { sudahLewatTenggat } from "@/lib/shared/kontenInfoTerbuka";

/** Tombol daftar di detail konten info. Saat nonaktif, tautan eksternalnya tidak ikut dirender sama sekali. */
export default function TombolDaftarKonten({
  status,
  deadline,
  link,
  tipe,
}: {
  status: string;
  deadline: string | null;
  link: string | null;
  tipe?: string;
}) {
  let ctaLabel = "Daftar Sekarang";
  let ctaDisabled = true;
  if (sudahLewatTenggat(deadline)) {
    ctaLabel = "Pendaftaran ditutup";
  } else if (status === "ditutup") {
    ctaLabel = "Pendaftaran Sudah Ditutup";
  } else if (!link) {
    ctaLabel = "Link Pendaftaran Belum Tersedia";
  } else {
    ctaDisabled = false;
  }

  if (ctaDisabled) {
    return (
      <span
        aria-disabled="true"
        className="inline-flex w-fit cursor-not-allowed items-center justify-center rounded-[18px] bg-[#E3E3E3] px-6 py-2.5 text-sm font-medium text-[#7E7C7C] sm:text-base"
      >
        {ctaLabel}
      </span>
    );
  }
  return (
    <DaftarLeadLink
      href={link as string}
      kategori={tipe}
      className="inline-flex w-fit items-center justify-center rounded-[18px] bg-[#081EEA] px-6 py-2.5 text-sm font-medium text-white transition hover:opacity-90 sm:text-base"
    >
      {ctaLabel}
    </DaftarLeadLink>
  );
}
