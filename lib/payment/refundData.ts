import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import type {
  AnomaliItem,
  JenisItemRefund,
  JenisRefund,
  PembayaranSiswaItem,
  PermintaanRefundItem,
  StatusRefund,
} from "@/lib/shared/refund";

/**
 * Pembacaan data refund & anomali (db/add_latihan_3b1.sql). Hanya baca; semua perubahan lewat RPC.
 * Galat baca = null supaya halaman bisa menampilkan pesan, bukan menampilkan daftar kosong yang menyesatkan.
 */

type Row = Record<string, unknown>;
const KOLOM_PAKET = "nama";

async function namaKelas(ids: string[]): Promise<Map<string, string> | null> {
  const unik = Array.from(new Set(ids));
  if (unik.length === 0) return new Map();
  const { data, error } = await supabaseServer.from("kelas").select("id, nama").in("id", unik);
  if (error) return null;
  return new Map(((data ?? []) as Row[]).map((k) => [k.id as string, k.nama as string]));
}

function namaDariSnapshot(snapshot: unknown): string {
  if (snapshot && typeof snapshot === "object" && !Array.isArray(snapshot)) {
    // nama_paket = kunci snapshot dari latihan_siapkan_tagihan (PR 3b-2); "nama" = cadangan untuk snapshot lama.
    for (const kunci of ["nama_paket", KOLOM_PAKET]) {
      const nama = (snapshot as Record<string, unknown>)[kunci];
      if (typeof nama === "string" && nama.trim()) return nama.trim();
    }
  }
  return "Paket Latihan";
}

function namaItem(p: Row, kelas: Map<string, string>): string {
  if (p.item_type === "kelas") return kelas.get(p.item_id as string) ?? "Kelas";
  return namaDariSnapshot(p.item_snapshot);
}

/** Pembayaran siswa yang sudah lunas (atau sudah di-refund) beserta status permintaan refund terakhirnya. */
export async function getPembayaranSiswa(userId: string): Promise<PembayaranSiswaItem[] | null> {
  const { data, error } = await supabaseServer
    .from("payments")
    .select("id, order_id, item_type, item_id, jumlah, status, tanggal_lunas, dibuat_pada, item_snapshot")
    .eq("user_id", userId)
    .in("status", ["berhasil", "refunded"])
    .in("item_type", ["kelas", "paket_latihan"])
    .order("dibuat_pada", { ascending: false })
    .limit(50);
  if (error) {
    console.error("[refund] baca pembayaran siswa gagal:", error.message);
    return null;
  }
  const payments = (data ?? []) as Row[];
  if (payments.length === 0) return [];

  const { data: reqs, error: reqError } = await supabaseServer
    .from("permintaan_refund")
    .select("payment_id, status, alasan_admin, dibuat_pada")
    .eq("user_id", userId)
    .order("dibuat_pada", { ascending: false });
  if (reqError) {
    console.error("[refund] baca permintaan refund siswa gagal:", reqError.message);
    return null;
  }
  const terakhir = new Map<string, Row>();
  for (const r of (reqs ?? []) as Row[]) if (!terakhir.has(r.payment_id as string)) terakhir.set(r.payment_id as string, r);

  const kelas = await namaKelas(payments.filter((p) => p.item_type === "kelas").map((p) => p.item_id as string));
  if (!kelas) return null;

  return payments.map((p) => {
    const r = terakhir.get(p.id as string);
    return {
      paymentId: p.id as string,
      orderId: (p.order_id as string | null) ?? "",
      itemType: p.item_type as string,
      namaItem: namaItem(p, kelas),
      jumlah: Number(p.jumlah),
      status: p.status as "berhasil" | "refunded",
      tanggal: ((p.tanggal_lunas as string | null) ?? (p.dibuat_pada as string)) as string,
      refund: r ? { status: r.status as StatusRefund, alasanAdmin: (r.alasan_admin as string | null) ?? null } : null,
    };
  });
}

