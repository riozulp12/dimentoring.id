"use client";

import { Fragment, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import { LABEL_STATUS_POIN } from "@/lib/shared/referral";
import { PER_HALAMAN_REKAP, type DiajakItem, type HasilRekap } from "@/lib/shared/rekapAmbassador";

/** "Rekap Ambassador" (Admin), baca-saja. Filter, urutan, dan halaman diproses server. */

const KARTU = "rounded-[20px] border-[0.8px] border-[#E3E3E3] bg-white px-5 py-4 sm:px-6";
const ISIAN = "rounded-[12px] border-[0.8px] border-[#E3E3E3] bg-white px-3 py-2 text-sm text-black";
const GAGAL_MUAT = "Gagal memuat data. Coba lagi.";
const STATUS_AJAKAN: Record<string, string> = {
  terdaftar: "Terdaftar",
  dalam_proses: "Dalam proses",
  terkonversi: "Sudah jadi pembeli",
  tidak_valid: "Tidak dihitung",
};
const KOLOM = [
  "Nama", "Kode referral", "Klik (total)", "Pendaftar", "Sudah Cek Peluang", "Pembeli kelas",
  "Poin pending", "Poin aktif", "Poin dicairkan", "Dalam tinjauan", "Ajakan terakhir",
];

const formatTanggal = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" }) : "-";
const angka = (n: number) => n.toLocaleString("id-ID");
const yaTidak = (b: boolean) => (b ? "Ya" : "Tidak");

async function ambil<T>(query: URLSearchParams): Promise<T | null> {
  try {
    const response = await fetch(`/api/admin/rekap-ambassador?${query}`);
    const json = await response.json();
    return response.ok && json.success ? (json as T) : null;
  } catch {
    return null;
  }
}

export default function RekapAmbassadorClient({ awal }: { awal: HasilRekap | null }) {
  const [data, setData] = useState(awal);
  const [isian, setIsian] = useState({ dari: "", sampai: "", cari: "" });
  /** Filter yang sedang tampil (bukan yang sedang diketik). */
  const [dipakai, setDipakai] = useState({ dari: "", sampai: "", cari: "" });
  const [halaman, setHalaman] = useState(1);
  const [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState(awal === null ? GAGAL_MUAT : "");
  const [terbuka, setTerbuka] = useState<string | null>(null);
  const [diajak, setDiajak] = useState<Record<string, DiajakItem[] | "gagal">>({});
  /** Jawaban untuk filter lama diabaikan. */
  const putaran = useRef(0);

  async function muat(filter: typeof dipakai, hal: number) {
    const nomor = ++putaran.current;
    setSibuk(true);
    setGalat("");
    const hasil = await ambil<HasilRekap>(new URLSearchParams({ ...filter, halaman: String(hal) }));
    if (nomor !== putaran.current) return;
    setSibuk(false);
    if (!hasil) return setGalat(GAGAL_MUAT);
    setData(hasil);
    setDipakai(filter);
    setHalaman(hal);
    setTerbuka(null);
    setDiajak({});
  }

  async function bukaTutup(id: string) {
    if (terbuka === id) return setTerbuka(null);
    setTerbuka(id);
    if (diajak[id] && diajak[id] !== "gagal") return;
    const nomor = putaran.current;
    const hasil = await ambil<{ diajak: DiajakItem[] }>(new URLSearchParams({ ...dipakai, pengajak: id }));
    if (nomor !== putaran.current) return;
    setDiajak((lama) => ({ ...lama, [id]: hasil ? hasil.diajak : "gagal" }));
  }

  const r = data?.ringkasan;
  const jumlahHalaman = Math.max(1, Math.ceil((data?.total ?? 0) / PER_HALAMAN_REKAP));
  const kartu: [string, number | undefined][] = [
    ["Pengajak aktif", r?.pengajak], ["Pendaftar", r?.pendaftar], ["Pembeli", r?.pembeli],
    ["Poin pending", r?.poinPending], ["Poin aktif", r?.poinAktif], ["Poin dicairkan", r?.poinDicairkan],
  ];

  return (
    <>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          muat(isian, 1);
        }}
      >
        {(["dari", "sampai"] as const).map((k) => (
          <label key={k} className="flex flex-col gap-1 text-sm text-[#7E7C7C]">
            {k === "dari" ? "Diajak dari tanggal" : "Sampai tanggal"}
            <input type="date" className={ISIAN} value={isian[k]} onChange={(e) => setIsian({ ...isian, [k]: e.target.value })} />
          </label>
        ))}
        <label className="flex flex-col gap-1 text-sm text-[#7E7C7C]">
          Cari nama atau kode
          <input type="search" maxLength={100} className={ISIAN} value={isian.cari} onChange={(e) => setIsian({ ...isian, cari: e.target.value })} />
        </label>
        <Button type="submit" variant="primary" size="sm" disabled={sibuk}>
          Terapkan
        </Button>
      </form>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {kartu.map(([label, nilai]) => (
          <div key={label} className={KARTU}>
            <p className="text-sm text-[#7E7C7C]">{label}</p>
            <p className="text-xl font-semibold text-black">{nilai === undefined ? "-" : angka(nilai)}</p>
          </div>
        ))}
      </div>

      <p className="text-sm text-[#7E7C7C]">
        Klik dihitung sejak awal, tidak ikut filter tanggal. Bila tanggal diisi, hanya pengajak yang punya ajakan pada periode itu
        yang tampil. Ajakan &quot;Tidak dihitung&quot; tidak masuk hitungan pendaftar dan pembeli.
      </p>
      {galat ? <p className="text-sm text-[#E70A0A]">{galat}</p> : null}

      {data && data.baris.length === 0 ? <p className={`${KARTU} text-center text-base text-[#7E7C7C]`}>Tidak ada pengajak yang cocok.</p> : null}
      {data && data.baris.length > 0 ? (
        <div className={`${KARTU} overflow-x-auto !px-0`}>
          <table className="w-full min-w-[1200px] text-left text-sm text-black">
            <thead>
              <tr className="text-[#7E7C7C]">
                {KOLOM.map((k) => (
                  <th key={k} className="px-4 py-3 font-medium">{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.baris.map((b) => {
                const daftar = diajak[b.id];
                return (
                  <Fragment key={b.id}>
                    <tr className="border-t border-[#E3E3E3]">
                      <td className="px-4 py-3">
                        <button type="button" aria-expanded={terbuka === b.id} className="text-left font-medium text-[#081EEA]" onClick={() => bukaTutup(b.id)}>
                          {terbuka === b.id ? "▾" : "▸"} {b.nama}
                        </button>
                      </td>
                      <td className="px-4 py-3">{b.kode}</td>
                      {[b.klik, b.pendaftar, b.cekPeluang, b.pembeli, b.poinPending, b.poinAktif, b.poinDicairkan, b.tinjauan].map((n, i) => (
                        <td key={i} className="px-4 py-3">{angka(n)}</td>
                      ))}
                      <td className="px-4 py-3">{formatTanggal(b.terakhir)}</td>
                    </tr>
                    {terbuka === b.id ? (
                      <tr className="bg-gray-50">
                        <td colSpan={KOLOM.length} className="px-4 py-3">
                          {daftar === undefined ? "Memuat..." : null}
                          {daftar === "gagal" ? <span className="text-[#E70A0A]">{GAGAL_MUAT}</span> : null}
                          {Array.isArray(daftar) && daftar.length === 0 ? "Belum ada yang diajak pada periode ini." : null}
                          {Array.isArray(daftar) && daftar.length > 0 ? (
                            <table className="w-full text-left">
                              <thead>
                                <tr className="text-[#7E7C7C]">
                                  {["Nama", "Status", "Tanggal", "Sudah Cek Peluang", "Sudah beli", "Poin pengajak"].map((k) => (
                                    <th key={k} className="py-1 pr-4 font-medium">{k}</th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {daftar.map((d) => (
                                  <tr key={d.id}>
                                    <td className="py-1 pr-4">{d.nama}</td>
                                    <td className="py-1 pr-4">{STATUS_AJAKAN[d.status] ?? d.status}</td>
                                    <td className="py-1 pr-4">{formatTanggal(d.tanggal)}</td>
                                    <td className="py-1 pr-4">{yaTidak(d.cekPeluang)}</td>
                                    <td className="py-1 pr-4">{yaTidak(d.beli)}</td>
                                    <td className="py-1 pr-4">
                                      {d.poin === null
                                        ? "-"
                                        : `${angka(d.poin)} (${LABEL_STATUS_POIN[d.statusPoin as keyof typeof LABEL_STATUS_POIN] ?? d.statusPoin})`}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          ) : null}
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      <div className="flex items-center justify-between gap-3 text-sm text-[#7E7C7C]">
        <Button type="button" variant="secondary" size="sm" disabled={sibuk || halaman <= 1} onClick={() => muat(dipakai, halaman - 1)}>
          Sebelumnya
        </Button>
        <span>
          Halaman {halaman} dari {jumlahHalaman} ({PER_HALAMAN_REKAP} per halaman)
        </span>
        <Button type="button" variant="secondary" size="sm" disabled={sibuk || halaman >= jumlahHalaman} onClick={() => muat(dipakai, halaman + 1)}>
          Berikutnya
        </Button>
      </div>
    </>
  );
}
