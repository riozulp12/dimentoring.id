"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import Button from "@/components/ui/Button";
import SearchableSelect from "@/components/ui/SearchableSelect";
import { penandaPortofolio, validasiKomposisi } from "@/lib/assessment/snbt/aturan";
import { bannerKebijakan, DISCLAIMER_SNBT, type KonfigurasiForm } from "@/lib/assessment/snbt/konfigurasi";
import type { PtnJurusanOption } from "./AssessmentSNBPForm";

const LABEL_JADWAL: Record<string, string> = {
  pendaftaran_utbk_buka: "Pendaftaran UTBK dibuka",
  pendaftaran_utbk_tutup: "Pendaftaran UTBK ditutup",
  utbk_mulai: "UTBK mulai",
  utbk_selesai: "UTBK selesai",
  pengumuman: "Pengumuman",
};

interface Slot {
  universitas: string;
  ptnJurusanId: string;
}
const KOSONG: Slot = { universitas: "", ptnJurusanId: "" };

function Kartu({ judul, children }: { judul: string; children: ReactNode }) {
  return (
    <section className="flex w-full flex-col gap-4 rounded-[32px] border-[0.6px] border-[#E3E3E3] bg-white px-5 py-6 shadow-[1px_2px_4px_rgba(0,0,0,0.1)] sm:px-10 sm:py-8">
      <h3 className="text-lg font-semibold text-[#081EEA] sm:text-xl">{judul}</h3>
      {children}
    </section>
  );
}

const kotakPeringatan = "rounded-[16px] border border-[#FDD803] bg-[#FFF5BA] px-4 py-3 text-base text-[#6B5800]";

