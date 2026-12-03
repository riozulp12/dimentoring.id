/**
 * Gerbang "2 hasil gratis" tamu (BR-29) untuk halaman hasil. Tanpa ini, hasil ke-3
 * yang di POST dialihkan ke /daftar tetap bisa dibuka lewat URL langsung.
 */
import { ANONYMOUS_FREE_RESULT_LIMIT } from "@/lib/assessment/trial";
import { supabaseServer } from "@/lib/supabase/server";

/** true = di luar jatah gratis trial ini (lintas jalur, urut waktu submit). */
export async function hasilTamuTerkunci(trialId: string, assessmentId: string): Promise<boolean | "gagal"> {
  const { data, error } = await supabaseServer
    .from("assessments")
    .select("id, created_at")
    .eq("anonymous_trial_id", trialId)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });
  if (error) {
    console.error("[assessment] cek jatah tamu gagal:", error);
    return "gagal";
  }
  const gratis = ((data ?? []) as { id: string; created_at: string }[])
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
    .slice(0, ANONYMOUS_FREE_RESULT_LIMIT);
  return !gratis.some((a) => a.id === assessmentId);
}
