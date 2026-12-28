"use client";

import { buttonClassName } from "@/components/ui/buttonClassName";
import { trackKlik } from "@/lib/analytics/metaPixel";
import { tautanTanyaKelas } from "@/lib/shared/tautanTanyaKelas";

/** Tombol sekunder "Tanya Admin" di samping "Daftar Sekarang" (halaman detail kelas). Selalu aktif. */
export default function TombolTanyaAdmin({ kelasId, judul, className }: { kelasId: string; judul: string; className?: string }) {
  return (
    <a
      href={tautanTanyaKelas(kelasId, judul)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Tanya admin lewat WhatsApp tentang kelas ini"
      onClick={() => trackKlik("klik_whatsapp_kelas")}
      className={buttonClassName({
        variant: "secondary",
        size: "lg",
        className: `gap-2 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#081EEA] ${className ?? ""}`,
      })}
    >
      Tanya Admin
      <svg viewBox="0 0 24 24" fill="#25D366" className="h-5 w-5 shrink-0" aria-hidden="true" focusable="false">
        <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.15l-.3-.18-3 .78.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.25-.12-1.47-.72-1.7-.8-.23-.09-.39-.13-.56.12-.16.25-.64.8-.78.97-.15.17-.29.19-.54.06-.25-.12-1.05-.39-2-1.23a7.4 7.4 0 0 1-1.38-1.72c-.15-.25-.02-.38.11-.5.11-.11.25-.29.37-.44.13-.14.17-.25.25-.41.08-.17.04-.31-.02-.44-.06-.12-.56-1.34-.76-1.84-.2-.48-.41-.42-.56-.43h-.48a.92.92 0 0 0-.66.31c-.23.25-.87.85-.87 2.07s.89 2.4 1.01 2.57c.13.16 1.75 2.67 4.24 3.74.59.26 1.05.41 1.41.52.6.19 1.14.16 1.56.1.48-.07 1.47-.6 1.67-1.18.21-.58.21-1.07.15-1.18-.06-.1-.23-.16-.48-.28Z" />
      </svg>
    </a>
  );
}