export default function FormSnbt({ konfigurasi: cfg, options }: { konfigurasi: KonfigurasiForm; options: PtnJurusanOption[] }) {
  const router = useRouter();
  const [slot, setSlot] = useState<Slot[]>([KOSONG]);
  const [dicoba, setDicoba] = useState(false);
  const [galatKirim, setGalatKirim] = useState<string | null>(null);
  const [mengirim, setMengirim] = useState(false);

  const universitas = useMemo(
    () => Array.from(new Set(options.map((o) => o.universitas))).sort((a, b) => a.localeCompare(b)).map((u) => ({ label: u, value: u })),
    [options],
  );
  const perId = useMemo(() => new Map(options.map((o) => [o.id, o])), [options]);

  const terisi = slot.flatMap((s) => perId.get(s.ptnJurusanId) ?? []);
  const komposisi =
    terisi.length === slot.length
      ? validasiKomposisi(
          terisi.map((o) => ({ id: o.id, jenjang: o.jenjang })),
          cfg,
        )
      : null;

  const lengkap = komposisi !== null && komposisi.galat.length === 0;

  const ubahSlot = (i: number, baru: Slot) => setSlot((lama) => lama.map((s, j) => (j === i ? baru : s)));

  async function kirim() {
    setDicoba(true);
    setGalatKirim(null);
    if (!lengkap) return;
    setMengirim(true);
    try {
      const res = await fetch("/api/assessment/snbt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pilihan: slot.map((s) => ({ ptnJurusanId: s.ptnJurusanId })) }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setGalatKirim(json.error ?? "Gagal menyimpan Assessment. Coba lagi nanti.");
        setMengirim(false);
        return;
      }
      router.push(json.redirectTo);
    } catch {
      setGalatKirim("Gagal terhubung ke server. Periksa koneksi internet kamu.");
      setMengirim(false);
    }
  }

  const banner = bannerKebijakan(cfg);
  const jadwal = Object.entries(cfg.jadwal).filter(([, v]) => v);

  return (
    <section className="flex flex-col gap-6 sm:gap-8">
      <div className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-[#081EEA] sm:text-xl">Perkiraan tingkat persaingan SNBT {cfg.tahunSeleksi}</h2>
        <p className="text-base text-[#7E7C7C]">Susun portofolio 1 sampai {cfg.maksPilihan} pilihan (ambisius, realistis, aman) sebelum mendaftar.</p>
        <p className="text-base text-black">{cfg.aturan.info_pendaftaran}</p>
        {banner ? (
          <p className="rounded-[16px] border border-[#081EEA] bg-[#EEF0FF] px-4 py-3 text-base font-medium text-[#081EEA]">{banner}</p>
        ) : null}
        <p className={kotakPeringatan}>
          <span className="font-semibold">Disclaimer: </span>
          {DISCLAIMER_SNBT} Data: peminat {cfg.snapshotData.tahun_peminat}, daya tampung {cfg.snapshotData.tahun_daya_tampung}.
        </p>
        <p className="text-sm text-[#7E7C7C]">
          {jadwal.length > 0
            ? jadwal.map(([k, v]) => `${LABEL_JADWAL[k] ?? k}: ${v}`).join(" · ")
            : `Jadwal SNBT ${cfg.tahunSeleksi} belum tersedia.`}
        </p>
      </div>

      <Kartu judul="Pilihan program studi (urutan = prioritas)">
        {slot.map((s, i) => {
          const dipilih = perId.get(s.ptnJurusanId);
          const portofolio = dipilih ? penandaPortofolio(dipilih.jurusan, cfg) : null;
          return (
            <div key={i} className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-base font-medium text-black">Pilihan {i + 1}</span>
                {slot.length > 1 ? (
                  <button type="button" className="text-sm text-[#E70A0A]" onClick={() => setSlot(slot.filter((_, j) => j !== i))}>
                    Hapus
                  </button>
                ) : null}
              </div>
              <SearchableSelect
                id={`snbt-universitas-${i}`}
                size="md"
                placeholder="Pilih universitas"
                searchPlaceholder="Cari universitas..."
                options={universitas}
                value={s.universitas}
                onChange={(e) => ubahSlot(i, { universitas: e.target.value, ptnJurusanId: "" })}
                status={dicoba && !s.universitas ? "error" : "default"}
              />
              <SearchableSelect
                id={`snbt-jurusan-${i}`}
                size="md"
                placeholder="Pilih program studi"
                searchPlaceholder="Cari program studi..."
                options={options.filter((o) => o.universitas === s.universitas).map((o) => ({ label: `${o.jenjang} ${o.jurusan}`, value: o.id }))}
                value={s.ptnJurusanId}
                onChange={(e) => ubahSlot(i, { ...s, ptnJurusanId: e.target.value })}
                disabled={!s.universitas}
                status={dicoba && !s.ptnJurusanId ? "error" : "default"}
              />
              {dipilih ? (
                <p className="text-sm text-[#555]">
                  Jenjang {dipilih.jenjang}
                  {portofolio ? ` · kemungkinan perlu portofolio ${portofolio}` : ""}
                </p>
              ) : null}
            </div>
          );
        })}
        {slot.length < cfg.maksPilihan ? (
          <button type="button" className="w-fit text-base font-medium text-[#081EEA]" onClick={() => setSlot([...slot, KOSONG])}>
            + Tambah pilihan
          </button>
        ) : null}
        {komposisi?.galat.map((g) => (
          <p key={g} className="text-base text-[#E70A0A]">{g}</p>
        ))}
        {komposisi?.peringatan.map((p) => (
          <p key={p} className={kotakPeringatan}>{p}</p>
        ))}
        {dicoba && !komposisi ? <p className="text-base text-[#E70A0A]">Lengkapi semua slot pilihan, atau hapus yang kosong.</p> : null}
      </Kartu>

      {galatKirim ? <p className="text-base text-[#E70A0A]">{galatKirim}</p> : null}
      <Button size="lg" onClick={kirim} disabled={mengirim}>
        {mengirim ? "Memproses..." : "Lihat Perkiraan Persaingan"}
      </Button>
    </section>
  );
}
