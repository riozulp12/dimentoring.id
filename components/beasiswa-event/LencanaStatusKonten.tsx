import { KONTEN_INFO_STATUS_BADGE_CLASS, KONTEN_INFO_STATUS_LABEL } from "@/lib/shared/kontenInfoLabels";
import { sudahLewatTenggat } from "@/lib/shared/kontenInfoTerbuka";

const ABU = "bg-gray-100 text-[#7E7C7C]";

/** Lencana status konten info di tampilan publik. Tenggat yang lewat mengalahkan status tersimpan. */
export default function LencanaStatusKonten({ status, deadline }: { status: string; deadline: string | null }) {
  const lewat = sudahLewatTenggat(deadline);
  return (
    <span
      className={`inline-flex w-fit items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
        lewat ? ABU : (KONTEN_INFO_STATUS_BADGE_CLASS[status] ?? ABU)
      }`}
    >
      {lewat ? "Berakhir" : (KONTEN_INFO_STATUS_LABEL[status] ?? status)}
    </span>
  );
}
