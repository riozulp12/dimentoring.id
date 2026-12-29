"use client";

import HargaCoret from "@/components/ui/HargaCoret";
import { useEffect, useId, useState } from "react";
import Link from "next/link";
import Button from "@/components/ui/Button";
import Modal from "@/components/ui/Modal";
import BatalkanTagihan from "@/components/siswa/BatalkanTagihan";
import { buttonClassName } from "@/components/ui/buttonClassName";
import type { TagihanMenunggu } from "@/lib/shared/tagihanMenunggu";
import { formatRupiah } from "@/lib/shared/kelasDiskon";
import {
  HREF_KEBIJAKAN_PAKET_LATIHAN,
  RINGKASAN_REFUND_PAKET_LATIHAN,
  TEKS_PERSETUJUAN_PAKET_LATIHAN,
} from "@/lib/shared/kebijakan";
import type { KartuPaket, KatalogPaket } from "@/lib/latihan/katalogPaket";

/**
 * Katalog Paket Latihan + dialog beli. Harga yang tampil di dialog datang dari server (pratinjau memakai perhitungan SQL yang sama
 * dengan penagihan); klien tidak pernah mengirim jumlah. Status bayar tidak pernah ditandai dari sini: tombol hanya membuka halaman Mayar.
 */

/** siswa/admin boleh menekan beli (admin hanya untuk uji saat penjualan mati); tamu diarahkan masuk; lain = peran lain. */
export type PeranKatalog = "siswa" | "admin" | "tamu" | "lain";

interface Pratinjau {
  hargaSebelum: number;
  diskon: number;
  hargaAkhir: number;
  kode: string | null;
}

const LABEL_CAKUPAN: Record<KartuPaket["cakupan"], string> = {
  subtes: "Satu subtes",
  pilihan: "Gabungan subtes pilihan",
  semua: "Semua subtes",
};

function Kartu({
  paket,
  tombol,
  onBeli,
  tagihan = null,
  onBatal,
  sorot = false,
}: {
  paket: KartuPaket;
  tombol: "beli" | "uji" | "segera" | "masuk" | "lain";
  onBeli: (paket: KartuPaket) => void;
  /** Tagihan menunggu yang masih berlaku milik siswa untuk paket ini (hanya dikirim server untuk siswa/admin yang login). */
  tagihan?: TagihanMenunggu | null;
  onBatal?: (paymentId: string) => void;
  /** Datang dari tautan ?produk=: hanya disorot dan digulir ke sini; tidak membuka dialog dan tidak membeli apa pun. */
  sorot?: boolean;
}) {
  return (
    <li
      id={`paket-${paket.id}`}
      data-sorot={sorot ? "ya" : undefined}
      className={`flex scroll-mt-24 flex-col gap-3 rounded-[20px] bg-white p-5 ${
        sorot ? "border-2 border-[#081EEA] shadow-[0_0_0_4px_rgba(8,30,234,0.12)]" : "border-[0.8px] border-[#E3E3E3]"
      }`}
    >
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-lg font-semibold tracking-[-0.02em] text-black">{paket.nama}</h3>
          {paket.hemat > 0 ? (
            <span className="rounded-full bg-[#E8F7EE] px-2.5 py-0.5 text-xs font-medium text-[#1B7F45]">Hemat {formatRupiah(paket.hemat)}</span>
          ) : null}
        </div>
        <p className="text-sm text-[#7E7C7C]">{LABEL_CAKUPAN[paket.cakupan]}</p>
      </div>
      {paket.isi.length > 0 ? <p className="text-sm text-black">{paket.isi.join(", ")}</p> : null}
      <div className="flex items-end gap-2">
        <p className="text-xl font-semibold tracking-[-0.02em] text-black">{formatRupiah(paket.harga)}</p>
        {paket.harga < paket.hargaNormal ? <HargaCoret teks={formatRupiah(paket.hargaNormal)} /> : null}
      </div>
      {paket.dimiliki ? (
        <Button disabled className="w-full sm:w-fit">
          Sudah kamu miliki
        </Button>
      ) : tagihan?.tautanBayar ? (
        <div className="flex flex-col items-start gap-2">
          <a
            href={tagihan.tautanBayar}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClassName({ className: "w-full sm:w-fit" })}
          >
            Lanjutkan pembayaran
          </a>
          <BatalkanTagihan paymentId={tagihan.paymentId} onSelesai={(id) => onBatal?.(id)} gaya="tautan" />
        </div>
      ) : tombol === "beli" || tombol === "uji" ? (
        <Button onClick={() => onBeli(paket)} className="w-full sm:w-fit">
          {tombol === "uji" ? "Uji beli (admin)" : "Beli paket"}
        </Button>
      ) : tombol === "masuk" ? (
        <Link href="/login" className="text-sm font-medium text-[#081EEA]">
          Masuk untuk membeli
        </Link>
      ) : tombol === "lain" ? (
        <p className="text-sm text-[#7E7C7C]">Khusus akun siswa.</p>
      ) : (
        <p className="text-sm font-medium text-[#7E7C7C]">Segera hadir</p>
      )}
    </li>
  );
}

