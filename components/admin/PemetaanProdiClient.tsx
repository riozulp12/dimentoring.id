"use client";

import { useState } from "react";
import Button from "@/components/ui/Button";
import type { BarisPemetaan, StatusPemetaan } from "@/lib/admin/kelompokProdi";

const PER_HALAMAN = 50;
export const ISIAN =
  "h-9 w-full rounded-md border border-[#AFAFAF] bg-white px-3 text-sm text-black outline-none transition-colors hover:border-[#081EEA] focus:border-black";
const BUNGKUS = "rounded-[20px] border-[0.8px] border-[#E3E3E3] bg-white";
const LABEL: Record<StatusPemetaan, string> = {
  belum: "Belum dipetakan",
  tinjau: "Perlu ditinjau",
  otomatis: "Otomatis",
  manual: "Manual",
  tanpa_kelompok: "Tanpa kelompok",
};
const perluKerja = (s: StatusPemetaan) => (s === "belum" || s === "tinjau" ? 0 : 1);
const persen = (bagian: number, total: number) => (total ? `${((bagian / total) * 100).toFixed(1)}%` : "-");

/** Nilai dropdown: "" = belum dipilih, "0" = tanpa kelompok, "1".."59". */
const nilaiAwal = (b: BarisPemetaan) => (b.status === "tanpa_kelompok" ? "0" : String(b.kelompokId ?? ""));

async function kirim(isi: Record<string, unknown>) {
  try {
    const res = await fetch("/api/admin/pemetaan-prodi", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(isi),
    });
    const json = (await res.json().catch(() => null)) as
      | { success?: boolean; error?: string; status?: StatusPemetaan; disetujui?: string[] }
      | null;
    if (res.ok && json?.success) return { ok: true as const, ...json };
    return { ok: false as const, error: json?.error ?? "Gagal menyimpan. Coba lagi nanti." };
  } catch {
    return { ok: false as const, error: "Gagal menyimpan. Coba lagi nanti." };
  }
}

