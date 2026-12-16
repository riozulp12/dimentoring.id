import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { bacaBody, tolakLintasSitus } from "@/lib/latihan/http";
import { getPaymentProvider } from "@/lib/payment/provider";
import { MayarError, MayarMetodeDitolakError } from "@/lib/payment/mayar";
import { computeExpiredAt } from "@/lib/payment/mayarLogic";
import {
  PESAN_GAGAL_MAYAR,
  PESAN_PERSETUJUAN_DIPERLUKAN,
  PESAN_MAYAR_TERLALU_CEPAT,
  PESAN_METODE_DITOLAK,
  PESAN_TAGIHAN_SEDANG_DIBUAT,
  deskripsiTagihanPaket,
  namaPelangganMayar,
  adalahStatusKode,
  pesanStatusTagihan,
  pilihMetodeBayar,
  statusUntukKlien,
} from "@/lib/payment/latihanTagihan";
import { VERSI_PERSETUJUAN_PAKET_LATIHAN } from "@/lib/shared/latihan/persetujuan";
import { basisUrlTautan } from "@/lib/shared/basisUrlTautan";
import { cekRateLimit } from "@/lib/shared/rateLimit";

/**
 * Buat tagihan Paket Latihan (PR 3b-2), terpisah dari checkout kelas. SEMUA keputusan (penjualan aktif, produk, harga, promo, anti-ganda,
 * batas tagihan) diambil di SQL (latihan_siapkan_tagihan) dalam satu transaksi; route ini hanya meneruskan produk_id + kode_promo dan
 * memanggil Mayar dengan jumlah DARI SQL. Angka harga/jumlah dari klien tidak dibaca sama sekali. Status 'berhasil' hanya dari webhook.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BATAS_TAGIHAN_PER_JAM = 15;
const HEADER = { "Cache-Control": "private, no-store" };

function gagal(error: string, status: number, isi: Record<string, unknown> = {}) {
  return NextResponse.json({ success: false, error, ...isi }, { status, headers: HEADER });
}

/** Tagihan sudah dibuat tetapi Mayar gagal/menolak: tandai gagal supaya tidak menghalangi percobaan berikutnya. */
async function gagalkan(paymentId: string, alasan: string): Promise<void> {
  const { data, error } = await supabaseServer.rpc("latihan_gagalkan_tagihan", { p_payment_id: paymentId, p_alasan: alasan });
  if (error) console.error("[payment/latihan/create] gagalkan tagihan gagal (kode " + (error.code ?? "?") + ").");
  else if (data?.status === "tidak_diubah") console.error("[payment/latihan/create] tagihan tidak bisa digagalkan: sudah " + data.status_pembayaran + ".");
}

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
  // Persetujuan produk digital wajib dan dicatat (versi teks + waktu server) di snapshot tagihan. Hanya boolean true yang berlaku.
  if (body.setuju_ketentuan !== true) return gagal(PESAN_PERSETUJUAN_DIPERLUKAN, 400, { status: "persetujuan_diperlukan" });
  const kodeMentah = body.kode_promo;
  if (kodeMentah !== undefined && kodeMentah !== null && (typeof kodeMentah !== "string" || kodeMentah.length > 50)) {
    return gagal("Kode promo tidak valid.", 400);
  }
  const kode = typeof kodeMentah === "string" ? kodeMentah.trim() : "";

  const rate = await cekRateLimit([{ kunci: `tagihan-paket:${session.userId}`, batas: BATAS_TAGIHAN_PER_JAM }]);
  if (rate === "gagal") return gagal("Gagal memproses. Coba lagi nanti.", 500);
  if (!rate) return gagal("Terlalu banyak percobaan. Coba lagi dalam satu jam.", 429);

  const { data: user, error: userError } = await supabaseServer.from("users").select("nama, email").eq("id", session.userId).maybeSingle();
  if (userError || !user) {
    console.error("[payment/latihan/create] baca akun gagal (kode " + (userError?.code ?? "tidak ada") + ").");
    return gagal("Gagal memuat data akun. Coba lagi nanti.", 500);
  }

  // Peran admin diperiksa ULANG di SQL (latihan_admin_sah); parameter ini hanya niat dari sesi.
  const { data: hasil, error: rpcError } = await supabaseServer.rpc("latihan_siapkan_tagihan", {
    p_user_id: session.userId,
    p_produk_id: produkId,
    p_kode_promo: kode || null,
    p_admin_uji: session.role === "admin",
    p_persetujuan_versi: VERSI_PERSETUJUAN_PAKET_LATIHAN,
  });
  if (rpcError || !hasil || typeof hasil !== "object") {
    console.error("[payment/latihan/create] siapkan tagihan gagal (kode " + (rpcError?.code ?? "tanpa hasil") + ").");
    return gagal(pesanStatusTagihan(null).pesan, 500);
  }

  const status = (hasil as { status?: string }).status;

  if (status === "tagihan_menunggu") {
    const lama = hasil as { tautan_bayar?: string | null; order_id?: string; jumlah?: number; kode_diabaikan?: boolean };
    if (lama.tautan_bayar) {
      return NextResponse.json(
        {
          success: true,
          payment_url: lama.tautan_bayar,
          order_id: lama.order_id,
          tagihan_lama: true,
          jumlah_lama: Number(lama.jumlah),
          kode_diabaikan: lama.kode_diabaikan === true,
        },
        { headers: HEADER },
      );
    }
    return gagal(PESAN_TAGIHAN_SEDANG_DIBUAT, 409, { status });
  }

  if (status !== "ok") {
    if (adalahStatusKode(status)) console.warn("[payment/latihan/create] kode tidak bisa dipakai: " + status);
    const { pesan, http } = pesanStatusTagihan(status);
    const info = hasil as { maksimum?: number; harga_minimum?: number };
    return gagal(pesan, http, { status: statusUntukKlien(status), ...(info.maksimum ? { maksimum: info.maksimum } : {}), ...(info.harga_minimum ? { harga_minimum: info.harga_minimum } : {}) });
  }

  const tagihan = hasil as {
    payment_id: string;
    order_id: string;
    jumlah: number;
    batasi_metode_murah?: boolean;
    ambang_metode_murah?: number;
    ringkasan?: { nama_paket?: string };
  };
  const namaPaket = tagihan.ringkasan?.nama_paket ?? "Paket Latihan";

  // Whitelist metode HANYA bila bendera Admin hidup DAN jumlah < ambang (angka dari SQL); selain itu tanpa field paymentMethod.
  const metode = pilihMetodeBayar({
    jumlah: tagihan.jumlah,
    ambang: Number(tagihan.ambang_metode_murah),
    batasi: tagihan.batasi_metode_murah === true,
  });

  const provider = getPaymentProvider();
  let gateway;
  try {
    gateway = await provider.createPayment({
      orderId: tagihan.order_id,
      amount: tagihan.jumlah,
      title: namaPaket,
      customerName: namaPelangganMayar(user.nama, user.email),
      email: (user.email as string | null) ?? null,
      paymentMethods: metode,
      description: deskripsiTagihanPaket(namaPaket, tagihan.order_id),
      redirectUrl: `${basisUrlTautan()}/payment-status/${tagihan.order_id}`,
      expiredAt: computeExpiredAt(new Date()),
    });
  } catch (gatewayError) {
    console.error(`[payment/latihan/create] ${provider.name} createPayment gagal:`, (gatewayError as Error).message);
    if (gatewayError instanceof MayarMetodeDitolakError) {
      // Tidak pernah diulang tanpa pembatasan: tagihan dibatalkan dan Admin yang memutuskan.
      await gagalkan(tagihan.payment_id, "metode_ditolak");
      return gagal(PESAN_METODE_DITOLAK, 502, { status: "metode_ditolak" });
    }
    await gagalkan(tagihan.payment_id, "gateway_gagal");
    if (gatewayError instanceof MayarError && gatewayError.httpStatus === 429) return gagal(PESAN_MAYAR_TERLALU_CEPAT, 429);
    return gagal(PESAN_GAGAL_MAYAR, 502);
  }

  const { data: catat, error: catatError } = await supabaseServer.rpc("latihan_catat_tagihan_gateway", {
    p_payment_id: tagihan.payment_id,
    p_gateway_reference: gateway.gatewayReference,
    p_tautan: gateway.paymentUrl,
  });
  const catatStatus = (catat as { status?: string } | null)?.status;
  if (catatError || (catatStatus !== "ok" && catatStatus !== "sudah_dicatat")) {
    // Tautan tidak pernah sampai ke siswa, jadi tagihan ditutup (payment request di Mayar dibiarkan kedaluwarsa sendiri).
    console.error("[payment/latihan/create] catat tautan gagal (" + (catatError?.code ?? catatStatus ?? "tanpa hasil") + ").");
    await gagalkan(tagihan.payment_id, "catat_gateway_gagal");
    return gagal(PESAN_GAGAL_MAYAR, 502);
  }

  return NextResponse.json({ success: true, payment_url: gateway.paymentUrl, order_id: tagihan.order_id }, { headers: HEADER });
}
