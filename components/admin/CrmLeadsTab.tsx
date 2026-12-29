"use client";

import { useCallback, useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import Modal from "@/components/ui/Modal";
import AturTemplatWa from "@/components/admin/AturTemplatWa";
import { ISIAN } from "@/components/admin/PemetaanProdiClient";
import {
  CATATAN_KONTAK_MAX,
  SEGMEN,
  SEGMEN_LABEL,
  STATUS_KONTAK,
  STATUS_KONTAK_LABEL,
  alasanTakBisaHubungi,
  templatAktif,
  type BarisCrm,
  type Segmen,
  type StatusKontak,
  type TemplatWa,
} from "@/lib/shared/crmLead";

/** Tab "Leads" di Analytics (PRD 7.4.6): hubungi satu per satu lewat wa.me. Tanpa kirim otomatis, tanpa ekspor. */

const OPSI_STATUS = STATUS_KONTAK.map((s) => ({ value: s, label: STATUS_KONTAK_LABEL[s] }));

async function panggil(url: string, body?: unknown) {
  const res = await fetch(url, {
    cache: "no-store",
    ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) throw new Error(json.error ?? "Terjadi galat. Coba lagi.");
  return json;
}

export default function CrmLeadsTab() {
  const [filter, setFilter] = useState({ segmen: "semua" as Segmen, status: "", q: "", halaman: 1 });
  const [data, setData] = useState<{ items: BarisCrm[]; total: number; halaman: number; jumlahHalaman: number } | null>(null);
  const [templat, setTemplat] = useState<TemplatWa[]>([]);
  const [kodeTerpilih, setKodeTerpilih] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState<string | null>(null);
  const [catatan, setCatatan] = useState<{ baris: BarisCrm; teks: string } | null>(null);
  const [aturTemplat, setAturTemplat] = useState(false);

  const muat = useCallback(async () => {
    const p = new URLSearchParams({ segmen: filter.segmen, status: filter.status, q: filter.q, halaman: String(filter.halaman) });
    try {
      setData(await panggil(`/api/admin/crm/leads?${p}`));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [filter]);

  const muatTemplat = useCallback(async () => {
    try {
      setTemplat((await panggil("/api/admin/crm/templat")).templat);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void muat(), 300);
    return () => clearTimeout(t);
  }, [muat]);
  useEffect(() => {
    const t = setTimeout(() => void muatTemplat(), 0);
    return () => clearTimeout(t);
  }, [muatTemplat]);

  const aktif = templatAktif(templat);
  const kode = aktif.some((t) => t.kode === kodeTerpilih) ? kodeTerpilih : (aktif[0]?.kode ?? "");

  async function kirim(kunci: string, body: Record<string, unknown>) {
    setSibuk(kunci);
    setError(null);
    try {
      const json = await panggil("/api/admin/crm/leads", { kunci, ...body });
      await muat();
      return json;
    } catch (e) {
      setError((e as Error).message);
      return null;
    } finally {
      setSibuk(null);
    }
  }

  async function hubungi(baris: BarisCrm) {
    // Tab dibuka saat klik supaya tidak diblokir browser; alamatnya diisi sesudah server menjawab.
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    const json = await kirim(baris.kunci, { aksi: "hubungi", templat: kode });
    if (!json) tab?.close();
    else if (tab) tab.location.href = json.url;
    else setError("Browser memblokir tab baru. Izinkan pop-up lalu klik Hubungi lagi.");
  }

  const galat = error && <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex w-full gap-2 overflow-x-auto border-b border-[#E3E3E3]">
        {SEGMEN.map((s) => (
          <button key={s} type="button" aria-pressed={filter.segmen === s} onClick={() => setFilter({ ...filter, segmen: s, halaman: 1 })}
            className={`px-4 py-2.5 text-sm font-medium whitespace-nowrap ${filter.segmen === s ? "border-b-2 border-[#081EEA] text-[#081EEA]" : "text-[#7E7C7C]"}`}>
            {SEGMEN_LABEL[s]}
          </button>
        ))}
      </div>
      <div className="flex flex-col gap-2 md:flex-row md:items-end">
        <label className="flex flex-col gap-1 text-sm md:flex-[2]">
          Cari nama
          <input type="search" maxLength={100} value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value, halaman: 1 })} className={ISIAN} />
        </label>
        <label className="flex flex-col gap-1 text-sm md:flex-1">
          Status kontak
          <select value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value, halaman: 1 })} className={ISIAN}>
            <option value="">Semua status</option>
            {OPSI_STATUS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm md:flex-1">
          Templat pesan
          <select value={kode} onChange={(e) => setKodeTerpilih(e.target.value)} className={ISIAN}>
            {aktif.length === 0 && <option value="">Belum ada templat aktif</option>}
            {aktif.map((t) => <option key={t.kode} value={t.kode}>{t.nama}</option>)}
          </select>
        </label>
        <button type="button" onClick={() => setAturTemplat(true)} className="h-9 shrink-0 rounded-md border border-[#AFAFAF] bg-white px-3 text-sm font-medium transition-colors hover:border-[#081EEA]">
          Atur templat
        </button>
      </div>
      <AturTemplatWa open={aturTemplat} onClose={() => setAturTemplat(false)} templat={templat} muatUlang={muatTemplat} />
      {galat}
      {!data ? (
        !error && <p className="text-sm text-[#7E7C7C]">Memuat…</p>
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border border-[#E3E3E3]">
            <table className="w-full min-w-[800px] text-left text-sm">
              <thead className="bg-gray-50 text-[#7E7C7C]">
                <tr>{["Nama", "WhatsApp", "Jalur", "Hasil", "Status kontak", "Aksi"].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {data.items.map((b) => {
                  const alasan = alasanTakBisaHubungi(b);
                  return (
                    <tr key={b.kunci} className="border-t border-[#E3E3E3] align-top">
                      <td className="px-4 py-3">{b.nama || "Tanpa nama"}</td>
                      <td className="px-4 py-3">{b.noWaSamar ?? "-"}</td>
                      <td className="px-4 py-3">{b.jalur ?? "-"}</td>
                      <td className="px-4 py-3">{b.labelHasil ?? "-"}</td>
                      <td className="px-4 py-3">
                        <select aria-label={`Status kontak ${b.nama}`} value={b.status} disabled={sibuk === b.kunci} onChange={(e) => void kirim(b.kunci, { aksi: "ubah", status: e.target.value as StatusKontak })} className="rounded-lg border border-[#E3E3E3] px-2 py-1">
                          {OPSI_STATUS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </select>
                        <button type="button" className="mt-1 block max-w-[240px] truncate text-xs text-[#081EEA]" onClick={() => setCatatan({ baris: b, teks: b.catatan ?? "" })}>
                          {b.catatan ?? "Tambah catatan"}
                        </button>
                      </td>
                      <td className="px-4 py-3">
                        <Button size="sm" disabled={!!alasan || !kode || sibuk !== null} title={alasan ?? undefined} onClick={() => void hubungi(b)}>Hubungi</Button>
                        {alasan && <p className="mt-1 max-w-[200px] text-xs text-[#7E7C7C]">{alasan}</p>}
                      </td>
                    </tr>
                  );
                })}
                {data.items.length === 0 && <tr><td colSpan={6} className="px-4 py-6 text-center text-[#7E7C7C]">Tidak ada data.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between gap-3 text-sm">
            <p className="text-[#7E7C7C]">{data.total} orang · halaman {data.halaman} dari {data.jumlahHalaman}</p>
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" disabled={data.halaman <= 1} onClick={() => setFilter({ ...filter, halaman: data.halaman - 1 })}>Sebelumnya</Button>
              <Button variant="secondary" size="sm" disabled={data.halaman >= data.jumlahHalaman} onClick={() => setFilter({ ...filter, halaman: data.halaman + 1 })}>Berikutnya</Button>
            </div>
          </div>
        </>
      )}
      <Modal open={!!catatan} onClose={() => setCatatan(null)} labelledBy="judul-catatan-crm">
        {catatan && (
          <div className="flex flex-col gap-3">
            <h2 id="judul-catatan-crm" className="text-lg font-semibold">Catatan kontak</h2>
            <textarea aria-label="Catatan" rows={4} maxLength={CATATAN_KONTAK_MAX} value={catatan.teks} onChange={(e) => setCatatan({ ...catatan, teks: e.target.value })} className="rounded-lg border border-[#E3E3E3] p-3 text-sm" />
            <Button onClick={async () => { if (await kirim(catatan.baris.kunci, { aksi: "ubah", catatan: catatan.teks })) setCatatan(null); }}>Simpan</Button>
          </div>
        )}
      </Modal>
    </div>
  );
}
