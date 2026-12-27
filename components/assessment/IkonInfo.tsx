"use client";

import { useEffect, useId, useRef, useState } from "react";
import { harusTutup } from "@/lib/assessment/tutupPopover";

const POSISI = { kiri: "sm:left-0", kanan: "sm:right-0", tengah: "sm:left-1/2 sm:-translate-x-1/2" };

/** Tombol "i" dengan popover keterangan. Dibuka lewat klik/ketuk/keyboard, bukan hover. */
export default function IkonInfo({
  label,
  teks,
  rata = "kanan",
  bukaAwal = false,
}: {
  /** aria-label tombol. */
  label: string;
  /** Satu item = satu paragraf. */
  teks: string[];
  /** Posisi popover terhadap tombol di layar lebar. */
  rata?: "kiri" | "kanan" | "tengah";
  bukaAwal?: boolean;
}) {
  const [buka, setBuka] = useState(bukaAwal);
  const wadah = useRef<HTMLDivElement>(null);
  const tombol = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!buka) return;
    const tangani = (e: Event) => {
      const diDalam = wadah.current?.contains(e.target as Node) ?? false;
      if (!harusTutup({ type: e.type, key: (e as KeyboardEvent).key }, diDalam)) return;
      setBuka(false);
      if (e.type === "keydown") tombol.current?.focus();
    };
    document.addEventListener("pointerdown", tangani);
    document.addEventListener("keydown", tangani);
    return () => {
      document.removeEventListener("pointerdown", tangani);
      document.removeEventListener("keydown", tangani);
    };
  }, [buka]);

  return (
    <div ref={wadah} className="relative inline-flex shrink-0">
      <button
        ref={tombol}
        type="button"
        aria-label={label}
        aria-expanded={buka}
        aria-controls={buka ? id : undefined}
        onClick={() => setBuka((v) => !v)}
        className="-my-1.5 flex h-8 w-8 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-[#081EEA]"
      >
        <span
          aria-hidden="true"
          className="flex h-[18px] w-[18px] items-center justify-center rounded-full border border-[#081EEA] text-xs font-semibold leading-none text-[#081EEA]"
        >
          i
        </span>
      </button>
      {buka ? (
        <div
          id={id}
          role="note"
          // Di HP menempel di bawah layar supaya tidak keluar layar.
          className={`fixed inset-x-4 bottom-4 z-50 flex max-h-[70vh] flex-col gap-2 overflow-y-auto rounded-[16px] border border-[#E3E3E3] bg-white p-4 text-left text-xs font-normal leading-snug tracking-normal text-black shadow-lg sm:absolute sm:inset-x-auto sm:bottom-auto sm:top-full sm:w-80 sm:text-sm ${POSISI[rata]}`}
        >
          {teks.map((b) => (
            <p key={b}>{b}</p>
          ))}
        </div>
      ) : null}
    </div>
  );
}