export default function PemetaanProdiClient({
  baris,
  kelompok,
}: {
  baris: BarisPemetaan[];
  kelompok: { id: number; nama: string }[];
}) {
  // Urutan ditetapkan sekali, supaya baris tidak melompat sesudah disimpan.
  const [daftar, setDaftar] = useState(() =>
    [...baris].sort(
      (a, b) =>
        perluKerja(a.status) - perluKerja(b.status) ||
        b.jumlahDipilih - a.jumlahDipilih ||
        b.jumlahBaris - a.jumlahBaris ||
        a.namaNormal.localeCompare(b.namaNormal),
    ),
  );
  const [pilih, setPilih] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState<StatusPemetaan | "">("");
  const [cari, setCari] = useState("");
  const [halaman, setHalaman] = useState(0);
  const [sibuk, setSibuk] = useState(false);
  const [pesan, setPesan] = useState<{ teks: string; gagal: boolean } | null>(null);

  const namaKelompok = new Map(kelompok.map((k) => [k.id, `${k.id}. ${k.nama}`]));
  const kata = cari.trim().toLowerCase();
  const tersaring = daftar.filter(
    (b) => (!filter || b.status === filter) && (!kata || b.namaNormal.includes(kata) || b.contoh.toLowerCase().includes(kata)),
  );
  const jumlahHalaman = Math.max(1, Math.ceil(tersaring.length / PER_HALAMAN));
  const kini = Math.min(halaman, jumlahHalaman - 1);
  const tampil = tersaring.slice(kini * PER_HALAMAN, (kini + 1) * PER_HALAMAN);
  const otomatisTampil = tampil.filter((b) => b.status === "otomatis").map((b) => b.namaNormal);

  const jumlah = (f: (b: BarisPemetaan) => number, saring: (b: BarisPemetaan) => boolean = () => true) =>
    daftar.reduce((n, b) => (saring(b) ? n + f(b) : n), 0);
  const terpetakan = (b: BarisPemetaan) => b.kelompokId !== null;

  async function simpan(b: BarisPemetaan) {
    const v = pilih[b.namaNormal] ?? nilaiAwal(b);
    if (v === "") return;
    const kelompokId = v === "0" ? null : Number(v);
    setSibuk(true);
    const hasil = await kirim({ aksi: "simpan", namaNormal: b.namaNormal, kelompokId });
    setSibuk(false);
    if (!hasil.ok) return setPesan({ teks: hasil.error, gagal: true });
    setDaftar((d) => d.map((x) => (x.namaNormal === b.namaNormal ? { ...x, kelompokId, status: hasil.status! } : x)));
    setPesan({ teks: `Tersimpan: ${b.contoh}`, gagal: false });
  }

  async function setujui() {
    setSibuk(true);
    const hasil = await kirim({ aksi: "setujui", namaNormal: otomatisTampil });
    setSibuk(false);
    if (!hasil.ok) return setPesan({ teks: hasil.error, gagal: true });
    const ok = new Set(hasil.disetujui);
    setDaftar((d) => d.map((x) => (ok.has(x.namaNormal) ? { ...x, status: "manual" } : x)));
    setPesan({ teks: `${ok.size} pemetaan disetujui.`, gagal: false });
  }

  return (
    <>
      <section className={`${BUNGKUS} flex flex-col gap-1 p-4 text-sm text-black`}>
        <p>
          Baris SNBP terpetakan: <strong>{persen(jumlah((b) => b.jumlahBaris, terpetakan), jumlah((b) => b.jumlahBaris))}</strong>
        </p>
        <p>
          Pilihan siswa terpetakan:{" "}
          <strong>{persen(jumlah((b) => b.jumlahDipilih, terpetakan), jumlah((b) => b.jumlahDipilih))}</strong>
        </p>
        <p className="text-muted">{`${daftar.length} nama prodi. "Tanpa kelompok" tidak dihitung terpetakan.`}</p>
      </section>

      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          value={cari}
          onChange={(e) => { setCari(e.target.value); setHalaman(0); }}
          placeholder="Cari nama prodi"
          aria-label="Cari nama prodi"
          className={ISIAN}
        />
        <select
          value={filter}
          onChange={(e) => { setFilter(e.target.value as StatusPemetaan | ""); setHalaman(0); }}
          aria-label="Filter status"
          className={ISIAN}
        >
          <option value="">Semua status</option>
          {Object.entries(LABEL).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        <Button size="sm" variant="secondary" disabled={sibuk || otomatisTampil.length === 0} onClick={setujui} className="shrink-0">
          {`Setujui semua otomatis di halaman ini (${otomatisTampil.length})`}
        </Button>
      </div>

      <p role="status" className={`text-sm empty:hidden ${pesan?.gagal ? "text-danger" : "text-success"}`}>{pesan?.teks}</p>

      <div className={`${BUNGKUS} overflow-x-auto`}>
        <table className="w-full min-w-[760px] text-left text-sm text-black">
          <thead className="text-xs text-muted">
            <tr>
              {["Nama normal", "Contoh nama asli", "Baris SNBP", "Dipilih siswa", "Status", "Kelompok", ""].map((h) => (
                <th key={h} className="px-3 py-2 font-medium">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {tampil.map((b) => (
              <tr key={b.namaNormal} className="border-t border-line align-top">
                <td className="px-3 py-2">{b.namaNormal}</td>
                <td className="px-3 py-2 text-muted">{b.contoh}</td>
                <td className="px-3 py-2">{b.jumlahBaris}</td>
                <td className="px-3 py-2">{b.jumlahDipilih}</td>
                <td className="px-3 py-2">{LABEL[b.status]}</td>
                <td className="px-3 py-2">
                  <select
                    value={pilih[b.namaNormal] ?? nilaiAwal(b)}
                    onChange={(e) => setPilih((p) => ({ ...p, [b.namaNormal]: e.target.value }))}
                    aria-label={`Kelompok untuk ${b.namaNormal}`}
                    className={`${ISIAN} max-w-[240px]`}
                  >
                    <option value="">Pilih kelompok</option>
                    <option value="0">Tanpa kelompok</option>
                    {kelompok.map((k) => (
                      <option key={k.id} value={k.id}>{namaKelompok.get(k.id)}</option>
                    ))}
                  </select>
                  {b.kelompokId === null && b.saran.length ? (
                    <span className="mt-1 block max-w-[240px] text-xs text-muted">
                      {`Saran: ${b.saran.map((id) => namaKelompok.get(id) ?? id).join("; ")}`}
                    </span>
                  ) : null}
                </td>
                <td className="px-3 py-2">
                  <Button size="sm" disabled={sibuk || (pilih[b.namaNormal] ?? nilaiAwal(b)) === ""} onClick={() => simpan(b)}>
                    Simpan
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {tampil.length === 0 ? <p className="p-4 text-center text-sm text-muted">Tidak ada prodi yang cocok.</p> : null}
      </div>

      <div className="flex items-center justify-between gap-2 text-sm text-muted">
        <Button size="sm" variant="secondary" disabled={kini === 0} onClick={() => setHalaman(kini - 1)}>Sebelumnya</Button>
        <span>{`Halaman ${kini + 1} dari ${jumlahHalaman} (${tersaring.length} nama)`}</span>
        <Button size="sm" variant="secondary" disabled={kini >= jumlahHalaman - 1} onClick={() => setHalaman(kini + 1)}>Berikutnya</Button>
      </div>
    </>
  );
}
