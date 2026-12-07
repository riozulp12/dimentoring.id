import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { hitungDanUpdateLevel } from "@/lib/gamifikasi/hitungLevel";

/**
 * Mentor merekrut mentor (lewat kode referral saat mendaftar). Semua keputusan ada di RPC
 * proses_rekrut_mentor (db/add_referral_poin_mentor.sql): mencatat poin tertunda dan
 * mencairkannya SEKALI setelah mentor yang direkrut punya cukup sesi confirmed.
 * Idempoten, dan tidak pernah melempar: penandaan sesi / approval tidak boleh gagal karenanya.
 */
export async function prosesRekrutMentor(mentorUserId: string): Promise<void> {
  const { data, error } = await supabaseServer.rpc("proses_rekrut_mentor", { p_mentor_user_id: mentorUserId });
  if (error) {
    console.error(`[rekrut-mentor] proses_rekrut_mentor gagal untuk ${mentorUserId}:`, error);
    return;
  }
  const hasil = data as { status?: string; referrer_id?: string } | null;
  if (hasil?.status === "cair" && hasil.referrer_id) await hitungDanUpdateLevel(hasil.referrer_id);
}

export async function prosesRekrutUntukSesi(sesiId: string): Promise<void> {
  const { data, error } = await supabaseServer.from("sesi_kelas").select("mentor_id").eq("id", sesiId).maybeSingle();
  if (error) console.error("[rekrut-mentor] query sesi_kelas gagal:", error);
  if (data?.mentor_id) await prosesRekrutMentor(data.mentor_id as string);
}

/**
 * Dipanggil saat perekrut membuka /honor: konfirmasi otomatis 24 jam tidak menulis apa pun
 * ke database, jadi tidak ada kejadian yang bisa memicu pencairan untuk sesi terakhir.
 */
export async function segarkanRekrutan(referrerId: string): Promise<void> {
  const { data: rujukan, error } = await supabaseServer
    .from("referrals")
    .select("referee_id")
    .eq("referrer_id", referrerId)
    .in("status", ["terdaftar", "dalam_proses"]);
  if (error) {
    console.error("[rekrut-mentor] query referrals gagal:", error);
    return;
  }
  const ids = (rujukan ?? []).map((r) => r.referee_id as string);
  if (ids.length === 0) return;

  const { data: mentor, error: peranError } = await supabaseServer
    .from("user_roles")
    .select("user_id")
    .eq("role_type", "mentor")
    .in("user_id", ids);
  if (peranError) {
    console.error("[rekrut-mentor] query user_roles gagal:", peranError);
    return;
  }
  for (const id of new Set((mentor ?? []).map((m) => m.user_id as string))) await prosesRekrutMentor(id);
}
