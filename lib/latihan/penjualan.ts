import "server-only";
import { cacheSingkat } from "@/lib/cache/cacheSingkat";
import { supabaseServer } from "@/lib/supabase/server";

/**
 * Saklar "Penjualan aktif" (pengaturan_latihan), cache singkat. Satu-satunya pembaca bendera untuk semua titik masuk
 * (landing, daftar subtes, hasil, dashboard, kuota bonus). Gagal baca = anggap mati dan tidak disimpan.
 */
export async function bacaPenjualanAktif(): Promise<boolean> {
  const hasil = await cacheSingkat<boolean | "gagal">("latihan:penjualan-aktif", async () => {
    const { data, error } = await supabaseServer.from("pengaturan_latihan").select("penjualan_aktif").limit(1).maybeSingle();
    if (error) {
      console.error("[titikMasuk] baca pengaturan gagal (kode " + (error.code ?? "?") + ").");
      return "gagal";
    }
    return data?.penjualan_aktif === true;
  }, { bolehSimpan: (v) => v !== "gagal" });
  return hasil === true;
}