/** Antrean refund untuk Admin: yang belum selesai di atas, riwayat (ditolak/selesai) di bawah. */
export async function getAntreanRefund(): Promise<PermintaanRefundItem[] | null> {
  const { data, error } = await supabaseServer
    .from("permintaan_refund")
    .select(
      "id, payment_id, user_id, item_type, alasan_siswa, status, jenis_refund, jumlah_dana, alasan_admin, eksekusi_manual_diperlukan, transfer_catatan, dibuat_pada",
    )
    .order("dibuat_pada", { ascending: false })
    .limit(200);
  if (error) {
    console.error("[refund] baca antrean refund gagal:", error.message);
    return null;
  }
  const reqs = (data ?? []) as Row[];
  if (reqs.length === 0) return [];

  const { data: pays, error: payError } = await supabaseServer
    .from("payments")
    .select("id, order_id, item_type, item_id, jumlah, item_snapshot")
    .in("id", Array.from(new Set(reqs.map((r) => r.payment_id as string))));
  const { data: users, error: userError } = await supabaseServer
    .from("users")
    .select("id, nama")
    .in("id", Array.from(new Set(reqs.map((r) => r.user_id as string))));
  if (payError || userError) {
    console.error("[refund] baca data pendukung antrean gagal:", (payError ?? userError)?.message);
    return null;
  }
  const payMap = new Map(((pays ?? []) as Row[]).map((p) => [p.id as string, p]));
  const userMap = new Map(((users ?? []) as Row[]).map((u) => [u.id as string, (u.nama as string | null) ?? ""]));
  const kelas = await namaKelas(
    ((pays ?? []) as Row[]).filter((p) => p.item_type === "kelas").map((p) => p.item_id as string),
  );
  if (!kelas) return null;

  const urutan: Record<string, number> = { diajukan: 0, disetujui: 1, ditolak: 2, selesai: 2 };
  const hasil = reqs.map((r): PermintaanRefundItem => {
    const p = payMap.get(r.payment_id as string) ?? {};
    return {
      id: r.id as string,
      paymentId: r.payment_id as string,
      orderId: ((p.order_id as string | null) ?? "") as string,
      itemType: r.item_type as JenisItemRefund,
      namaItem: namaItem({ item_type: r.item_type, item_id: p.item_id, item_snapshot: p.item_snapshot }, kelas),
      namaSiswa: userMap.get(r.user_id as string) || "(akun dihapus)",
      jumlahBayar: Number(p.jumlah ?? 0),
      alasanSiswa: r.alasan_siswa as string,
      status: r.status as StatusRefund,
      jenisRefund: (r.jenis_refund as JenisRefund | null) ?? null,
      jumlahDana: r.jumlah_dana === null || r.jumlah_dana === undefined ? null : Number(r.jumlah_dana),
      alasanAdmin: (r.alasan_admin as string | null) ?? null,
      eksekusiManualDiperlukan: r.eksekusi_manual_diperlukan === true,
      transferCatatan: (r.transfer_catatan as string | null) ?? null,
      dibuatPada: r.dibuat_pada as string,
    };
  });
  // Urut stabil: belum selesai dulu, lalu riwayat; di dalamnya yang terbaru lebih dulu (urutan asal dipertahankan).
  return hasil
    .map((h, i) => ({ h, i }))
    .sort((a, b) => urutan[a.h.status] - urutan[b.h.status] || a.i - b.i)
    .map(({ h }) => h);
}

/** Anomali pembayaran: yang terbuka dulu, lalu yang sudah selesai. */
export async function getAnomaliPembayaran(): Promise<AnomaliItem[] | null> {
  const { data, error } = await supabaseServer
    .from("pembayaran_anomali")
    .select("id, payment_id, jenis, catatan, dibuat_pada, selesai_pada, catatan_selesai")
    .order("dibuat_pada", { ascending: false })
    .limit(200);
  if (error) {
    console.error("[anomali] baca anomali pembayaran gagal:", error.message);
    return null;
  }
  const rows = (data ?? []) as Row[];
  if (rows.length === 0) return [];
  const { data: pays, error: payError } = await supabaseServer
    .from("payments")
    .select("id, order_id")
    .in("id", Array.from(new Set(rows.map((r) => r.payment_id as string))));
  if (payError) {
    console.error("[anomali] baca pembayaran anomali gagal:", payError.message);
    return null;
  }
  const order = new Map(((pays ?? []) as Row[]).map((p) => [p.id as string, (p.order_id as string | null) ?? ""]));
  const hasil = rows.map(
    (r): AnomaliItem => ({
      id: r.id as string,
      paymentId: r.payment_id as string,
      orderId: order.get(r.payment_id as string) ?? "",
      jenis: r.jenis as string,
      catatan: (r.catatan as string | null) ?? null,
      dibuatPada: r.dibuat_pada as string,
      selesaiPada: (r.selesai_pada as string | null) ?? null,
      catatanSelesai: (r.catatan_selesai as string | null) ?? null,
    }),
  );
  return hasil
    .map((h, i) => ({ h, i }))
    .sort((a, b) => Number(a.h.selesaiPada !== null) - Number(b.h.selesaiPada !== null) || a.i - b.i)
    .map(({ h }) => h);
}
