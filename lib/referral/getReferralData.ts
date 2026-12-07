import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { maskNama, type NamaJoin } from "@/lib/shared/maskNama";
import type { SumberPoin } from "@/lib/shared/referral";

/**
 * Data layer Referral & Poin — PRD Bagian 7.1 & Bagian 13 (referrals,
 * referral_rewards, gamifikasi_profiles, users.kode_referral). Role-agnostic
 * secara sengaja (FR-R1: berlaku sama untuk Student MAUPUN Mentor) — dipakai
 * ulang oleh halaman Referral Siswa dan halaman Honor Mentor, jangan
 * duplikasi query ini per role.
 */

export interface ReferralStats {
  kodeReferral: string | null;
  totalKlik: number;
  totalPendaftaran: number;
  totalTerkonversi: number;
  totalPoin: number;
  level: string | null;
}

export type ReferralStatus = "terdaftar" | "dalam_proses" | "terkonversi" | "tidak_valid";

export interface ReferralHistoryItem {
  id: string;
  refereeNama: string;
  tanggalDaftar: string;
  status: ReferralStatus;
}

export type RewardPeran = "referrer" | "referee";

export interface RewardHistoryItem {
  id: string;
  /** 'referrer' = reward krn share kode (counterpartNama = nama/alias referee yg dirujuk).
   *  'referee' = reward krn user ini SENDIRI daftar pakai kode referral orang lain. */
  peran: RewardPeran;
  counterpartNama: string | null;
  jenisReward: string;
  nominalAtauPoin: number;
  statusPencairan: "tertunda" | "cair" | "ditahan" | "ditarik";
  tanggal: string;
  sumber: SumberPoin;
  /** Diisi hanya untuk poin rekrutan yang masih tertunda: sesi minimum dari konfigurasi. */
  menungguSesi: number | null;
}

function firstOrNull<T>(value: T | T[] | null): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

/** Orang yang pernah mendaftar lewat kode ('tidak_valid' tidak dihitung). */
const STATUS_PENDAFTARAN: ReferralStatus[] = ["terdaftar", "dalam_proses", "terkonversi"];

/**
 * Hitungan referral siswa; rekrutan mentor tidak masuk. Sengaja bukan `head: true`:
 * galat HEAD tidak berpesan, padahal kegagalan di sini tampil sebagai angka 0.
 */
function hitungReferralSiswa(userId: string, status: ReferralStatus[]) {
  return supabaseServer
    .from("referrals")
    .select("id", { count: "exact" })
    .eq("referrer_id", userId)
    .eq("jenis", "siswa")
    .in("status", status)
    .limit(1);
}

/** Konversi = referral siswa yang poin pengajaknya cair (yang ditahan atau ditarik tidak masuk). */
async function hitungKonversi(userId: string) {
  const { data, error } = await supabaseServer
    .from("referrals")
    .select("id")
    .eq("referrer_id", userId)
    .eq("jenis", "siswa")
    .eq("status", "terkonversi");
  if (error || !data?.length) return { count: 0, error };
  return supabaseServer
    .from("referral_rewards")
    .select("id", { count: "exact" })
    .in("referral_id", data.map((r) => r.id as string))
    .eq("penerima", "referrer")
    .eq("status_pencairan", "cair")
    .limit(1);
}

export async function getReferralStats(userId: string): Promise<ReferralStats> {
  const [userRes, pendaftaranRes, terkonversiRes, gamifikasiRes] = await Promise.all([
    supabaseServer.from("users").select("kode_referral, referral_click_count").eq("id", userId).maybeSingle(),
    hitungReferralSiswa(userId, STATUS_PENDAFTARAN),
    hitungKonversi(userId),
    supabaseServer.from("gamifikasi_profiles").select("total_poin, level").eq("user_id", userId).maybeSingle(),
  ]);

  const galatHitung = pendaftaranRes.error ?? terkonversiRes.error;
  if (galatHitung) console.error("[getReferralStats] hitung referrals gagal:", galatHitung);

  return {
    kodeReferral: (userRes.data?.kode_referral as string | null) ?? null,
    totalKlik: (userRes.data?.referral_click_count as number | undefined) ?? 0,
    totalPendaftaran: pendaftaranRes.count ?? 0,
    totalTerkonversi: terkonversiRes.count ?? 0,
    totalPoin: (gamifikasiRes.data?.total_poin as number | undefined) ?? 0,
    level: (gamifikasiRes.data?.level as string | null | undefined) ?? null,
  };
}

/** Riwayat Referral — FR-R4 (Terdaftar/Dalam Proses/Terkonversi/Tidak Valid). */
export async function getReferralHistory(userId: string): Promise<ReferralHistoryItem[]> {
  const { data, error } = await supabaseServer
    .from("referrals")
    .select("id, status, tanggal_daftar, referee:referee_id(nama, nama_panggilan)")
    .eq("referrer_id", userId)
    .order("tanggal_daftar", { ascending: false });

  if (error) {
    console.error("[getReferralHistory] query failed:", error);
    return [];
  }

  type Row = { id: string; status: ReferralStatus; tanggal_daftar: string; referee: NamaJoin | NamaJoin[] | null };

  return ((data ?? []) as unknown as Row[]).map((row) => ({
    id: row.id,
    refereeNama: maskNama(firstOrNull(row.referee)),
    tanggalDaftar: row.tanggal_daftar,
    status: row.status,
  }));
}

