import { buttonClassName } from "@/components/ui/buttonClassName";
import { TAUTAN_WA } from "@/lib/email/layoutEmail";

// Pesan terisi tanpa data pribadi.
const TAUTAN_BANTUAN = `${TAUTAN_WA}?text=${encodeURIComponent(
  "Halo Dimentoring, saya belum bisa mulai Latihan Soal dari jaringan saya. Bisa dibantu?",
)}`;

/** Batas akun baru per jaringan tercapai. Pesannya dari server, tanpa angka batas. */
export default function KartuBatasAkun({ teks }: { teks: string }) {
  return (
    <section role="alert" className="flex flex-col gap-3 rounded-[20px] border border-primary-line bg-primary-soft p-4 sm:p-5">
      <p className="text-sm font-medium text-black">{teks}</p>
      <a
        href={TAUTAN_BANTUAN}
        target="_blank"
        rel="noopener noreferrer"
        className={buttonClassName({ size: "lg", className: "w-full sm:w-fit" })}
      >
        Hubungi lewat WhatsApp
      </a>
    </section>
  );
}
