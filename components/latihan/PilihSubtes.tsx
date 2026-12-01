"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import KartuMasuk from "@/components/latihan/KartuMasuk";
import type { SisaKuota } from "@/lib/latihan/server";
import { buatAlurLatihan } from "@/lib/shared/latihan/klien";

export default function PilihSubtes({
  subtes,
  kuota: kuotaAwal,
  siswa,
  perluKlaim,
}: {
  subtes: { id: string; nama: string }[];
  kuota: SisaKuota;
  siswa: boolean;
  perluKlaim: boolean;
}) {
  const router = useRouter();
  const [alur] = useState(() => buatAlurLatihan({ ambil: (url, init) => fetch(url, init), perluKlaim }));
  const [kuota, setKuota] = useState(kuotaAwal);
  const [memuatId, setMemuatId] = useState<string | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  const [mintaMasuk, setMintaMasuk] = useState(false);
  const kotakMasuk = useRef<HTMLDivElement>(null);

  // Baru masuk: pindahkan latihan anonim ke akun, lalu segarkan sisa jatah.
  useEffect(() => {
    if (!perluKlaim) return;
    let batal = false;
    alur.klaim().then(async (ok) => {
      if (!ok) return;
      const r = await fetch("/api/latihan/kuota").catch(() => null);
      const isi = r?.ok ? await r.json().catch(() => null) : null;
      if (!batal && isi?.kuota) setKuota(isi.kuota);
    });
    return () => {
      batal = true;
    };
  }, [alur, perluKlaim]);

  const tampilMasuk = !siswa && (mintaMasuk || kuota.sisa === 0);

  useEffect(() => {
    if (mintaMasuk) kotakMasuk.current?.focus();
  }, [mintaMasuk]);

  async function pilih(id: string) {
    setMemuatId(id);
    setPesan(null);
    const r = await alur.mulai(id);
    if (r.aksi === "buka") return router.push(`/latihan/${r.sesiId}`);
    if (r.aksi === "paket") return router.push("/latihan/paket");
    if (r.aksi === "masuk") setMintaMasuk(true);
    else setPesan(r.teks);
    setMemuatId(null);
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="w-fit rounded-full bg-primary-soft px-4 py-2 text-sm font-semibold text-primary" aria-live="polite">
        Sisa {kuota.sisa} dari {kuota.batas} latihan
      </p>

      <div ref={kotakMasuk} tabIndex={-1} className="outline-none empty:hidden">
        {tampilMasuk ? <KartuMasuk /> : null}
      </div>

      {siswa && kuota.sisa === 0 ? (
        <p className="rounded-[16px] border border-primary-line bg-primary-soft p-4 text-sm text-black">
          Jatah latihan gratismu sudah habis. Latihan yang belum selesai masih bisa dilanjutkan.{" "}
          <Link href="/latihan/paket" className="font-semibold text-primary underline">
            Lihat pilihan lanjut belajar
          </Link>
        </p>
      ) : null}

      <p role="alert" className="rounded-[12px] border border-danger-line bg-danger-soft p-3 text-sm text-danger empty:hidden">
        {pesan}
      </p>

      <ul className="grid gap-3 sm:grid-cols-2">
        {subtes.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              onClick={() => pilih(s.id)}
              disabled={memuatId !== null}
              aria-busy={memuatId === s.id}
              className="flex min-h-20 w-full items-center justify-between gap-3 rounded-[16px] border border-line bg-white px-4 py-4 text-left transition-colors enabled:hover:border-primary disabled:opacity-60"
            >
              <span className="text-base font-semibold text-black">{s.nama}</span>
              <span className="shrink-0 text-sm font-medium text-primary">{memuatId === s.id ? "Menyiapkan…" : "Mulai →"}</span>
            </button>
          </li>
        ))}
      </ul>
      {subtes.length === 0 ? <p className="text-sm text-muted">Belum ada subtes yang bisa dipilih.</p> : null}
    </div>
  );
}
