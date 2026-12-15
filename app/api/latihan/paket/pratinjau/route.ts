import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { bacaBody, tolakLintasSitus } from "@/lib/latihan/http";
import { adalahStatusKode, pesanStatusTagihan, statusUntukKlien } from "@/lib/payment/latihanTagihan";
import { ambilIp, cekRateLimit, hashIp } from "@/lib/shared/rateLimit";

/**
 * Pratinjau harga + kode promo Paket Latihan sebelum bayar. Hanya MEMBACA (latihan_hitung_harga di SQL: perhitungan yang sama dengan
 * penagihan) sehingga angka di dialog = angka yang ditagih. Tidak membuat tagihan dan tidak memakai kuota promo.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BATAS_PRATINJAU_PER_JAM = 60;
/** Per IP (HMAC): satu jaringan/pelaku tidak bisa menebak kode lewat banyak akun. Lebih longgar dari per akun karena IP bisa dipakai bersama (sekolah). */
const BATAS_PRATINJAU_PER_IP_JAM = 120;
const HEADER = { "Cache-Control": "private, no-store" };

const gagal = (error: string, status: number, isi: Record<string, unknown> = {}) =>
  NextResponse.json({ success: false, error, ...isi }, { status, headers: HEADER });

export async function POST(request: NextRequest) {
  const ditolak = tolakLintasSitus(request);
  if (ditolak) return ditolak;
  const session = await bacaSesi(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return gagal("Belum login.", 401);
  if (session.role !== "student" && session.role !== "admin") return gagal("Hanya siswa yang bisa membeli Paket Latihan.", 403);

  const body = await bacaBody(request);
  if (body === "terlalu_besar") return gagal("Kiriman terlalu besar.", 413);
  if (!body) return gagal("Body request harus JSON yang valid.", 400);
  const produkId = body.produk_id;
  if (typeof produkId !== "string" || !UUID_RE.test(produkId)) return gagal("Paket tidak valid.", 400);
  const kode = body.kode_promo;
  if (kode !== undefined && kode !== null && (typeof kode !== "string" || kode.length > 50)) return gagal("Kode promo tidak valid.", 400);

  const ip = ambilIp(request);
  const rate = await cekRateLimit([
    { kunci: `pratinjau-paket:${session.userId}`, batas: BATAS_PRATINJAU_PER_JAM },
    ...(ip ? [{ kunci: `pratinjau-paket-ip:${hashIp(ip)}`, batas: BATAS_PRATINJAU_PER_IP_JAM }] : []),
  ]);
  if (rate === "gagal") return gagal("Gagal memproses. Coba lagi nanti.", 500);
  if (!rate) return gagal("Terlalu banyak percobaan. Coba lagi nanti.", 429);

  const { data, error } = await supabaseServer.rpc("latihan_hitung_harga", {
    p_produk_id: produkId,
    p_kode_promo: typeof kode === "string" && kode.trim() ? kode.trim() : null,
  });
  if (error || !data || typeof data !== "object") {
    console.error("[latihan/paket/pratinjau] hitung harga gagal (kode " + (error?.code ?? "tanpa hasil") + ").");
    return gagal(pesanStatusTagihan(null).pesan, 500);
  }
  const h = data as { status?: string; harga_sebelum_diskon?: number; diskon?: number; harga_akhir?: number; kode?: string | null };
  if (h.status !== "ok") {
    // Rincian sebab hanya di log server; klien menerima pesan dan status yang sama untuk semua sebab kode gagal.
    if (adalahStatusKode(h.status)) console.warn("[latihan/paket/pratinjau] kode tidak bisa dipakai: " + h.status);
    const { pesan, http } = pesanStatusTagihan(h.status);
    return gagal(pesan, http, { status: statusUntukKlien(h.status) });
  }
  return NextResponse.json(
    { success: true, harga_sebelum_diskon: h.harga_sebelum_diskon, diskon: h.diskon ?? 0, harga_akhir: h.harga_akhir, kode: h.kode ?? null },
    { headers: HEADER },
  );
}
