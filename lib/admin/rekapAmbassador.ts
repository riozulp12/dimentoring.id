import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { maskNama } from "@/lib/shared/maskNama";
import type { DiajakItem, FilterRekap, HasilRekap } from "@/lib/shared/rekapAmbassador";
import { PER_HALAMAN_REKAP } from "@/lib/shared/rekapAmbassador";

/** Agregasi ada di SQL (db/rekap_ambassador.sql). Di sini hanya memetakan kolom yang boleh sampai ke browser. */

type Mentah = Record<string, unknown>;
const angka = (v: unknown) => Number(v ?? 0);

export async function getRekapAmbassador(filter: FilterRekap): Promise<HasilRekap | "gagal"> {
  const { data, error } = await supabaseServer.rpc("rekap_ambassador", {
    p_dari: filter.dari,
    p_sampai: filter.sampai,
    p_cari: filter.cari,
    p_limit: PER_HALAMAN_REKAP,
    p_offset: (filter.halaman - 1) * PER_HALAMAN_REKAP,
  });
  if (error || !data) {
    console.error("[rekapAmbassador] rekap_ambassador gagal:", error);
    return "gagal";
  }
  const hasil = data as { total: unknown; ringkasan: Mentah; baris: Mentah[] };
  const r = hasil.ringkasan;
  return {
    total: angka(hasil.total),
    ringkasan: {
      pengajak: angka(r.pengajak),
      pendaftar: angka(r.pendaftar),
      pembeli: angka(r.pembeli),
      poinPending: angka(r.poin_pending),
      poinAktif: angka(r.poin_aktif),
      poinDicairkan: angka(r.poin_dicairkan),
    },
    baris: hasil.baris.map((b) => ({
      id: b.id as string,
      nama: b.nama as string,
      kode: (b.kode as string | null) ?? "-",
      klik: angka(b.klik),
      pendaftar: angka(b.pendaftar),
      cekPeluang: angka(b.cek_peluang),
      pembeli: angka(b.pembeli),
      poinPending: angka(b.poin_pending),
      poinAktif: angka(b.poin_aktif),
      poinDicairkan: angka(b.poin_dicairkan),
      tinjauan: angka(b.tinjauan),
      terakhir: (b.terakhir as string | null) ?? null,
    })),
  };
}

export async function getDiajakAmbassador(pengajakId: string, filter: FilterRekap): Promise<DiajakItem[] | "gagal"> {
  const { data, error } = await supabaseServer.rpc("rekap_ambassador_diajak", {
    p_referrer: pengajakId,
    p_dari: filter.dari,
    p_sampai: filter.sampai,
  });
  if (error || !data) {
    console.error("[rekapAmbassador] rekap_ambassador_diajak gagal:", error);
    return "gagal";
  }
  return (data as Mentah[]).map((d) => ({
    id: d.id as string,
    nama: maskNama({ nama: d.nama as string, nama_panggilan: d.nama_panggilan as string | null }),
    status: d.status as string,
    tanggal: d.tanggal_daftar as string,
    cekPeluang: d.cek_peluang === true,
    beli: d.beli === true,
    poin: d.poin == null ? null : angka(d.poin),
    statusPoin: (d.status_poin as string | null) ?? null,
  }));
}
