import "server-only";
import { supabaseServer } from "@/lib/supabase/server";

/**
 * Data Latihan Siswa milik satu akun, untuk Unduh Data dan Hapus Akun (Pengaturan).
 * Dibaca/dihapus dengan service_role, SELALU difilter pemilik. Tabel latihan_* belum
 * tentu ada (migrasinya dijalankan bersama pengaktifan fitur): tabel belum ada = tidak
 * ada data, bukan galat — Unduh Data dan Hapus Akun tidak boleh ikut mati karenanya.
 * "gagal" = galat database lain (sudah dicatat di log).
 */

type Galat = { code?: string; message?: string };
const TABEL_BELUM_ADA = new Set(["42P01", "PGRST205"]);
const tabelBelumAda = (g: Galat) => TABEL_BELUM_ADA.has(g.code ?? "");

const UKURAN_POTONGAN = 100;
const potong = <T>(daftar: T[]): T[][] =>
  Array.from({ length: Math.ceil(daftar.length / UKURAN_POTONGAN) }, (_, i) => daftar.slice(i * UKURAN_POTONGAN, (i + 1) * UKURAN_POTONGAN));

export interface RingkasanSesiLatihan {
  tanggal: string;
  subtes: string;
  status: string;
  selesaiPada: string | null;
  jumlahSoal: number;
  /** Jawaban siswa & hasilnya saja; tidak ada soal, kunci, maupun pembahasan. */
  jawaban: { urutan: number; jawabanmu: unknown; benar: boolean | null; dijawabPada: string | null }[];
}

/** Ringkasan semua latihan milik akun siswa ini, terlama dulu. */
export async function ringkasanLatihanAkun(userId: string): Promise<RingkasanSesiLatihan[] | "gagal"> {
  const gagal = (galat: unknown) => {
    console.error("[latihan] baca data akun gagal:", galat);
    return "gagal" as const;
  };
  const s = await supabaseServer
    .from("latihan_sesi")
    .select("id, subtes_id, status, jumlah_soal, dibuat_pada, selesai_pada")
    .eq("pemilik_tipe", "siswa")
    .eq("pemilik_id", userId)
    .order("dibuat_pada", { ascending: true });
  if (s.error) return tabelBelumAda(s.error) ? [] : gagal(s.error);
  const sesi = (s.data ?? []) as {
    id: string;
    subtes_id: string;
    status: string;
    jumlah_soal: number;
    dibuat_pada: string;
    selesai_pada: string | null;
  }[];
  if (sesi.length === 0) return [];

  const [j, t] = await Promise.all([
    supabaseServer
      .from("latihan_jawaban")
      .select("sesi_id, urutan, jawaban, benar, dijawab_pada")
      .in("sesi_id", sesi.map((x) => x.id))
      .order("urutan", { ascending: true }),
    supabaseServer.from("subtes").select("id, nama").in("id", [...new Set(sesi.map((x) => x.subtes_id))]),
  ]);
  if (j.error || t.error) return gagal(j.error ?? t.error);
  const nama = new Map(((t.data ?? []) as { id: string; nama: string }[]).map((x) => [x.id, x.nama]));
  const jawaban = (j.data ?? []) as {
    sesi_id: string;
    urutan: number;
    jawaban: unknown;
    benar: boolean | null;
    dijawab_pada: string | null;
  }[];

  return sesi.map((x) => ({
    tanggal: x.dibuat_pada,
    subtes: nama.get(x.subtes_id) ?? "Latihan",
    status: x.status,
    selesaiPada: x.selesai_pada,
    jumlahSoal: x.jumlah_soal,
    jawaban: jawaban
      .filter((a) => a.sesi_id === x.id)
      .map((a) => ({ urutan: a.urutan, jawabanmu: a.jawaban, benar: a.benar, dijawabPada: a.dijawab_pada })),
  }));
}

/**
 * Hapus semua latihan milik akun ini: sesi yang dimiliki sebagai siswa, ditambah sisa sesi
 * anonim dari browser yang pernah diklaim ke akun ini (asal_anon_id). Jawaban dihapus
 * lebih dulu, baru sesinya; sesi/jawaban milik pemilik lain tidak disentuh.
 */
export async function hapusDataLatihanAkun(userId: string): Promise<{ sesi: number } | "gagal"> {
  const gagal = (galat: unknown) => {
    console.error("[latihan] hapus data akun gagal:", galat);
    return "gagal" as const;
  };
  const milik = await supabaseServer
    .from("latihan_sesi")
    .select("id, asal_anon_id")
    .eq("pemilik_tipe", "siswa")
    .eq("pemilik_id", userId);
  if (milik.error) return tabelBelumAda(milik.error) ? { sesi: 0 } : gagal(milik.error);
  const sesiSiswa = (milik.data ?? []) as { id: string; asal_anon_id: string | null }[];

  const asalAnon = [...new Set(sesiSiswa.flatMap((x) => (x.asal_anon_id ? [x.asal_anon_id] : [])))];
  let sisaAnon: string[] = [];
  if (asalAnon.length > 0) {
    const a = await supabaseServer.from("latihan_sesi").select("id").eq("pemilik_tipe", "anon").in("pemilik_id", asalAnon);
    if (a.error) return gagal(a.error);
    sisaAnon = ((a.data ?? []) as { id: string }[]).map((x) => x.id);
  }

  const semua = [...new Set([...sesiSiswa.map((x) => x.id), ...sisaAnon])];
  for (const bagian of potong(semua)) {
    const j = await supabaseServer.from("latihan_jawaban").delete().in("sesi_id", bagian);
    if (j.error) return gagal(j.error);
    const s = await supabaseServer.from("latihan_sesi").delete().in("id", bagian);
    if (s.error) return gagal(s.error);
  }
  return { sesi: semua.length };
}
