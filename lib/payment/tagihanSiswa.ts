import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { batasBayarIso, tagihanKedaluwarsa, type TagihanMenunggu } from "@/lib/shared/tagihanMenunggu";
import { PAYMENT_EXPIRY_HOURS } from "@/lib/payment/mayarLogic";

/**
 * Tagihan Paket Latihan 'menunggu' milik SATU siswa. Hanya baca (tanpa penutupan lazy). Selalu per user: jangan dimasukkan ke cache
 * bersama. tautan_bayar hanya dikirim untuk tagihan yang belum kedaluwarsa.
 */

type Row = Record<string, unknown>;

function namaPaket(snapshot: unknown): string {
  if (snapshot && typeof snapshot === "object" && !Array.isArray(snapshot)) {
    const nama = (snapshot as Record<string, unknown>).nama_paket;
    if (typeof nama === "string" && nama.trim()) return nama.trim();
  }
  return "Paket Latihan";
}

/** null = galat baca. Tagihan berlaku tanpa tautan (yatim, beberapa menit pertama) dilewati: belum ada yang bisa dilanjutkan. */
export async function getTagihanMenunggu(userId: string, now: Date = new Date()): Promise<TagihanMenunggu[] | null> {
  const { data, error } = await supabaseServer
    .from("payments")
    .select("id, order_id, item_id, jumlah, dibuat_pada, tautan_bayar, metode, item_snapshot")
    .eq("user_id", userId)
    .eq("item_type", "paket_latihan")
    .eq("status", "menunggu")
    .order("dibuat_pada", { ascending: false })
    .limit(20);
  if (error) {
    console.error("[tagihanSiswa] baca tagihan menunggu gagal (kode " + (error.code ?? "?") + ").");
    return null;
  }
  const hasil: TagihanMenunggu[] = [];
  for (const p of (data ?? []) as Row[]) {
    const dibuatPada = p.dibuat_pada as string;
    const kedaluwarsa = tagihanKedaluwarsa(dibuatPada, now);
    const tautan = !kedaluwarsa && typeof p.tautan_bayar === "string" && p.tautan_bayar ? p.tautan_bayar : null;
    if (!kedaluwarsa && !tautan) continue;
    hasil.push({
      paymentId: p.id as string,
      orderId: (p.order_id as string | null) ?? "",
      produkId: p.item_id as string,
      namaPaket: namaPaket(p.item_snapshot),
      jumlah: Number(p.jumlah),
      dibuatPada,
      batasBayar: batasBayarIso(dibuatPada),
      kedaluwarsa,
      metode: typeof p.metode === "string" && p.metode ? p.metode : null,
      tautanBayar: tautan,
    });
  }
  return hasil;
}

/**
 * Dashboard: tagihan 'menunggu' yang masih berlaku (terbaru dulu), satu query ringan, per siswa (jangan di-cache bersama).
 * Mengambil `batas + 1` baris supaya pemanggil tahu apakah ada yang lebih banyak ("Lihat semua"). Galat = daftar kosong
 * (jangan merusak dashboard).
 */
export async function getTagihanBerlakuRingkas(userId: string, batas: number, now: Date = new Date()): Promise<TagihanMenunggu[]> {
  const awal = new Date(now.getTime() - PAYMENT_EXPIRY_HOURS * 60 * 60 * 1000).toISOString();
  const { data, error } = await supabaseServer
    .from("payments")
    .select("id, order_id, item_id, jumlah, dibuat_pada, tautan_bayar, metode, item_snapshot")
    .eq("user_id", userId)
    .eq("item_type", "paket_latihan")
    .eq("status", "menunggu")
    .gt("dibuat_pada", awal)
    .not("tautan_bayar", "is", null)
    .order("dibuat_pada", { ascending: false })
    .limit(batas + 1);
  if (error) {
    console.error("[tagihanSiswa] baca tagihan dashboard gagal (kode " + (error.code ?? "?") + ").");
    return [];
  }
  return ((data ?? []) as Row[]).map((p) => ({
    paymentId: p.id as string,
    orderId: (p.order_id as string | null) ?? "",
    produkId: p.item_id as string,
    namaPaket: namaPaket(p.item_snapshot),
    jumlah: Number(p.jumlah),
    dibuatPada: p.dibuat_pada as string,
    batasBayar: batasBayarIso(p.dibuat_pada as string),
    kedaluwarsa: false,
    metode: typeof p.metode === "string" && p.metode ? p.metode : null,
    tautanBayar: p.tautan_bayar as string,
  }));
}
