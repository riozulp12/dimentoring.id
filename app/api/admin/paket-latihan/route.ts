import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdminAktif, SESSION_COOKIE_NAME } from "@/lib/admin/enrollmentManual";
import { KOLOM_PRODUK, keProduk, type BarisProduk } from "@/lib/admin/paketLatihan";
import { akhirTanggalWib, cekPenjagaHarga, PESAN_PENJAGA_HARGA, periksaIsian, tanggalSah } from "@/lib/shared/latihan/paket";

/**
 * POST /api/admin/paket-latihan { aksi, ... } — semua perubahan Paket Latihan lewat RPC
 * (db/add_latihan_akses.sql), yang mencatat log_paket_latihan dalam transaksi yang sama.
 */
const POLA_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v: unknown): v is string => typeof v === "string" && POLA_ID.test(v);

const galat = (error: string, status: number) => NextResponse.json({ success: false, error }, { status });
const GAGAL = "Gagal menyimpan. Coba lagi nanti.";

const PESAN_STATUS: Record<string, [string, number]> = {
  bukan_admin: ["Cuma Admin yang bisa melakukan ini.", 403],
  harga_melanggar: [PESAN_PENJAGA_HARGA, 409],
  bentrok: ["Sudah ada produk aktif untuk cakupan dan tingkat ini.", 409],
  input_tidak_valid: ["Isian tidak valid.", 400],
  tidak_ditemukan: ["Data tidak ditemukan.", 404],
  alasan_wajib: ["Alasan wajib diisi.", 400],
  berakhir_lampau: ["Tanggal berakhir harus di masa depan.", 400],
  bukan_siswa: ["Akun itu bukan siswa aktif.", 400],
};
/** Keadaan sudah sesuai permintaan: dianggap berhasil. */
const BERHASIL = ["ok", "tidak_berubah", "sudah_ada", "sudah_dicabut"];

async function jalankan(nama: string, args: Record<string, unknown>) {
  const { data, error } = await supabaseServer.rpc(nama, args);
  const status = (data as { status?: string } | null)?.status ?? "";
  if (!error && BERHASIL.includes(status)) return NextResponse.json({ success: true, status });
  const pesan = error ? undefined : PESAN_STATUS[status];
  if (pesan) return galat(...pesan);
  console.error(`[admin/paket-latihan] ${nama} gagal:`, error ?? data);
  return galat(GAGAL, 500);
}

function gagalBaca(error: unknown) {
  console.error("[admin/paket-latihan] baca produk gagal:", error);
  return galat(GAGAL, 500);
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminAktif(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!auth.ok) return galat(auth.error, auth.status);
  const p_admin_id = auth.adminId;

  let body: Record<string, unknown>;
  try {
    body = ((await request.json()) ?? {}) as Record<string, unknown>;
  } catch {
    return galat("Body request harus JSON yang valid.", 400);
  }

  if (body.aksi === "penjualan") {
    if (typeof body.aktif !== "boolean") return galat("Isian tidak valid.", 400);
    return jalankan("latihan_simpan_penjualan", { p_admin_id, p_aktif: body.aktif });
  }

  if (body.aksi === "jumlah_soal") {
    const { subtesId, jumlah } = body;
    const sah = jumlah === null || (Number.isInteger(jumlah) && (jumlah as number) >= 1 && (jumlah as number) <= 50);
    if (!isId(subtesId) || !sah) return galat("Jumlah soal diisi 1 sampai 50.", 400);
    return jalankan("latihan_simpan_jumlah_soal", { p_admin_id, p_subtes_id: subtesId, p_jumlah: jumlah });
  }

  if (body.aksi === "simpan_produk") {
    const isian = periksaIsian(body);
    if ("pesan" in isian) return galat(isian.pesan, 400);
    if (!isId(body.produkId)) return galat("Produk tidak valid.", 400);
    const { data, error } = await supabaseServer.from("paket_latihan_produk").select(KOLOM_PRODUK);
    if (error) return gagalBaca(error);
    const semua = ((data ?? []) as unknown as BarisProduk[]).map(keProduk);
    if (!semua.some((p) => p.id === body.produkId)) return galat("Produk tidak ditemukan.", 404);
    const d = isian.data;
    const melanggar = cekPenjagaHarga(semua.map((p) => (p.id === body.produkId ? { ...p, ...d } : p)));
    if (melanggar) return galat(melanggar, 409);
    return jalankan("latihan_simpan_produk", {
      p_admin_id,
      p_produk_id: body.produkId,
      p_data: {
        harga_normal: d.hargaNormal,
        harga_diskon: d.hargaDiskon,
        berlaku_sampai: d.berlakuSampai,
        dijual_sampai: d.dijualSampai,
        durasi_minimum_hari: d.durasiMinimumHari,
        aktif: d.aktif,
      },
    });
  }

  const alasan = typeof body.alasan === "string" ? body.alasan.trim().slice(0, 500) : "";

  if (body.aksi === "beri_akses") {
    const { userId, produkId, berakhir } = body;
    if (!isId(userId)) return galat("Pilih siswanya dulu.", 400);
    if (!isId(produkId)) return galat("Pilih produknya dulu.", 400);
    if (!tanggalSah(berakhir)) return galat("Isi tanggal berakhir.", 400);
    if (!alasan) return galat("Alasan wajib diisi.", 400);
    const { data, error } = await supabaseServer
      .from("paket_latihan_produk")
      .select("subtes_id, tingkat")
      .eq("id", produkId)
      .maybeSingle();
    if (error) return gagalBaca(error);
    const produk = data as { subtes_id: string | null; tingkat: string } | null;
    if (!produk) return galat("Produk tidak ditemukan.", 404);
    return jalankan("latihan_beri_akses_admin", {
      p_admin_id,
      p_user_id: userId,
      p_subtes_id: produk.subtes_id,
      p_tingkat: produk.tingkat,
      p_berakhir_pada: akhirTanggalWib(berakhir),
      p_alasan: alasan,
      p_produk_id: produkId,
    });
  }

  if (body.aksi === "cabut_akses") {
    if (!isId(body.aksesId)) return galat("Akses tidak valid.", 400);
    if (!alasan) return galat("Alasan wajib diisi.", 400);
    return jalankan("latihan_cabut_akses", { p_admin_id, p_akses_id: body.aksesId, p_alasan: alasan });
  }

  return galat("Aksi tidak dikenal.", 400);
}
