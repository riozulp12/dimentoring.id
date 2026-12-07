import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { maskNama, type NamaJoin } from "@/lib/shared/maskNama";

export interface ReferralTinjauanItem {
  id: string;
  pengajak: string;
  diajak: string;
  alasan: string;
  tanggalDaftar: string;
}

export interface PoinDitarikItem {
  id: string;
  pengajak: string;
  diajak: string;
  penerima: "referrer" | "referee";
  poin: number;
  poinTakTertarik: number;
}

type Satu<T> = T | T[] | null;
type Pihak = { referrer: Satu<NamaJoin>; referee: Satu<NamaJoin> };
const satu = <T>(nilai: Satu<T>): T | null => (Array.isArray(nilai) ? (nilai[0] ?? null) : nilai);
const PIHAK = "referrer:referrer_id(nama, nama_panggilan), referee:referee_id(nama, nama_panggilan)";

/** null = query gagal (jangan ditampilkan sebagai "tidak ada"). */
export async function getReferralTinjauan(): Promise<ReferralTinjauanItem[] | null> {
  const { data, error } = await supabaseServer
    .from("referrals")
    .select(`id, alasan_tinjau, tanggal_daftar, ${PIHAK}, referral_rewards!inner(status_pencairan)`)
    .eq("ditandai_tinjau", true)
    .eq("referral_rewards.status_pencairan", "ditahan")
    .order("tanggal_daftar", { ascending: true });
  if (error) {
    console.error("[getReferralTinjauan] query gagal:", error);
    return null;
  }
  type Row = Pihak & { id: string; alasan_tinjau: string | null; tanggal_daftar: string };
  return ((data ?? []) as unknown as Row[]).map((r) => ({
    id: r.id,
    pengajak: maskNama(satu(r.referrer)),
    diajak: maskNama(satu(r.referee)),
    alasan: r.alasan_tinjau ?? "-",
    tanggalDaftar: r.tanggal_daftar,
  }));
}

export async function getPoinDitarik(): Promise<PoinDitarikItem[] | null> {
  const { data, error } = await supabaseServer
    .from("referral_rewards")
    .select(`id, penerima, nominal_atau_poin, poin_tak_tertarik, referrals(${PIHAK})`)
    .eq("status_pencairan", "ditarik")
    .order("tanggal", { ascending: false })
    .limit(100);
  if (error) {
    console.error("[getPoinDitarik] query gagal:", error);
    return null;
  }
  type Row = {
    id: string;
    penerima: "referrer" | "referee";
    nominal_atau_poin: number;
    poin_tak_tertarik: number;
    referrals: Satu<Pihak>;
  };
  return ((data ?? []) as unknown as Row[]).map((r) => ({
    id: r.id,
    pengajak: maskNama(satu(satu(r.referrals)?.referrer ?? null)),
    diajak: maskNama(satu(satu(r.referrals)?.referee ?? null)),
    penerima: r.penerima,
    poin: Number(r.nominal_atau_poin),
    poinTakTertarik: r.poin_tak_tertarik,
  }));
}
