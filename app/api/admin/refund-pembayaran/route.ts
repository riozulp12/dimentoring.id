import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdminAktif, SESSION_COOKIE_NAME } from "@/lib/admin/enrollmentManual";
import { CATATAN_ADMIN_MAKS, PESAN_REFUND_ADMIN } from "@/lib/shared/refund";

/**
 * POST /api/admin/refund-pembayaran { aksi, ... } — antrean refund & anomali pembayaran (db/add_latihan_3b1.sql).
 * Aksi: putuskan (setujui/tolak), selesai (tandai transfer selesai), anomali_selesai.
 * Peran Admin diperiksa di server dari database (requireAdminAktif) DAN di setiap fungsi SQL (latihan_admin_sah).
 * Aplikasi TIDAK mentransfer uang: Mayar tidak punya fitur refund, Admin mentransfer manual di luar aplikasi.
 */
const POLA_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v: unknown): v is string => typeof v === "string" && POLA_ID.test(v);
const JENIS_SAH = ["kesalahan_kami", "lainnya"] as const;
const GAGAL = "Gagal menyimpan. Coba lagi nanti.";
/** Keadaan sudah sesuai permintaan (klik ganda): dianggap berhasil. */
const BERHASIL = ["ok", "sudah_disetujui", "sudah_ditolak", "sudah_selesai"];

const galat = (error: string, status: number) => NextResponse.json({ success: false, error }, { status });

async function jalankan(nama: string, args: Record<string, unknown>) {
  const { data, error } = await supabaseServer.rpc(nama, args);
  const hasil = (data ?? null) as { status?: string; hasil?: string; eksekusi_manual_diperlukan?: boolean; akses_dicabut?: number } | null;
  const status = hasil?.status ?? "";
  if (!error && BERHASIL.includes(status)) {
    return NextResponse.json({
      success: true,
      status,
      ...(hasil?.hasil ? { hasil: hasil.hasil } : {}),
      ...(hasil?.eksekusi_manual_diperlukan ? { eksekusiManualDiperlukan: true } : {}),
    });
  }
  const baku = error ? undefined : PESAN_REFUND_ADMIN[status];
  if (baku) return galat(baku[0], baku[1]);
  console.error(`[admin/refund-pembayaran] ${nama} gagal:`, error ? `kode ${error.code ?? "?"}` : status || "respons kosong");
  return galat(GAGAL, 500);
}

function teksOpsional(v: unknown): string | null | "tidak_valid" {
  if (v === undefined || v === null) return null;
  if (typeof v !== "string") return "tidak_valid";
  const t = v.trim();
  return t.length > CATATAN_ADMIN_MAKS ? "tidak_valid" : t || null;
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminAktif(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!auth.ok) return galat(auth.error, auth.status);
  const p_oleh = auth.adminId;

  let body: Record<string, unknown>;
  try {
    const mentah = await request.json();
    if (typeof mentah !== "object" || mentah === null || Array.isArray(mentah)) return galat("Isian tidak valid.", 400);
    body = mentah as Record<string, unknown>;
  } catch {
    return galat("Body request harus JSON yang valid.", 400);
  }

  const catatan = teksOpsional(body.catatan);
  if (catatan === "tidak_valid") return galat(`Catatan paling banyak ${CATATAN_ADMIN_MAKS} karakter.`, 400);

  if (body.aksi === "putuskan") {
    if (!isId(body.permintaanId) || typeof body.setujui !== "boolean") return galat("Isian tidak valid.", 400);
    if (!body.setujui) {
      if (!catatan) return galat(PESAN_REFUND_ADMIN.alasan_wajib[0], 400);
      return jalankan("refund_putuskan", {
        p_permintaan_id: body.permintaanId,
        p_oleh,
        p_setujui: false,
        p_jenis: null,
        p_jumlah_dana: null,
        p_catatan: catatan,
      });
    }
    const jumlah = body.jumlahDana;
    if (!(JENIS_SAH as readonly unknown[]).includes(body.jenis)) return galat("Pilih jenis refund.", 400);
    if (typeof jumlah !== "number" || !Number.isFinite(jumlah) || Math.round(jumlah * 100) / 100 < 1 || jumlah > 1_000_000_000) {
      return galat(PESAN_REFUND_ADMIN.jumlah_tidak_valid[0], 400);
    }
    return jalankan("refund_putuskan", {
      p_permintaan_id: body.permintaanId,
      p_oleh,
      p_setujui: true,
      p_jenis: body.jenis,
      p_jumlah_dana: jumlah,
      p_catatan: catatan,
    });
  }

  if (body.aksi === "selesai") {
    if (!isId(body.permintaanId)) return galat("Isian tidak valid.", 400);
    return jalankan("refund_tandai_selesai", { p_permintaan_id: body.permintaanId, p_oleh, p_catatan: catatan });
  }

  if (body.aksi === "anomali_selesai") {
    if (!isId(body.anomaliId)) return galat("Isian tidak valid.", 400);
    return jalankan("pembayaran_anomali_selesai", { p_anomali_id: body.anomaliId, p_oleh, p_catatan: catatan });
  }

  return galat("Aksi tidak dikenal.", 400);
}
