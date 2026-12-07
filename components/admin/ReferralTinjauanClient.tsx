"use client";

import { useState } from "react";
import Button from "@/components/ui/Button";
import type { PoinDitarikItem, ReferralTinjauanItem } from "@/lib/admin/getReferralTinjauan";

const KARTU = "rounded-[20px] border-[0.8px] border-[#E3E3E3] bg-white px-5 py-4 sm:px-6";
const GAGAL_MUAT = "Gagal memuat data. Muat ulang halaman ini.";

const formatTanggal = (iso: string) =>
  new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jakarta" });

function Kosong({ teks }: { teks: string }) {
  return <p className={`${KARTU} text-center text-base text-[#7E7C7C]`}>{teks}</p>;
}

function Isian({ label, nilai }: { label: string; nilai: string | number }) {
  return (
    <div>
      <p className="text-[#7E7C7C]">{label}</p>
      <p className="text-black">{nilai}</p>
    </div>
  );
}

export default function ReferralTinjauanClient({
  initialItems,
  ditarik,
}: {
  initialItems: ReferralTinjauanItem[] | null;
  ditarik: PoinDitarikItem[] | null;
}) {
  const [items, setItems] = useState(initialItems ?? []);
  const [sibuk, setSibuk] = useState<string | null>(null);
  const [galat, setGalat] = useState<{ id: string; pesan: string } | null>(null);

  async function putuskan(referralId: string, keputusan: "setujui" | "tolak") {
    setSibuk(referralId);
    setGalat(null);
    try {
      const response = await fetch("/api/admin/referral-tinjauan", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ referralId, keputusan }),
      });
      const json = await response.json();
      if (!response.ok || !json.success) {
        setGalat({ id: referralId, pesan: json.error ?? "Gagal menyimpan keputusan." });
        return;
      }
      setItems((lama) => lama.filter((i) => i.id !== referralId));
    } catch {
      setGalat({ id: referralId, pesan: "Gagal terhubung ke server." });
    } finally {
      setSibuk(null);
    }
  }

  return (
    <>
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-black">Menunggu keputusan</h2>
        {initialItems === null ? <Kosong teks={GAGAL_MUAT} /> : null}
        {initialItems !== null && items.length === 0 ? <Kosong teks="Tidak ada referral yang perlu ditinjau." /> : null}
        {items.map((item) => (
          <div key={item.id} className={`${KARTU} flex flex-col gap-3`}>
            <div className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2 sm:text-base">
              <Isian label="Pengajak" nilai={item.pengajak} />
              <Isian label="Yang diajak" nilai={item.diajak} />
              <Isian label="Alasan" nilai={item.alasan} />
              <Isian label="Tanggal daftar" nilai={formatTanggal(item.tanggalDaftar)} />
            </div>
            {galat?.id === item.id ? <p className="text-sm text-[#E70A0A]">{galat.pesan}</p> : null}
            <div className="flex gap-3">
              <Button type="button" variant="secondary" size="sm" disabled={sibuk !== null} onClick={() => putuskan(item.id, "tolak")}>
                Tolak
              </Button>
              <Button type="button" variant="primary" size="sm" disabled={sibuk !== null} onClick={() => putuskan(item.id, "setujui")}>
                Setujui
              </Button>
            </div>
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-black">Poin yang ditarik</h2>
        {ditarik === null ? <Kosong teks={GAGAL_MUAT} /> : null}
        {ditarik?.length === 0 ? <Kosong teks="Belum ada poin yang ditarik." /> : null}
        {ditarik?.map((item) => (
          <div key={item.id} className={`${KARTU} grid grid-cols-1 gap-2 text-sm sm:grid-cols-2 sm:text-base`}>
            <Isian label="Pengajak" nilai={item.pengajak} />
            <Isian label="Yang diajak" nilai={item.diajak} />
            <Isian label={item.penerima === "referrer" ? "Poin pengajak" : "Poin yang diajak"} nilai={item.poin} />
            <Isian label="Poin tak tertarik" nilai={item.poinTakTertarik} />
          </div>
        ))}
      </section>
    </>
  );
}