type RewardRow = {
  id: string;
  referral_id: string;
  jenis_reward: string;
  nominal_atau_poin: number;
  status_pencairan: RewardHistoryItem["statusPencairan"];
  tanggal: string;
  /** Belum ada sebelum db/add_referral_poin_mentor.sql. */
  sumber?: SumberPoin | null;
};

/**
 * Riwayat Reward — FR-R7 (terpisah dari riwayat referral). PRD Bagian 13
 * (referral_rewards.penerima BARU, reward dua sisi): gabungan reward yang
 * user ini terima SEBAGAI REFERRER (dari referral yang dia rujuk) DAN
 * SEBAGAI REFEREE (kalau dia sendiri dulu daftar pakai kode referral orang
 * lain) — dua query terpisah karena sumber baris `referrals`-nya beda arah.
 */
export async function getRewardHistory(userId: string): Promise<RewardHistoryItem[]> {
  const [asReferrer, asReferee] = await Promise.all([
    getRewardHistoryAsReferrer(userId),
    getRewardHistoryAsReferee(userId),
  ]);

  return [...asReferrer, ...asReferee].sort((a, b) => (a.tanggal < b.tanggal ? 1 : -1));
}

async function getRewardHistoryAsReferrer(userId: string): Promise<RewardHistoryItem[]> {
  const { data: referralRows, error: referralError } = await supabaseServer
    .from("referrals")
    .select("id, referee:referee_id(nama, nama_panggilan)")
    .eq("referrer_id", userId);

  if (referralError) {
    console.error("[getRewardHistoryAsReferrer] query referrals failed:", referralError);
    return [];
  }

  type ReferralRow = { id: string; referee: NamaJoin | NamaJoin[] | null };
  const referralRowsTyped = (referralRows ?? []) as unknown as ReferralRow[];
  const referralIds = referralRowsTyped.map((r) => r.id);
  if (referralIds.length === 0) return [];

  const refereeByReferralId = new Map(referralRowsTyped.map((r) => [r.id, maskNama(firstOrNull(r.referee))]));

  const { data: rewardRows, error: rewardError } = await supabaseServer
    .from("referral_rewards")
    .select("*")
    .in("referral_id", referralIds)
    .eq("penerima", "referrer")
    .order("tanggal", { ascending: false });

  if (rewardError) {
    console.error("[getRewardHistoryAsReferrer] query referral_rewards failed:", rewardError);
    return [];
  }

  const rows = (rewardRows ?? []) as RewardRow[];
  const rekrutTertunda = (row: RewardRow) => row.sumber === "mentor_direkrut" && row.status_pencairan === "tertunda";
  let sesiMinimum: number | null = null;
  if (rows.some(rekrutTertunda)) {
    const { data: config, error: configError } = await supabaseServer
      .from("referral_reward_config")
      .select("sesi_minimum_rekrut_mentor")
      .eq("id", 1)
      .maybeSingle();
    if (configError) console.error("[getRewardHistoryAsReferrer] query referral_reward_config failed:", configError);
    sesiMinimum = (config?.sesi_minimum_rekrut_mentor as number | undefined) ?? null;
  }

  return rows.map((row) => ({
    id: row.id,
    peran: "referrer" as const,
    sumber: row.sumber ?? "siswa_diajak",
    menungguSesi: rekrutTertunda(row) ? sesiMinimum : null,
    counterpartNama: refereeByReferralId.get(row.referral_id) ?? "***",
    jenisReward: row.jenis_reward,
    nominalAtauPoin: Number(row.nominal_atau_poin),
    statusPencairan: row.status_pencairan,
    tanggal: row.tanggal,
  }));
}

async function getRewardHistoryAsReferee(userId: string): Promise<RewardHistoryItem[]> {
  const { data: referral, error: referralError } = await supabaseServer
    .from("referrals")
    .select("id")
    .eq("referee_id", userId)
    .maybeSingle();

  if (referralError) {
    console.error("[getRewardHistoryAsReferee] query referrals failed:", referralError);
    return [];
  }
  if (!referral) return []; // user ini tidak pernah daftar pakai kode referral siapa pun

  const { data: rewardRows, error: rewardError } = await supabaseServer
    .from("referral_rewards")
    .select("*")
    .eq("referral_id", referral.id)
    .eq("penerima", "referee")
    .order("tanggal", { ascending: false });

  if (rewardError) {
    console.error("[getRewardHistoryAsReferee] query referral_rewards failed:", rewardError);
    return [];
  }

  return ((rewardRows ?? []) as RewardRow[]).map((row) => ({
    id: row.id,
    peran: "referee" as const,
    sumber: row.sumber ?? "diajak",
    menungguSesi: null,
    counterpartNama: null,
    jenisReward: row.jenis_reward,
    nominalAtauPoin: Number(row.nominal_atau_poin),
    statusPencairan: row.status_pencairan,
    tanggal: row.tanggal,
  }));
}
