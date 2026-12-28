"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Button from "@/components/ui/Button";
import type { Subtes } from "@/lib/ruangMentor/inti";

export interface MateriAdmin {
  id: string;
  subtes_id: string;
  judul: string;
  deskripsi: string | null;
  urutan: number;
  status: "draft" | "terbit";
  ukuran_bytes: number;
}

const ISIAN = "min-h-11 rounded-[12px] border border-line bg-white px-3 text-sm";
const TOMBOL = "min-h-11 rounded-full border border-line px-4 text-sm font-semibold disabled:opacity-60";

async function kirim(method: "POST" | "PATCH", isi: Record<string, unknown>) {
  try {
    const res = await fetch("/api/admin/materi-subtes", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(isi) });
    return await res.json();
  } catch {
    return { success: false, error: "Koneksi gagal. Coba lagi." };
  }
}

export default function MateriSubtesClient({ subtes, materi }: { subtes: Subtes[]; materi: MateriAdmin[] }) {
  const router = useRouter();
  const [subtesId, setSubtesId] = useState(subtes[0]?.id ?? "");
  const [sibuk, setSibuk] = useState(false);
  const [pesan, setPesan] = useState<string | null>(null);
  const [adaBerkas, setAdaBerkas] = useState(false);
  const [mengunggah, setMengunggah] = useState(false);

  async function jalankan(kerja: () => Promise<string | null>) {
    setSibuk(true);
    setPesan(null);
    const galat = await kerja();
    setPesan(galat);
    setSibuk(false);
    if (!galat) router.refresh();
  }

  function unggah(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const isi = new FormData(form);
    const berkas = isi.get("berkas");
    if (!(berkas instanceof File) || !berkas.size) return setPesan("Pilih berkas PDF.");
    setMengunggah(true);
    void jalankan(async () => {
      const siap = await kirim("POST", { aksi: "siapkan", subtesId, namaBerkas: berkas.name, ukuran: berkas.size });
      if (!siap.success) return siap.error;
      // Bentuk permintaan sama dengan uploadToSignedUrl milik supabase-js. Tipe dipaksa: bucket hanya menerima PDF.
      const muatan = new FormData();
      muatan.append("cacheControl", "3600");
      muatan.append("", berkas.slice(0, berkas.size, "application/pdf"));
      const naik = await fetch(siap.url, { method: "PUT", body: muatan }).catch(() => null);
      if (!naik?.ok) return "Unggahan gagal. Coba lagi.";
      const simpan = await kirim("POST", {
        aksi: "simpan",
        subtesId,
        path: siap.path,
        judul: String(isi.get("judul") || siap.namaBerkas.replace(/\.pdf$/i, "")),
        deskripsi: String(isi.get("deskripsi") || ""),
        urutan: Number(isi.get("urutan") || 0),
      });
      if (!simpan.success) return simpan.error;
      form.reset();
      setAdaBerkas(false);
      return null;
    }).finally(() => setMengunggah(false));
  }

  const ubah = (id: string, perubahan: Record<string, unknown>) =>
    jalankan(async () => {
      const r = await kirim("PATCH", { id, ...perubahan });
      return r.success ? null : r.error;
    });

  const daftar = materi.filter((m) => m.subtes_id === subtesId);

  return (
    <>
      <select value={subtesId} onChange={(e) => setSubtesId(e.target.value)} className={ISIAN} aria-label="Subtes">
        {subtes.map((s) => (
          <option key={s.id} value={s.id}>
            {s.nama} ({materi.filter((m) => m.subtes_id === s.id).length})
          </option>
        ))}
      </select>

      <form onSubmit={unggah} className="flex flex-col gap-3 rounded-[16px] border border-line bg-white p-4">
        <p className="text-sm font-semibold">Unggah materi (PDF, maks. 10 MB). Tersimpan sebagai draf.</p>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Berkas
          <input
            type="file"
            name="berkas"
            accept="application/pdf,.pdf"
            required
            onChange={(e) => setAdaBerkas(Boolean(e.target.files?.length))}
            className="text-sm font-normal"
          />
          <span className="font-normal text-muted">Hanya berkas PDF, maksimal 10 MB.</span>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Judul
          <input name="judul" maxLength={150} placeholder="Judul (kosong = nama berkas)" className={`${ISIAN} font-normal`} />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Deskripsi
          <input name="deskripsi" maxLength={1000} placeholder="Deskripsi (opsional)" className={`${ISIAN} font-normal`} />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Urutan tampil
          <input name="urutan" type="number" min={0} defaultValue={0} className={`${ISIAN} font-normal`} />
          <span className="font-normal text-muted">Angka lebih kecil tampil lebih dulu di daftar materi yang dilihat mentor.</span>
        </label>
        <Button type="submit" variant="primary" size="md" className="self-start" disabled={!adaBerkas || sibuk || !subtesId}>
          {mengunggah ? "Mengunggah..." : "Unggah"}
        </Button>
      </form>

      {pesan ? <p className="text-sm text-danger">{pesan}</p> : null}

      <ul className="flex flex-col gap-3">
        {daftar.length === 0 ? <li className="text-sm text-muted">Belum ada materi untuk subtes ini.</li> : null}
        {daftar.map((m) => (
          <li key={m.id} className="rounded-[16px] border border-line bg-white p-4">
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const isi = new FormData(e.currentTarget);
                void ubah(m.id, { judul: String(isi.get("judul")), urutan: Number(isi.get("urutan")) });
              }}
            >
              <input name="judul" defaultValue={m.judul} maxLength={150} required aria-label="Judul" className={`${ISIAN} min-w-0 flex-1`} />
              <input name="urutan" type="number" min={0} defaultValue={m.urutan} aria-label="Urutan" className={`${ISIAN} w-24`} />
              <span className="text-sm text-muted">
                {m.status === "terbit" ? "Terbit" : "Draf"} · {(m.ukuran_bytes / 1048576).toFixed(1)} MB
              </span>
              <button type="submit" disabled={sibuk} className={TOMBOL}>
                Simpan
              </button>
              <button type="button" disabled={sibuk} className={TOMBOL} onClick={() => ubah(m.id, { status: m.status === "terbit" ? "draft" : "terbit" })}>
                {m.status === "terbit" ? "Jadikan draf" : "Terbitkan"}
              </button>
              <button type="button" disabled={sibuk} className={TOMBOL} onClick={() => ubah(m.id, { arsipkan: true })}>
                Arsipkan
              </button>
            </form>
          </li>
        ))}
      </ul>
    </>
  );
}
