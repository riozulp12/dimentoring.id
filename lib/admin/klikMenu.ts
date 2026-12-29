import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { DAFTAR_KUNCI } from "@/lib/analytics/kunciMenu";

export const RENTANG_HARI = [7, 30, 90] as const;
export type RentangHari = (typeof RENTANG_HARI)[number];
export const bacaRentang = (nilai: unknown): RentangHari => RENTANG_HARI.find((h) => String(h) === nilai) ?? 7;

export interface BarisKlikMenu {
  kunci: string;
  label: string;
  siswa: number;
  pengunjung: number;
  total: number;
}

type Rekap = { menu_key: string; peran: string; jumlah: number | string };

/** Semua menu (termasuk yang nol klik), urut total terbanyak. Kunci lama tampil apa adanya. */
export function susunKlik(rekap: Rekap[]): BarisKlikMenu[] {
  const baris = new Map<string, BarisKlikMenu>(
    [...DAFTAR_KUNCI].map(([kunci, label]) => [kunci, { kunci, label, siswa: 0, pengunjung: 0, total: 0 }]),
  );
  for (const r of rekap) {
    const b = baris.get(r.menu_key) ?? { kunci: r.menu_key, label: r.menu_key, siswa: 0, pengunjung: 0, total: 0 };
    if (r.peran !== "siswa" && r.peran !== "pengunjung") continue;
    b[r.peran] += Number(r.jumlah);
    b.total += Number(r.jumlah);
    baris.set(r.menu_key, b);
  }
  return [...baris.values()].sort((a, b) => b.total - a.total || a.label.localeCompare(b.label, "id"));
}

/** null = gagal dibaca (mis. db/klik_menu.sql belum dijalankan). */
export async function getKlikMenu(hari: RentangHari): Promise<BarisKlikMenu[] | null> {
  const { data, error } = await supabaseServer.rpc("klik_menu_rekap", { p_hari: hari });
  if (error) {
    console.error("[klik-menu] baca gagal:", error.message);
    return null;
  }
  return susunKlik((data ?? []) as Rekap[]);
}
