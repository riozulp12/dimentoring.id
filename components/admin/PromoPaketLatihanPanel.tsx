"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@/components/ui/Button";
import type { ProdukPaketOption, PromoPaketScope } from "@/lib/admin/getKodePromoData";

/**
 * Cakupan satu kode promo untuk Paket Latihan: berlaku atau tidak, dan (bila berlaku) semua paket atau hanya paket terpilih.
 * Validasi sebenarnya ada di server dan SQL; di sini hanya mengirim pilihan.
 */
export default function PromoPaketLatihanPanel({
  kodePromoId,
  kode,
  awal,
  produk,
  berlakuSemuaKelas,
  onTutup,
}: {
  kodePromoId: string;
  kode: string;
  awal: PromoPaketScope;
  produk: ProdukPaketOption[];
  /** Kode ini berlaku untuk SEMUA kelas di checkout kelas (kode_promo.berlaku_semua_kelas). */
  berlakuSemuaKelas: boolean;
  onTutup: () => void;
}) {
  const router = useRouter();
  const [berlaku, setBerlaku] = useState(awal.berlaku);
  const [semuaPaket, setSemuaPaket] = useState(awal.produkIds.length === 0);
  const [dipilih, setDipilih] = useState<string[]>(awal.produkIds);
  const [sibuk, setSibuk] = useState(false);
  const [pesan, setPesan] = useState<string | null>(null);

  async function simpan() {
    if (berlaku && !semuaPaket && dipilih.length === 0) {
      setPesan("Pilih minimal satu paket, atau pilih Semua paket.");
      return;
    }
    setSibuk(true);
    setPesan(null);
    try {
      const respons = await fetch("/api/admin/promo-paket", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kodePromoId, berlaku, produkIds: berlaku && !semuaPaket ? dipilih : [] }),
      });
      const json = (await respons.json().catch(() => null)) as { success?: boolean; error?: string } | null;
      if (!respons.ok || !json?.success) {
        setPesan(json?.error ?? "Gagal menyimpan. Coba lagi nanti.");
        setSibuk(false);
        return;
      }
      router.refresh();
      onTutup();
    } catch {
      setPesan("Gagal terhubung. Coba lagi.");
      setSibuk(false);
    }
  }

  return (
    <div className="flex w-[min(92vw,460px)] flex-col gap-4">
      <p className="text-lg font-semibold text-black">Paket Latihan: kode &quot;{kode}&quot;</p>
      <label className="flex items-center gap-2 text-sm text-black">
        <input type="checkbox" checked={berlaku} onChange={(e) => setBerlaku(e.target.checked)} />
        Berlaku untuk Paket Latihan
      </label>
      {berlaku && berlakuSemuaKelas ? (
        <p role="note" className="rounded-[12px] bg-[#FFF7E0] px-3 py-2 text-xs text-[#7A5A00]">
          Peringatan: kode ini juga akan berlaku di checkout kelas, karena &quot;Berlaku untuk&quot; kelasnya masih Semua Kelas. Kalau kode ini
          khusus Paket Latihan, edit kodenya (klik barisnya) dan batasi ke kelas tertentu sebelum dipakai.
        </p>
      ) : null}
      {berlaku ? (
        <div className="flex flex-col gap-2 text-sm text-black">
          <label className="flex items-center gap-2">
            <input type="radio" checked={semuaPaket} onChange={() => setSemuaPaket(true)} />
            Semua paket
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" checked={!semuaPaket} onChange={() => setSemuaPaket(false)} />
            Hanya paket tertentu
          </label>
          {!semuaPaket ? (
            <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto rounded-[12px] border border-[#E3E3E3] p-2">
              {produk.length === 0 ? <li className="text-[#7E7C7C]">Belum ada paket.</li> : null}
              {produk.map((p) => (
                <li key={p.id}>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={dipilih.includes(p.id)}
                      onChange={(e) => setDipilih((l) => (e.target.checked ? [...l, p.id] : l.filter((x) => x !== p.id)))}
                    />
                    {p.nama} <span className="text-[#7E7C7C]">({p.tingkat})</span>
                  </label>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : (
        <p className="text-xs text-[#7E7C7C]">Kode ini tidak bisa dipakai untuk Paket Latihan (kelas tidak terpengaruh).</p>
      )}
      {pesan ? <p role="alert" className="text-sm text-[#E70A0A]">{pesan}</p> : null}
      <div className="flex gap-3">
        <Button type="button" variant="secondary" size="md" className="flex-1" onClick={onTutup} disabled={sibuk}>
          Batal
        </Button>
        <Button type="button" size="md" className="flex-1" onClick={simpan} disabled={sibuk}>
          {sibuk ? "Menyimpan..." : "Simpan"}
        </Button>
      </div>
    </div>
  );
}
