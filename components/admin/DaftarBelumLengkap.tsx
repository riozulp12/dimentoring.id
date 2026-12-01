"use client";

import { useState } from "react";
import Button from "@/components/ui/Button";
import { buttonClassName } from "@/components/ui/buttonClassName";
import {
  BATAS_BELUM_LENGKAP,
  type DataBelumLengkap,
  type PendaftarTertahan,
} from "@/lib/shared/pendaftaranBelumLengkap";

/**
 * Isi tab "Belum Lengkap" (Manajemen Siswa): akun yang belum punya peran,
 * untuk dihubungi Admin. Kartu bertumpuk di HP, satu baris di layar lebar.
 */

const KOTAK = "rounded-[20px] border-[0.8px] border-line bg-white";

function SalinEmail({ email }: { email: string }) {
  const [pesan, setPesan] = useState("");
  async function salin() {
    try {
      await navigator.clipboard.writeText(email);
      setPesan("Tersalin!");
    } catch {
      setPesan("Gagal menyalin, salin manual ya.");
    }
  }
  return (
    <>
      <Button variant="secondary" size="md" onClick={salin} aria-label={`Salin email ${email}`}>
        Salin email
      </Button>
      <span role="status" className="text-xs text-muted">
        {pesan}
      </span>
    </>
  );
}

function Kartu({ item }: { item: PendaftarTertahan }) {
  const nama = item.nama ?? "Tanpa nama";
  return (
    <li className={`${KOTAK} flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between md:gap-6`}>
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-base font-semibold break-words text-black">{nama}</h3>
          {item.mintaHapus ? (
            <span className="rounded-full bg-danger-soft px-2.5 py-0.5 text-xs font-medium text-danger">
              Minta hapus akun
            </span>
          ) : null}
          {item.akunUji ? (
            <span className="rounded-full bg-chip px-2.5 py-0.5 text-xs font-medium text-muted">Akun uji</span>
          ) : null}
        </div>
        <p className="text-sm break-all text-muted">{item.email}</p>
        <p className="text-sm text-muted">
          Daftar {item.dibuatTeks} · {item.lalu}
        </p>
        {item.sumber ? <p className="text-sm break-words text-muted">Sumber: {item.sumber}</p> : null}
      </div>
      <div className="flex shrink-0 flex-col items-start gap-1.5 md:items-end">
        {item.tautanWa ? (
          <a
            href={item.tautanWa}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Hubungi via WhatsApp: ${nama}`}
            className={buttonClassName({ variant: "primary", size: "md" })}
          >
            Hubungi via WhatsApp
          </a>
        ) : (
          <>
            <p className="text-sm text-muted">Tanpa nomor WA</p>
            <SalinEmail email={item.email} />
          </>
        )}
      </div>
    </li>
  );
}

export default function DaftarBelumLengkap({
  data,
  memuat,
  tampilUji,
  onTampilUji,
  onCobaLagi,
}: {
  data: DataBelumLengkap;
  memuat: boolean;
  tampilUji: boolean;
  onTampilUji: (nilai: boolean) => void;
  onCobaLagi: () => void;
}) {
  if (!data.ok) {
    return (
      <div role="alert" className={`${KOTAK} flex flex-col items-center gap-3 px-5 py-12 text-center`}>
        <p className="text-base text-muted">Daftarnya belum bisa dimuat. Coba lagi sebentar lagi, ya.</p>
        <Button variant="primary" size="md" onClick={onCobaLagi} disabled={memuat}>
          {memuat ? "Memuat..." : "Coba lagi"}
        </Button>
      </div>
    );
  }

  const tampil = data.items.filter((i) => tampilUji || !i.akunUji).slice(0, BATAS_BELUM_LENGKAP);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted">
          Sudah membuat akun tapi belum memilih peran. Maksimal {BATAS_BELUM_LENGKAP} terbaru.
        </p>
        <label className="flex cursor-pointer items-center gap-2 text-sm text-black">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={tampilUji}
            onChange={(e) => onTampilUji(e.target.checked)}
          />
          Tampilkan akun uji
        </label>
      </div>

      {tampil.length === 0 ? (
        <div className={`${KOTAK} px-5 py-12 text-center`}>
          <p className="text-base text-muted">
            Tidak ada pendaftaran yang tertahan. Semua pendaftar sudah punya peran.
          </p>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {tampil.map((item) => (
            <Kartu key={item.email} item={item} />
          ))}
        </ul>
      )}
    </div>
  );
}
