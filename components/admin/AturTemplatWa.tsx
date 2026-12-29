"use client";

import { useRef, useState, type FormEvent } from "react";
import Button from "@/components/ui/Button";
import Modal from "@/components/ui/Modal";
import { ISIAN } from "@/components/admin/PemetaanProdiClient";
import {
  CONTOH_PRATINJAU,
  PENAMPUNG,
  TEMPLAT_ISI_MAX,
  TEMPLAT_NAMA_MAX,
  adaKalimatBerhenti,
  geserTemplat,
  isiTemplat,
  kodeTemplatBaru,
  urutkanTemplat,
  validasiTemplat,
  type TemplatWa,
} from "@/lib/shared/crmLead";

/** Dialog "Atur templat" di Analytics > Leads. Tanpa hapus: templat hanya dinonaktifkan. */

const TOMBOL = "rounded-lg border border-[#E3E3E3] px-3 py-1.5 text-sm font-medium transition-colors hover:bg-gray-50 disabled:opacity-40";

type Draf = Omit<TemplatWa, "kode"> & { kode: string | null }; // null = templat baru

export default function AturTemplatWa({
  open,
  onClose,
  templat,
  muatUlang,
}: {
  open: boolean;
  onClose: () => void;
  templat: TemplatWa[];
  muatUlang: () => Promise<void>;
}) {
  const [draf, setDraf] = useState<Draf | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState(false);
  const kotakIsi = useRef<HTMLTextAreaElement>(null);
  const urut = urutkanTemplat(templat);

  async function simpan(daftar: TemplatWa[]) {
    setSibuk(true);
    setError(null);
    try {
      for (const t of daftar) {
        const res = await fetch("/api/admin/crm/templat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(t),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.success) throw new Error(json.error ?? "Gagal menyimpan templat.");
      }
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      await muatUlang();
      setSibuk(false);
    }
  }

  async function kirimForm(e: FormEvent) {
    e.preventDefault();
    if (!draf) return;
    const tidakSah = validasiTemplat(draf.nama, draf.isi);
    if (tidakSah) return setError(tidakSah);
    const kode = draf.kode ?? kodeTemplatBaru(draf.nama, templat.map((t) => t.kode));
    if (await simpan([{ ...draf, kode }])) setDraf(null);
  }

  function sisipkan(penampung: string) {
    const kotak = kotakIsi.current;
    if (!draf || !kotak) return;
    const { selectionStart: a, selectionEnd: b } = kotak;
    setDraf({ ...draf, isi: draf.isi.slice(0, a) + penampung + draf.isi.slice(b) });
    requestAnimationFrame(() => {
      kotak.focus();
      kotak.setSelectionRange(a + penampung.length, a + penampung.length);
    });
  }

  function tutup() {
    setDraf(null);
    setError(null);
    onClose();
  }

  return (
    <Modal open={open} onClose={tutup} labelledBy="judul-atur-templat">
      <div className="flex flex-col gap-3 text-sm">
        <h2 id="judul-atur-templat" className="text-lg font-semibold">
          {draf ? (draf.kode ? "Ubah templat" : "Templat baru") : "Atur templat"}
        </h2>
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-red-700">{error}</p>}

        {draf ? (
          <form onSubmit={kirimForm} className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 font-medium">
              Nama
              <input required maxLength={TEMPLAT_NAMA_MAX} value={draf.nama} onChange={(e) => setDraf({ ...draf, nama: e.target.value })} className={`${ISIAN} font-normal`} />
            </label>
            <div className="flex flex-col gap-1">
              <label htmlFor="isi-templat" className="font-medium">Isi pesan</label>
              <div className="flex flex-wrap gap-2">
                {PENAMPUNG.map((p) => (
                  <button key={p} type="button" onClick={() => sisipkan(p)} className="rounded-full bg-[#EEF0FF] px-3 py-1 text-xs font-medium text-[#081EEA]">
                    {p}
                  </button>
                ))}
              </div>
              <textarea id="isi-templat" ref={kotakIsi} required rows={6} maxLength={TEMPLAT_ISI_MAX} value={draf.isi} onChange={(e) => setDraf({ ...draf, isi: e.target.value })} className="rounded-md border border-[#AFAFAF] p-3 outline-none focus:border-black" />
              <span className="text-xs text-[#7E7C7C]">{[...draf.isi].length}/{TEMPLAT_ISI_MAX}</span>
              {draf.isi && !adaKalimatBerhenti(draf.isi) && (
                <p className="text-xs text-amber-700">Peringatan: tidak ada kalimat berhenti seperti &quot;balas BERHENTI&quot;. Templat tetap bisa disimpan.</p>
              )}
            </div>
            <div className="flex items-end gap-3">
              <label className="flex flex-col gap-1 font-medium">
                Urutan
                <input type="number" min={0} max={999} required value={draf.urutan} onChange={(e) => setDraf({ ...draf, urutan: Number(e.target.value) })} className={`${ISIAN} font-normal`} />
              </label>
              <label className="flex h-9 items-center gap-2">
                <input type="checkbox" checked={draf.aktif} onChange={(e) => setDraf({ ...draf, aktif: e.target.checked })} /> Aktif
              </label>
            </div>
            <div className="flex flex-col gap-1">
              <p className="font-medium">Pratinjau (data contoh)</p>
              <p className="rounded-lg bg-gray-50 p-3 whitespace-pre-wrap break-words">{isiTemplat(draf.isi, CONTOH_PRATINJAU) || "-"}</p>
            </div>
            <div className="flex gap-2">
              <Button type="submit" size="sm" disabled={sibuk}>{sibuk ? "Menyimpan..." : "Simpan"}</Button>
              <Button variant="secondary" size="sm" onClick={() => { setDraf(null); setError(null); }}>Batal</Button>
            </div>
          </form>
        ) : (
          <>
            <Button size="sm" className="self-start" onClick={() => setDraf({ kode: null, nama: "", isi: "", aktif: true, urutan: Math.min(999, Math.max(0, ...templat.map((t) => t.urutan)) + 1) })}>
              Tambah templat
            </Button>
            <ul className="flex flex-col gap-2">
              {urut.map((t, i) => (
                <li key={t.kode} className="flex flex-col gap-2 rounded-lg border border-[#E3E3E3] p-3">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-medium break-words">{t.nama}</p>
                    <span className="shrink-0 text-xs text-[#7E7C7C]">{t.aktif ? "Aktif" : "Nonaktif"} · urutan {t.urutan}</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={TOMBOL} disabled={sibuk || i === 0} aria-label={`Naikkan ${t.nama}`} onClick={() => void simpan(geserTemplat(templat, t.kode, -1))}>↑</button>
                    <button type="button" className={TOMBOL} disabled={sibuk || i === urut.length - 1} aria-label={`Turunkan ${t.nama}`} onClick={() => void simpan(geserTemplat(templat, t.kode, 1))}>↓</button>
                    <button type="button" className={TOMBOL} disabled={sibuk} onClick={() => setDraf(t)}>Ubah</button>
                    <button type="button" className={TOMBOL} disabled={sibuk} onClick={() => void simpan([{ ...t, aktif: !t.aktif }])}>
                      {t.aktif ? "Nonaktifkan" : "Aktifkan"}
                    </button>
                  </div>
                </li>
              ))}
              {urut.length === 0 && <li className="text-[#7E7C7C]">Belum ada templat.</li>}
            </ul>
          </>
        )}
      </div>
    </Modal>
  );
}
