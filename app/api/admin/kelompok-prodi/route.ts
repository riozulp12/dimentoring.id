import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdminAktif, SESSION_COOKIE_NAME } from "@/lib/admin/enrollmentManual";

const jawab = (isi: Record<string, unknown>, status = 200) =>
  NextResponse.json(isi, { status, headers: { "Cache-Control": "no-store" } });
const galat = (error: string, status: number) => jawab({ success: false, error }, status);

/** POST /api/admin/kelompok-prodi { id: 1..59, diverifikasi: boolean } */
export async function POST(request: NextRequest) {
  const auth = await requireAdminAktif(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!auth.ok) return galat(auth.error, auth.status);

  let body: Record<string, unknown>;
  try {
    body = ((await request.json()) ?? {}) as Record<string, unknown>;
  } catch {
    return galat("Body request harus JSON yang valid.", 400);
  }
  const { id, diverifikasi } = body;
  if (typeof id !== "number" || !Number.isInteger(id) || id < 1 || id > 59 || typeof diverifikasi !== "boolean") {
    return galat("Isian tidak valid.", 400);
  }
  const { data, error } = await supabaseServer
    .from("ref_kelompok_prodi")
    .update({ diverifikasi_manusia: diverifikasi })
    .eq("id", id)
    .select("id");
  if (error) {
    console.error("[admin/kelompok-prodi] simpan gagal:", error);
    return galat("Gagal menyimpan. Coba lagi nanti.", 500);
  }
  if (!data?.length) return galat("Data tidak ditemukan.", 404);
  return jawab({ success: true });
}