export default function KatalogPaketView({
  katalog,
  peran,
  sorot = null,
  tagihan = [],
}: {
  katalog: KatalogPaket;
  peran: PeranKatalog;
  /** Tagihan menunggu yang berlaku milik siswa yang login (dibaca per siswa; tidak ikut cache bersama). */
  tagihan?: TagihanMenunggu[];
  /** Id paket yang disorot (sudah divalidasi server: UUID dan sedang dijual). */
  sorot?: string | null;
}) {
  const idJudul = useId();
  // Hanya menggulir ke kartu yang disorot; pembelian tetap dimulai siswa lewat tombol Beli.
  useEffect(() => {
    if (!sorot) return;
    const kurangiGerak = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(`paket-${sorot}`)?.scrollIntoView({ block: "center", behavior: kurangiGerak ? "auto" : "smooth" });
  }, [sorot]);
  const [dibatalkan, setDibatalkan] = useState<string[]>([]);
  const tagihanPerProduk = new Map(tagihan.filter((t) => !t.kedaluwarsa && t.tautanBayar && !dibatalkan.includes(t.paymentId)).map((t) => [t.produkId, t]));
  /** Server menolak karena masih ada tagihan belum dibayar: arahkan ke Pembayaran Saya. */
  const [adaTagihan, setAdaTagihan] = useState(false);
  const [terpilih, setTerpilih] = useState<KartuPaket | null>(null);
  const [kode, setKode] = useState("");
  const [pratinjau, setPratinjau] = useState<Pratinjau | null>(null);
  const [pesanKode, setPesanKode] = useState<string | null>(null);
  const [setuju, setSetuju] = useState(false);
  const [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  /** Server mengembalikan tagihan sebelumnya yang belum dibayar: siswa harus tahu jumlahnya (dan bahwa kode baru tidak dipakai) sebelum lanjut. */
  const [lama, setLama] = useState<{ url: string; jumlah: number; kodeDiabaikan: boolean } | null>(null);

  const tombol: "beli" | "uji" | "segera" | "masuk" | "lain" =
    peran === "tamu"
      ? "masuk"
      : peran === "lain"
        ? "lain"
        : katalog.penjualanAktif
          ? "beli"
          : peran === "admin"
            ? "uji"
            : "segera";

  const buka = (paket: KartuPaket) => {
    setTerpilih(paket);
    setKode("");
    setPratinjau(null);
    setPesanKode(null);
    setSetuju(false);
    setGalat(null);
    setAdaTagihan(false);
    setLama(null);
  };
  const tutup = () => {
    if (!sibuk) setTerpilih(null);
  };

  async function panggil(url: string, isi: Record<string, unknown>) {
    const respons = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(isi) });
    const json = (await respons.json().catch(() => null)) as Record<string, unknown> | null;
    return { ok: respons.ok && json?.success === true, json };
  }

  async function terapkanKode() {
    if (!terpilih) return;
    setSibuk(true);
    setPesanKode(null);
    setGalat(null);
    try {
      const { ok, json } = await panggil("/api/latihan/paket/pratinjau", { produk_id: terpilih.id, kode_promo: kode });
      if (!ok || !json) {
        setPratinjau(null);
        setPesanKode(typeof json?.error === "string" ? json.error : "Gagal memeriksa kode. Coba lagi.");
        return;
      }
      setPratinjau({
        hargaSebelum: Number(json.harga_sebelum_diskon),
        diskon: Number(json.diskon ?? 0),
        hargaAkhir: Number(json.harga_akhir),
        kode: typeof json.kode === "string" ? json.kode : null,
      });
    } catch {
      setPesanKode("Gagal terhubung. Coba lagi.");
    } finally {
      setSibuk(false);
    }
  }

  async function bayar() {
    if (!terpilih || !setuju) return;
    if (kode.trim() !== "" && !pratinjau) {
      setGalat("Tekan Terapkan dulu untuk memeriksa kode promo, atau kosongkan kolomnya.");
      return;
    }
    setSibuk(true);
    setGalat(null);
    try {
      // Hanya produk dan kode yang dikirim; jumlah dihitung server.
      // Persetujuan dikirim hanya bila kotak dicentang (server menolak tanpa itu dan mencatat versi teksnya).
      const { ok, json } = await panggil("/api/payment/latihan/create", {
        produk_id: terpilih.id,
        kode_promo: pratinjau?.kode ? kode : "",
        setuju_ketentuan: setuju === true,
      });
      if (ok && typeof json?.payment_url === "string") {
        if (json.tagihan_lama === true) {
          // Jangan langsung ke Mayar: tampilkan dulu jumlah tagihan lama.
          setLama({ url: json.payment_url, jumlah: Number(json.jumlah_lama), kodeDiabaikan: json.kode_diabaikan === true });
          setSibuk(false);
          return;
        }
        window.location.href = json.payment_url;
        return;
      }
      if (json?.status === "tagihan_menunggu" || json?.status === "terlalu_banyak_tagihan") {
        setAdaTagihan(true);
        setGalat("Kamu masih punya tagihan yang belum dibayar.");
      } else {
        setGalat(typeof json?.error === "string" ? json.error : "Gagal membuat tagihan. Coba lagi.");
      }
    } catch {
      setGalat("Gagal terhubung. Coba lagi.");
    }
    setSibuk(false);
  }

  const tampil = (judul: string, daftar: KartuPaket[]) =>
    daftar.length === 0 ? null : (
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-black">{judul}</h2>
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {daftar.map((p) => (
            <Kartu
              key={p.id}
              paket={p}
              tombol={tombol}
              onBeli={buka}
              tagihan={tagihanPerProduk.get(p.id) ?? null}
              onBatal={(id) => setDibatalkan((d) => [...d, id])}
              sorot={p.id === sorot}
            />
          ))}
        </ul>
      </section>
    );

  const total = pratinjau?.hargaAkhir ?? terpilih?.harga ?? 0;
  const diskon = pratinjau?.diskon ?? 0;

  return (
    <>
      {tombol === "segera" ? (
        <p className="rounded-[14px] bg-[#F3F4FF] px-4 py-3 text-sm text-black">Akses Penuh segera dibuka. Harga di bawah ini sudah bisa kamu lihat.</p>
      ) : null}
      {tampil("Akses Penuh reguler", katalog.reguler)}
      {tampil("Akses Penuh HOTS", katalog.hots)}

      <Modal open={terpilih !== null} onClose={tutup} labelledBy={idJudul}>
        {terpilih && lama ? (
          <div className="flex w-full min-w-0 flex-col gap-4">
            <h2 id={idJudul} className="pr-8 text-lg font-semibold text-black">
              Tagihan sebelumnya
            </h2>
            <p className="text-sm text-black">
              Kamu masih punya tagihan sebelumnya ({formatRupiah(lama.jumlah)}).
              {lama.kodeDiabaikan ? " Kode promo baru tidak diterapkan pada tagihan itu." : ""}
            </p>
            <p className="text-xs text-[#7E7C7C]">
              Tagihan itu berlaku sampai 24 jam sejak dibuat. Kalau mau memakai kode promo baru, selesaikan atau tunggu tagihan itu kedaluwarsa.
            </p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="secondary" onClick={() => setLama(null)}>
                Batal
              </Button>
              <Button
                onClick={() => {
                  window.location.href = lama.url;
                }}
              >
                Lanjutkan
              </Button>
            </div>
          </div>
        ) : terpilih ? (
          <div className="flex w-full min-w-0 flex-col gap-4">
            <h2 id={idJudul} className="pr-8 text-lg font-semibold text-black">
              Konfirmasi pembelian
            </h2>
            <div className="flex flex-col gap-1 text-sm text-black">
              <p className="font-medium break-words">{terpilih.nama}</p>
              <p className="text-[#7E7C7C] break-words">{terpilih.isi.length > 0 ? terpilih.isi.join(", ") : "Semua subtes"}</p>
            </div>

            <div className="flex flex-col gap-2">
              <label htmlFor={`${idJudul}-kode`} className="text-sm font-medium text-black">
                Kode promo (opsional)
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  id={`${idJudul}-kode`}
                  value={kode}
                  onChange={(e) => {
                    setKode(e.target.value);
                    setPratinjau(null);
                    setPesanKode(null);
                  }}
                  maxLength={50}
                  className="min-w-0 flex-1 basis-40 rounded-[12px] border border-[#E3E3E3] px-3 py-2 text-sm uppercase"
                  autoComplete="off"
                />
                <Button variant="secondary" size="sm" className="shrink-0" disabled={sibuk || kode.trim() === ""} onClick={terapkanKode}>
                  Terapkan
                </Button>
              </div>
              {pesanKode ? <p role="alert" className="text-sm text-[#C62828]">{pesanKode}</p> : null}
              {pratinjau ? <p className="text-sm text-[#1B7F45]">Kode {pratinjau.kode} dipakai.</p> : null}
            </div>

            <dl className="flex flex-col gap-1 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="min-w-0">Harga paket</dt>
                <dd className="shrink-0 text-right">{formatRupiah(pratinjau?.hargaSebelum ?? terpilih.harga)}</dd>
              </div>
              {diskon > 0 ? (
                <div className="flex justify-between gap-3 text-[#1B7F45]">
                  <dt className="min-w-0">Diskon</dt>
                  <dd className="shrink-0 text-right">-{formatRupiah(diskon)}</dd>
                </div>
              ) : null}
              <div className="flex justify-between gap-3 text-base font-semibold">
                <dt className="min-w-0">Total</dt>
                <dd className="shrink-0 text-right">{formatRupiah(total)}</dd>
              </div>
            </dl>

            <div className="flex min-w-0 flex-col gap-1.5 rounded-[14px] bg-[#F8F8F8] p-3 text-xs break-words text-[#4A4A4A]">
              {RINGKASAN_REFUND_PAKET_LATIHAN.map((baris) => (
                <p key={baris}>{baris}</p>
              ))}
              <Link href={HREF_KEBIJAKAN_PAKET_LATIHAN} target="_blank" className="font-medium text-[#081EEA]">
                Baca ketentuan lengkap
              </Link>
            </div>

            <label className="flex items-start gap-2 text-sm text-black">
              <input type="checkbox" checked={setuju} onChange={(e) => setSetuju(e.target.checked)} className="mt-0.5 shrink-0" />
              <span className="min-w-0 break-words">{TEKS_PERSETUJUAN_PAKET_LATIHAN}</span>
            </label>

            {galat ? <p role="alert" className="text-sm break-words text-[#C62828]">{galat}</p> : null}
            {adaTagihan ? (
              <Link href="/pembayaran" className="w-fit text-sm font-medium text-[#081EEA] underline">
                Buka Pembayaran Saya
              </Link>
            ) : null}

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="secondary" onClick={tutup} disabled={sibuk}>
                Batal
              </Button>
              <Button onClick={bayar} disabled={!setuju || sibuk}>
                {sibuk ? "Memproses..." : "Bayar sekarang"}
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>
    </>
  );
}
