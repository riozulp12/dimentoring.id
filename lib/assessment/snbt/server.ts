/** Baca konfigurasi aktif dan hasil tersimpan Assessment SNBT (service_role, server saja). */
import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { bacaKonfigurasi, type KonfigurasiSnbt } from "./konfigurasi";
import type { BarisPilihanSnbt, BarisSnbt } from "./pengajuan";
import type { BarisSkor } from "./skor";
import { susunTampilanHasil, type TampilanHasilSnbt } from "./tampilan";

/** null = belum ada konfigurasi aktif (atau migrasi belum dijalankan): tab SNBT tetap "Segera Hadir". */
export async function muatKonfigurasiAktif(): Promise<KonfigurasiSnbt | null> {
  const { data, error } = await supabaseServer.from("snbt_konfigurasi").select("*").eq("aktif", true).maybeSingle();
  if (error) {
    console.error("[assessment/snbt] baca konfigurasi gagal:", error);
    return null;
  }
  return data ? bacaKonfigurasi(data) : null;
}

export async function muatHasilSnbt(assessmentId: string): Promise<TampilanHasilSnbt | null> {
  const [snbt, pilihan, skor] = await Promise.all([
    supabaseServer.from("assessment_snbt").select("*").eq("assessment_id", assessmentId).maybeSingle(),
    supabaseServer.from("assessment_snbt_pilihan").select("*").eq("assessment_id", assessmentId),
    supabaseServer.from("assessment_snbt_skor").select("*").eq("assessment_id", assessmentId),
  ]);
  if (snbt.error || pilihan.error || skor.error || !snbt.data) {
    console.error("[assessment/snbt] baca hasil gagal:", snbt.error ?? pilihan.error ?? skor.error ?? "baris tidak ada");
    return null;
  }
  return susunTampilanHasil(snbt.data as BarisSnbt, (pilihan.data ?? []) as BarisPilihanSnbt[], (skor.data ?? []) as BarisSkor[]);
}
