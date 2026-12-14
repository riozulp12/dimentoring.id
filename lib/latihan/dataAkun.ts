import "server-only";
import { randomUUID } from "node:crypto";
import { supabaseServer } from "@/lib/supabase/server";
import { aksesSiswa, bonusRingkas } from "@/lib/latihan/server";
import { BATAS_LAJU_LATIHAN } from "@/lib/shared/latihan/kuota";

/**
 * Data Latihan Siswa milik satu akun, untuk Unduh Data dan Hapus Akun (Pengaturan).
 * Dibaca/dianonimkan dengan service_role, SELALU difilter pemilik. Tabel latihan_* belum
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

export interface AksesLatihanAkun {
  /** Satu subtes, atau "Semua subtes". */
  cakupan: string;
  tingkat: string;
  /** bayar | bonus_kelas | admin. */
  sumber: string;
  mulaiPada: string;
  /** null = tanpa batas waktu (dibeli) atau mengikuti kelas (bonus kelas). */
  berakhirPada: string | null;
  status: "aktif" | "berakhir" | "dicabut" | "tidak_berlaku";
  dicabut: boolean;
}

export interface DataAksesLatihanAkun {
  akses: AksesLatihanAkun[];
  /** Kuota bonus kelas yang sedang berjalan: soal berbeda yang sudah dipakai per subtes. */
  kuotaBonus: { subtes: string; terpakai: number; kuota: number }[];
}

/**
 * Akses Paket Latihan milik akun ini untuk Unduh Data: cakupan, tingkat, sumber, mulai, berakhir, status, apakah dicabut,
 * dan kuota bonus yang terpakai. TIDAK memuat alasan cabut: itu catatan bebas Admin (bukan pesan untuk siswa) dan bisa
 * memuat keterangan internal. Tidak ada id pembayaran/produk/Admin dan tidak ada data orang lain.
 */
export async function aksesLatihanAkun(userId: string): Promise<DataAksesLatihanAkun | "gagal"> {
  const gagal = (galat: unknown) => {
    console.error("[latihan] baca akses akun gagal:", galat);
    return "gagal" as const;
  };
  const kosong: DataAksesLatihanAkun = { akses: [], kuotaBonus: [] };
  const a = await supabaseServer
    .from("latihan_akses")
    .select("id, cakupan, subtes_id, tingkat, sumber, mulai_pada, berakhir_pada, dicabut_pada")
    .eq("user_id", userId)
    .order("mulai_pada", { ascending: true });
  if (a.error) return tabelBelumAda(a.error) ? kosong : gagal(a.error);
  const baris = (a.data ?? []) as {
    id: string;
    cakupan: string;
    subtes_id: string | null;
    tingkat: string;
    sumber: string;
    mulai_pada: string;
    berakhir_pada: string | null;
    dicabut_pada: string | null;
  }[];
  if (baris.length === 0) return kosong;

  const [berlaku, bonus, t] = await Promise.all([
    aksesSiswa(userId),
    bonusRingkas(userId),
    supabaseServer.from("subtes").select("id, nama"),
  ]);
  if (berlaku === "gagal" || bonus === "gagal" || t.error) return gagal(t.error ?? "akses");
  const nama = new Map(((t.data ?? []) as { id: string; nama: string }[]).map((x) => [x.id, x.nama]));
  const sah = new Map(berlaku.map((x) => [x.akses_id, x.berakhir_pada]));

  return {
    akses: baris.map((x) => {
      const aktif = sah.has(x.id);
      return {
        cakupan: x.cakupan === "semua" ? "Semua subtes" : (nama.get(x.subtes_id ?? "") ?? "Subtes"),
        tingkat: x.tingkat,
        sumber: x.sumber,
        mulaiPada: x.mulai_pada,
        // Bonus kelas: akhir yang dihitung database (kelas + 30 hari, batas 120 hari) saat masih berlaku.
        berakhirPada: aktif ? (sah.get(x.id) ?? null) : x.berakhir_pada,
        status: x.dicabut_pada ? "dicabut" : aktif ? "aktif" : x.berakhir_pada && Date.parse(x.berakhir_pada) <= Date.now() ? "berakhir" : "tidak_berlaku",
        dicabut: x.dicabut_pada !== null,
      };
    }),
    kuotaBonus: [...bonus].flatMap(([id, b]) => (nama.has(id) ? [{ subtes: nama.get(id) as string, terpakai: b.kuota - b.sisa, kuota: b.kuota }] : [])),
  };
}

