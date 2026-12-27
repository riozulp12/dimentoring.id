import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdminAktif, SESSION_COOKIE_NAME } from "@/lib/admin/enrollmentManual";
import { normalisasiNamaProdi } from "@/lib/shared/kelompokProdi/normalisasi";

const jawab = (isi: Record<string, unknown>, status = 200) =>
  NextResponse.json(isi, { status, headers: { "Cache-Control": "no-store" } });
const galat = (error: string, status: number) => jawab({ success: false, error }, status);

const namaSah = (v: unknown): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= 255 && normalisasiNamaProdi(v) === v;

/**
 * POST /api/admin/pemetaan-prodi
 * { aksi: "simpan", namaNormal, kelompokId: 1..59 | null }  null = tanpa kelompok
 * { aksi: "setujui", namaNormal: string[] }                 status otomatis -> manual, kelompok tetap
 */
export async function POST(request: NextRequest) {
  const auth = await requireAdminAktif(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!auth.ok) return galat(auth.error, auth.status);

  let body: Record<string, unknown>;
  try {
    body = ((await request.json()) ?? {}) as Record<string, unknown>;
  } catch {
    return galat("Body request harus JSON yang valid.", 400);
  }
  const jejak = { diperbarui_oleh: auth.adminId, diperbarui_pada: new Date().toISOString() };

  if (body.aksi === "simpan") {
    const { namaNormal, kelompokId } = body;
    const sah =
      kelompokId === null || (typeof kelompokId === "number" && Number.isInteger(kelompokId) && kelompokId >= 1 && kelompokId <= 59);
    if (!namaSah(namaNormal) || !sah) return galat("Isian tidak valid.", 400);
    const status = kelompokId === null ? "tanpa_kelompok" : "manual";
    const { error } = await supabaseServer
      .from("pemetaan_prodi_kelompok")
      .upsert({ nama_normal: namaNormal, kelompok_id: kelompokId, status, ...jejak }, { onConflict: "nama_normal" });
    if (error) {
      console.error("[admin/pemetaan-prodi] simpan gagal:", error);
      return galat("Gagal menyimpan. Coba lagi nanti.", 500);
    }
    return jawab({ success: true, status });
  }

  if (body.aksi === "setujui") {
    const daftar = body.namaNormal;
    if (!Array.isArray(daftar) || daftar.length === 0 || daftar.length > 100 || !daftar.every(namaSah)) {
      return galat("Isian tidak valid.", 400);
    }
    const { data, error } = await supabaseServer
      .from("pemetaan_prodi_kelompok")
      .update({ status: "manual", ...jejak })
      .in("nama_normal", daftar)
      .eq("status", "otomatis")
      .select("nama_normal");
    if (error) {
      console.error("[admin/pemetaan-prodi] setujui gagal:", error);
      return galat("Gagal menyimpan. Coba lagi nanti.", 500);
    }
    return jawab({ success: true, disetujui: ((data ?? []) as { nama_normal: string }[]).map((d) => d.nama_normal) });
  }

  return galat("Aksi tidak dikenal.", 400);
}
