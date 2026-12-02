import "server-only";
import { createHmac } from "node:crypto";
import type { NextRequest } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

/**
 * ambilIp & hashIp dipakai POST /api/leads dan /api/latihan/*; IP hanya disimpan
 * sebagai HMAC. cekRateLimit (tabel lead_rate_limit, cek lalu catat) khusus
 * /api/leads — latihan memakai RPC atomik latihan_batas_laju.
 */
const JENDELA_MS = 60 * 60 * 1000;
const SIMPAN_MS = 24 * 60 * 60 * 1000;

/**
 * IP klien. Header yang DIPASANG platform (Vercel: x-vercel-forwarded-for, x-real-ip)
 * didahulukan karena klien tidak bisa memalsukannya; entri pertama x-forwarded-for
 * bisa diisi klien sendiri, jadi hanya dipakai bila header platform tidak ada.
 */
export function ambilIp(request: Pick<NextRequest, "headers">): string | null {
  const platform =
    request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip")?.trim();
  if (platform) return platform;
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || null;
}

export function hashIp(ip: string): string {
  return createHmac("sha256", process.env.SESSION_SECRET ?? "dm-leads").update(ip).digest("hex");
}

/** Catat percobaan ini, lalu cek apakah melewati batas. true = boleh lanjut. */
export async function cekRateLimit(kunci: { kunci: string; batas: number }[]): Promise<boolean | "gagal"> {
  const sejak = new Date(Date.now() - JENDELA_MS).toISOString();
  for (const { kunci: k, batas } of kunci) {
    const { count, error } = await supabaseServer
      .from("lead_rate_limit")
      .select("id", { count: "exact", head: true })
      .eq("kunci", k)
      .gt("created_at", sejak);
    if (error) {
      console.error("[rate-limit] hitung gagal:", error);
      return "gagal";
    }
    if ((count ?? 0) >= batas) return false;
  }

  const { error: insertError } = await supabaseServer
    .from("lead_rate_limit")
    .insert(kunci.map(({ kunci: k }) => ({ kunci: k })));
  if (insertError) {
    console.error("[rate-limit] catat gagal:", insertError);
    return "gagal";
  }

  // Bersihkan catatan lama; gagal di sini tidak menggagalkan request.
  const batasSimpan = new Date(Date.now() - SIMPAN_MS).toISOString();
  const { error: hapusError } = await supabaseServer.from("lead_rate_limit").delete().lt("created_at", batasSimpan);
  if (hapusError) console.error("[rate-limit] bersihkan gagal:", hapusError);

  return true;
}
