"use client";

import { useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import type { DataFormSnbt } from "@/lib/assessment/dataHalaman";
import FormSnbt from "./FormSnbt";

/** Data SNBT diambil saat tab ini dibuka; disimpan induk supaya pindah tab tidak mengambil ulang. */
export default function TabSnbt({ data, onMuat }: { data: DataFormSnbt | null; onMuat: (data: DataFormSnbt) => void }) {
  const [galat, setGalat] = useState<string | null>(null);
  const [percobaan, setPercobaan] = useState(0);

  useEffect(() => {
    if (data) return;
    const batal = new AbortController();
    (async () => {
      try {
        const res = await fetch("/api/assessment/snbt", { signal: batal.signal });
        const json = await res.json();
        if (!res.ok || !json.success) setGalat(json.error ?? "Assessment SNBT belum bisa dimuat. Coba lagi nanti.");
        else onMuat({ konfigurasi: json.konfigurasi, options: json.options });
      } catch {
        if (!batal.signal.aborted) setGalat("Gagal terhubung ke server. Periksa koneksi internet kamu.");
      }
    })();
    return () => batal.abort();
  }, [data, onMuat, percobaan]);

  if (data) return <FormSnbt konfigurasi={data.konfigurasi} options={data.options} />;

  return (
    <section className="flex min-h-[240px] w-full flex-col items-center justify-center gap-4 rounded-[32px] border-[0.6px] border-[#E3E3E3] bg-white px-5 py-12 text-center">
      {galat ? (
        <>
          <p className="text-base text-[#E70A0A]">{galat}</p>
          <Button
            size="md"
            onClick={() => {
              setGalat(null);
              setPercobaan((n) => n + 1);
            }}
          >
            Coba lagi
          </Button>
        </>
      ) : (
        <p role="status" className="text-base text-[#7E7C7C]">
          Memuat data SNBT...
        </p>
      )}
    </section>
  );
}
