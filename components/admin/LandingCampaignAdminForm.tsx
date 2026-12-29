"use client";

import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import InputField from "@/components/ui/InputField";
import Button from "@/components/ui/Button";
import Toggle from "@/components/ui/Toggle";
import { ALT_BAWAAN, MAKS_BYTE_BROSUR, MIME_BROSUR, tautanAman } from "@/lib/shared/campaignBrosur";
import type { LandingCampaignAdminItem } from "@/lib/admin/getKelolaKontenData";

/**
 * Form Tambah/Edit Banner Campaign — SATU komponen dipakai kedua mode
 * (initialItem ada = edit, tidak ada = tambah), pola sama dengan
 * KontenInfoAdminForm.tsx. PRD Bagian 13 (landing_campaign — BARU).
 */

export default function LandingCampaignAdminForm({
  initialItem,
  onSuccess,
  onCancel,
}: {
  initialItem?: LandingCampaignAdminItem;
  onSuccess: (item: LandingCampaignAdminItem) => void;
  onCancel: () => void;
}) {
  const [judul, setJudul] = useState(initialItem?.judul ?? "");
  const [linkTujuan, setLinkTujuan] = useState(initialItem?.linkTujuan ?? "");
  const [linkError, setLinkError] = useState<string | null>(null);
  // Terisi sesudah campaign baru tersimpan, supaya gagal unggah lalu coba lagi tidak membuat campaign ganda.
  const [idTersimpan, setIdTersimpan] = useState(initialItem?.id);
  const [brosurUrl, setBrosurUrl] = useState(initialItem?.brosurUrl ?? null);
  const [brosurAlt, setBrosurAlt] = useState(initialItem?.brosurAlt ?? "");
  const [berkas, setBerkas] = useState<{ file: File; url: string } | null>(null);
  const [hapusBrosur, setHapusBrosur] = useState(false);
  const [brosurError, setBrosurError] = useState<string | null>(null);
  const [tanggalMulai, setTanggalMulai] = useState(initialItem?.tanggalMulai ?? "");
  const [tanggalSelesai, setTanggalSelesai] = useState(initialItem?.tanggalSelesai ?? "");
  const [statusAktif, setStatusAktif] = useState(initialItem ? initialItem.status === "aktif" : true);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => () => void (berkas && URL.revokeObjectURL(berkas.url)), [berkas]);
  const pratinjau = berkas?.url ?? (hapusBrosur ? null : brosurUrl);

  function pilihBerkas(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    // Pemeriksaan awal saja; server memeriksa ulang isi berkasnya.
    if (!MIME_BROSUR.includes(file.type)) return setBrosurError("Brosur harus berupa gambar JPG, PNG, atau WebP.");
    if (file.size > MAKS_BYTE_BROSUR) return setBrosurError("Ukuran brosur maksimal 2 MB. Perkecil gambar lalu pilih lagi.");
    setBrosurError(null);
    setHapusBrosur(false);
    setBerkas({ file, url: URL.createObjectURL(file) });
  }

  function buangBrosur() {
    setBerkas(null);
    setHapusBrosur(true);
    setBrosurError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError(null);
    setLinkError(null);

    const trimmedLink = linkTujuan.trim();
    if (trimmedLink && !tautanAman(trimmedLink)) {
      setLinkError("Pakai jalur internal (/...) atau https ke dimentoring.id, WhatsApp resmi, atau Instagram resmi Dimentoring.");
      return;
    }
    if (tanggalMulai && tanggalSelesai && tanggalSelesai < tanggalMulai) {
      setSubmitError("Tanggal Selesai tidak boleh sebelum Tanggal Mulai.");
      return;
    }

    setIsSubmitting(true);
    const status = statusAktif ? "aktif" : "nonaktif";
    const payload = {
      judul: judul.trim(),
      linkTujuan: trimmedLink,
      brosurAlt: brosurAlt.trim(),
      tanggalMulai: tanggalMulai || undefined,
      tanggalSelesai: tanggalSelesai || undefined,
      status,
    };

    try {
      const url = idTersimpan ? `/api/kelola-konten/campaign/${idTersimpan}` : "/api/kelola-konten/campaign";
      const method = idTersimpan ? "PATCH" : "POST";
      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await response.json();
      if (!response.ok || !json.success) {
        setSubmitError(json.error ?? "Gagal menyimpan campaign. Coba lagi nanti.");
        setIsSubmitting(false);
        return;
      }

      const id = idTersimpan ?? (json.id as string);
      setIdTersimpan(id);

      let urlBaru = hapusBrosur ? null : brosurUrl;
      if (berkas || (hapusBrosur && brosurUrl)) {
        const isian = new FormData();
        if (berkas) isian.set("file", berkas.file);
        const res = await fetch(`/api/kelola-konten/campaign/${id}/brosur`, berkas ? { method: "POST", body: isian } : { method: "DELETE" });
        const hasil = await res.json();
        if (!res.ok || !hasil.success) {
          setSubmitError(`Campaign tersimpan, tetapi brosur gagal: ${hasil.error ?? "coba lagi nanti."}`);
          setIsSubmitting(false);
          return;
        }
        urlBaru = hasil.brosurUrl ?? null;
        setBrosurUrl(urlBaru);
      }

      onSuccess({
        id,
        judul: judul.trim(),
        linkTujuan: trimmedLink,
        brosurUrl: urlBaru,
        brosurAlt: brosurAlt.trim() || null,
        tanggalMulai: tanggalMulai || null,
        tanggalSelesai: tanggalSelesai || null,
        status,
      });
      setIsSubmitting(false);
    } catch {
      setSubmitError("Gagal terhubung ke server. Periksa koneksi internet kamu.");
      setIsSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold text-black">{initialItem ? "Edit Campaign" : "Buat Campaign"}</h2>

      <div className="flex flex-col gap-1.5">
        <label className="text-sm font-medium text-black">Judul</label>
        <InputField
          type="text"
          size="md"
          required
          value={judul}
          onChange={(e) => setJudul(e.target.value)}
          placeholder="Mis. Diskon 20% untuk semua kelas TKA!"
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-sm font-medium text-black">Brosur pop-up (JPG, PNG, atau WebP, maks. 2 MB)</label>
        <input type="file" accept={MIME_BROSUR.join(",")} onChange={pilihBerkas} className="text-sm text-black" />
        {brosurError ? <p className="text-sm text-[#E70A0A]">{brosurError}</p> : null}
        {pratinjau ? (
          <div className="flex flex-col items-center gap-2 rounded-[16px] bg-black/60 p-3">
            <p className="text-xs text-white">Pratinjau pop-up</p>
            <div className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={pratinjau} alt={brosurAlt.trim() || ALT_BAWAAN} className="block max-h-64 w-auto max-w-full rounded-[12px]" />
              <span aria-hidden="true" className="absolute right-1 top-1 flex size-8 items-center justify-center rounded-full bg-black/70 text-white">
                ✕
              </span>
            </div>
            <button type="button" onClick={buangBrosur} className="rounded-lg bg-white px-3 py-1.5 text-sm font-medium text-[#E70A0A]">
              Hapus brosur
            </button>
          </div>
        ) : (
          <p className="text-xs text-[#7E7C7C]">Tanpa brosur, pop-up tidak tampil.</p>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-sm font-medium text-black">Teks alternatif gambar (opsional)</label>
        <InputField type="text" size="md" value={brosurAlt} onChange={(e) => setBrosurAlt(e.target.value)} placeholder={ALT_BAWAAN} />
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-sm font-medium text-black">Tautan tujuan (opsional)</label>
        <InputField
          type="text"
          size="md"
          status={linkError ? "error" : "default"}
          value={linkTujuan}
          onChange={(e) => {
            setLinkTujuan(e.target.value);
            setLinkError(null);
          }}
          placeholder="/program atau https://..."
        />
        {linkError ? <p className="text-sm text-[#E70A0A]">{linkError}</p> : null}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-black">Tanggal Mulai (opsional)</label>
          <input
            type="date"
            value={tanggalMulai}
            onChange={(e) => setTanggalMulai(e.target.value)}
            className="w-full rounded-[16px] border border-[#AFAFAF] bg-white px-4 py-2.5 text-sm text-black outline-none transition-colors hover:border-[#081EEA] focus:border-black"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-black">Tanggal Selesai (opsional)</label>
          <input
            type="date"
            value={tanggalSelesai}
            onChange={(e) => setTanggalSelesai(e.target.value)}
            className="w-full rounded-[16px] border border-[#AFAFAF] bg-white px-4 py-2.5 text-sm text-black outline-none transition-colors hover:border-[#081EEA] focus:border-black"
          />
        </div>
      </div>
      <p className="-mt-2 text-xs text-[#7E7C7C]">
        Kosongkan Tanggal Mulai untuk aktif segera, kosongkan Tanggal Selesai untuk tanpa batas akhir otomatis.
      </p>

      <div className="flex items-center justify-between gap-3 rounded-[16px] border border-[#E3E3E3] p-3.5">
        <label className="text-sm font-medium text-black">Status</label>
        <div className="flex items-center gap-2">
          <span className="text-sm text-[#7E7C7C]">{statusAktif ? "Aktif" : "Nonaktif"}</span>
          <Toggle checked={statusAktif} onChange={() => setStatusAktif((prev) => !prev)} label="Status Campaign" />
        </div>
      </div>

      {submitError ? <p className="text-sm text-[#E70A0A]">{submitError}</p> : null}

      <div className="flex gap-3 pt-2">
        <Button
          type="button"
          variant="secondary"
          size="md"
          className="flex-1"
          onClick={onCancel}
          disabled={isSubmitting}
        >
          Batal
        </Button>
        <Button type="submit" variant="primary" size="md" className="flex-1" disabled={isSubmitting}>
          {isSubmitting ? "Menyimpan..." : initialItem ? "Simpan Perubahan" : "Buat Campaign"}
        </Button>
      </div>
    </form>
  );
}
