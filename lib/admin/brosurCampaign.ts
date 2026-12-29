import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { BUCKET_BROSUR } from "@/lib/shared/campaignBrosur";

/** Buang berkas brosur yang tidak dipakai lagi. Best effort: gagal hanya dicatat. */
export async function hapusBrosur(path: string | null | undefined): Promise<void> {
  if (!path) return;
  const { error } = await supabaseServer.storage.from(BUCKET_BROSUR).remove([path]);
  if (error) console.error("[campaign/brosur] hapus berkas lama gagal:", path, error);
}
