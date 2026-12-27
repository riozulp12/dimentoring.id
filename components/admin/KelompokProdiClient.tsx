"use client";

import { useState } from "react";
import type { KelompokProdi } from "@/lib/admin/kelompokProdi";

export default function KelompokProdiClient({ kelompok }: { kelompok: KelompokProdi[] }) {
  const [daftar, setDaftar] = useState(kelompok);
  const [sibuk, setSibuk] = useState<number | null>(null);
  const [galat, setGalat] = useState<string | null>(null);

  async function ubah(id: number, diverifikasi: boolean) {
    setSibuk(id);
    setGalat(null);
    try {
      const res = await fetch("/api/admin/kelompok-prodi", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, diverifikasi }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setDaftar((d) => d.map((k) => (k.id === id ? { ...k, diverifikasi_manusia: diverifikasi } : k)));
    } catch {
      setGalat("Gagal menyimpan. Coba lagi nanti.");
    } finally {
      setSibuk(null);
    }
  }

  return (
    <>
      <p className="text-sm text-muted">
        {`Kepmendikdasmen 102/M/2025. Sudah diverifikasi ${daftar.filter((k) => k.diverifikasi_manusia).length} dari ${daftar.length}. Cocokkan teks dengan lampiran PDF sebelum mencentang.`}
      </p>
      <p role="status" className="text-sm text-danger empty:hidden">{galat}</p>
      <ul className="flex flex-col gap-2">
        {daftar.map((k) => (
          <li key={k.id} className="flex flex-col gap-2 rounded-[20px] border-[0.8px] border-[#E3E3E3] bg-white p-4 text-sm text-black">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-semibold">{`${k.id}. ${k.nama}`}</h2>
              <span className="text-xs text-muted">{k.rumpun}</span>
              {k.perlu_tinjau ? (
                <span className="rounded-full bg-surface-muted px-2 py-0.5 text-xs font-medium text-danger">Perlu ditinjau</span>
              ) : null}
              <label className="ml-auto flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={k.diverifikasi_manusia}
                  disabled={sibuk === k.id}
                  onChange={(e) => ubah(k.id, e.target.checked)}
                />
                Diverifikasi manusia
              </label>
            </div>
            <dl className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-[140px_1fr]">
              {(
                [
                  ["Merdeka", k.mapel_merdeka_teks],
                  ["K13 IPA", k.mapel_k13_ipa_teks],
                  ["K13 IPS", k.mapel_k13_ips_teks],
                  ["K13 Bahasa", k.mapel_k13_bahasa_teks],
                ] as const
              ).map(([judul, teks]) => (
                <div key={judul} className="contents">
                  <dt className="text-muted">{judul}</dt>
                  <dd>{teks}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}