const NAMA_FUNGSI_ANONIM = "latihan_anonimkan_akun";
// Fungsi SQL belum dipasang (migrasi belum jalan): Postgres 42883, PostgREST PGRST202.
const FUNGSI_BELUM_ADA = new Set(["42883", "PGRST202"]);

/** Hasil acak baru per baris: tidak ada dua sesi anonim yang bisa dihubungkan satu sama lain. */
const pengenalAnonim = () => ({ pemilik_tipe: "dihapus", pemilik_id: randomUUID(), asal_anon_id: null });

/**
 * Jalur cadangan (fungsi SQL belum ada): anonimkan lewat tabel, urutan sama dengan fungsi SQL —
 * sisa sesi anonim yang diklaim lebih dulu (asal_anon_id masih terisi), baru sesi milik akun,
 * sehingga pengulangan setelah galat di tengah jalan tetap menjangkau semuanya.
 */
async function anonimkanLewatKode(userId: string): Promise<{ sesi: number } | "gagal"> {
  const gagal = (galat: unknown) => {
    console.error("[latihan] anonimkan data akun gagal:", galat);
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

  for (const id of [...sisaAnon, ...sesiSiswa.map((x) => x.id)]) {
    const u = await supabaseServer.from("latihan_sesi").update(pengenalAnonim()).eq("id", id);
    if (u.error) return gagal(u.error);
  }

  const aksi = Object.keys(BATAS_LAJU_LATIHAN);
  const kunci = [
    ...aksi.map((a) => `latihan-${a}:siswa:${userId}`),
    ...asalAnon.flatMap((anon) => aksi.map((a) => `latihan-${a}:anon:${anon}`)),
    `ganti-password:akun:${userId}`,
    `buat-password:akun:${userId}`,
  ];
  for (const bagian of potong(kunci)) {
    const l = await supabaseServer.from("latihan_laju").delete().in("kunci", bagian);
    if (l.error && !tabelBelumAda(l.error)) return gagal(l.error);
  }
  return { sesi: sesiSiswa.length + sisaAnon.length };
}

/**
 * Anonimkan (BUKAN hapus) semua latihan milik akun ini: sesi yang dimiliki sebagai siswa plus
 * sisa sesi anonim dari browser yang pernah diklaim. Hubungan ke akun diputus, jawaban dan hasil
 * tetap untuk statistik soal. Sumber kebenarannya fungsi SQL latihan_anonimkan_akun (juga dipakai
 * trigger BEFORE DELETE pada users, db/add_trigger_anonim_data_latihan.sql); kode di atas hanya
 * cadangan bila fungsi itu belum dipasang. Tabel latihan belum ada = tidak ada data (bukan galat).
 */
export async function anonimkanDataLatihanAkun(userId: string): Promise<{ sesi: number } | "gagal"> {
  const { data, error } = await supabaseServer.rpc(NAMA_FUNGSI_ANONIM, { p_user_id: userId });
  if (!error) return { sesi: typeof data === "number" ? data : 0 };
  if (tabelBelumAda(error)) return { sesi: 0 };
  if (FUNGSI_BELUM_ADA.has(error.code ?? "")) return anonimkanLewatKode(userId);
  console.error("[latihan] anonimkan data akun gagal:", error);
  return "gagal";
}
