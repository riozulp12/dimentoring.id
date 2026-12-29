import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { getKepemilikanSiswa } from "@/lib/mentor/siswaMilikMentor";
import type { DataSinkron } from "@/lib/shared/sinkronSheets";

const UKURAN = 1000; // batas baris PostgREST

/** Semua baris, berhalaman. Galat mana pun melempar: tidak boleh menulis sheet dari data separuh. */
export async function semua<T>(tabel: string, kolom: string, saring?: [string, string]): Promise<T[]> {
  const hasil: T[] = [];
  for (let dari = 0; ; dari += UKURAN) {
    let q = supabaseServer.from(tabel).select(kolom);
    if (saring) q = q.eq(saring[0], saring[1]);
    const { data, error } = await q.order("id").range(dari, dari + UKURAN - 1);
    if (error) throw new Error(`Baca ${tabel} gagal: ${error.code}`);
    hasil.push(...((data ?? []) as T[]));
    if ((data ?? []).length < UKURAN) return hasil;
  }
}

export async function bacaDataSinkron(): Promise<DataSinkron> {
  const [users, peran, pembayaran, enrollment, kelas, paket, leads, asesmen, mentor, referral] = await Promise.all([
    // "*": dianonimkan_pada baru ada sesudah db/hapus_akun_anonimkan.sql dipasang.
    semua<DataSinkron["users"][number]>("users", "*"),
    semua<DataSinkron["peran"][number]>("user_roles", "user_id, role_type, status"),
    semua<DataSinkron["pembayaran"][number]>(
      "payments",
      "user_id, item_type, item_id, jumlah, tanggal_lunas, dibuat_pada",
      ["status", "berhasil"],
    ),
    semua<DataSinkron["enrollment"][number]>(
      "enrollments",
      "id, user_id, kelas_id, tanggal_daftar, sumber, nominal_dibayar, alasan_keluar, tanggal_keluar",
      ["status_pembayaran", "lunas"],
    ),
    semua<DataSinkron["kelas"][number]>("kelas", "id, nama"),
    semua<DataSinkron["paket"][number]>("paket_latihan_produk", "id, nama"),
    semua<DataSinkron["leads"][number]>("leads", "user_id, no_wa, utm_source, utm_medium, utm_content, consent_wa"),
    semua<{ user_id: string | null; utm_medium: string | null }>("assessments", "user_id, utm_medium"),
    getKepemilikanSiswa(null),
    semua<DataSinkron["referral"][number]>("referrals", "referrer_id, referee_id"),
  ]);
  if (mentor === "gagal") throw new Error("Baca mentor gagal.");
  return {
    users,
    peran,
    pembayaran,
    enrollment,
    kelas,
    paket,
    leads,
    asesmen: asesmen.filter((a): a is DataSinkron["asesmen"][number] => a.user_id !== null),
    mentor,
    referral,
  };
}
