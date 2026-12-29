import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { ALT_BAWAAN, BUCKET_BROSUR, tautanAman } from "@/lib/shared/campaignBrosur";

/**
 * Campaign aktif landing page (PRD Bagian 13 landing_campaign, 7.5.7). Cari 1
 * landing_campaign status='aktif' yang tanggal_mulai/tanggal_selesai-nya (kalau
 * diisi) mencakup hari ini, terbaru dibuat duluan. Tidak ada campaign valid =
 * tidak ada pop-up maupun banner.
 */

export interface ActiveLandingCampaign {
  id: string;
  judul: string;
  /** Sudah disaring daftar putih; null = tanpa tautan. */
  tautan: string | null;
  /** null = brosur belum diunggah, pop-up tidak tampil. */
  brosurUrl: string | null;
  /** Path berkas brosur: penanda versi untuk "sekali per sesi". */
  versi: string;
  alt: string;
}

export async function getActiveLandingCampaign(): Promise<ActiveLandingCampaign | null> {
  const today = new Date().toISOString().slice(0, 10);

  const { data, error } = await supabaseServer
    .from("landing_campaign")
    .select("id, judul, link_tujuan, brosur_path, brosur_alt")
    .eq("status", "aktif")
    .or(`tanggal_mulai.is.null,tanggal_mulai.lte.${today}`)
    .or(`tanggal_selesai.is.null,tanggal_selesai.gte.${today}`)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error("[getActiveLandingCampaign] query failed:", JSON.stringify(error, null, 2));
    return null;
  }
  if (!data) return null;

  const path = (data.brosur_path as string | null) ?? "";
  return {
    id: data.id as string,
    judul: data.judul as string,
    tautan: tautanAman(data.link_tujuan),
    brosurUrl: path ? supabaseServer.storage.from(BUCKET_BROSUR).getPublicUrl(path).data.publicUrl : null,
    versi: path,
    alt: (data.brosur_alt as string | null) || ALT_BAWAAN,
  };
}
