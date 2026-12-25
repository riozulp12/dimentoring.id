import { namaSubtesResmi } from "@/lib/shared/mapelSubtesOptions";
import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
// Dipakai apa adanya dari area admin: di sini hanya dipanggil sesudah kepemilikan sesi
// diperiksa, dan hanya dengan media_id milik soal di sesi itu.
import { urlGambarSoal } from "@/lib/admin/mediaSoal";
import { susunSoal, type HasilSoalMuatan, type SoalMuatan } from "@/lib/latihan/muatan";
import type { Pemilik } from "@/lib/latihan/identitas";
import { nilaiJawaban } from "@/lib/shared/studio-soal/nilaiJawaban";
import type { BlokStimulus } from "@/lib/shared/studio-soal/tipe";
import { bersihkanJawaban } from "@/lib/shared/latihan/jawaban";
import type { SesiBerjalan, SubtesPilihan } from "@/lib/shared/latihan/klien";
import {
  batasKuota,
  KOMPOSISI_LATIHAN,
  KUOTA_LATIHAN,
  SOAL_PER_LATIHAN,
  type KomposisiKesulitan,
} from "@/lib/shared/latihan/kuota";

/**
 * Latihan siswa di server. Tabel latihan_* hanya DITULIS lewat RPC (baca langsung hanya
 * progresLatihan & riwayatLatihan); soal & kunci dibaca dengan service_role.
 * "gagal" = galat database (sudah dicatat di log).
 */

interface BarisJawaban {
  soal_id: string;
  urutan: number;
  jawaban: unknown;
  benar: boolean | null;
  dijawab: boolean;
}

interface SesiDb {
  sesi: { id: string; subtes_id: string; subtes_nama: string; status: string; jumlah_soal: number };
  jawaban: BarisJawaban[];
}

type Rpc<T> = ({ status: string } & Partial<T>) | "gagal";

async function rpc<T>(nama: string, args: Record<string, unknown>): Promise<Rpc<T>> {
  const { data, error } = await supabaseServer.rpc(nama, args);
  const hasil = data as ({ status?: string } & Partial<T>) | null;
  if (error || !hasil?.status || hasil.status === "input_tidak_valid") {
    console.error(`[latihan] ${nama} gagal:`, error ?? hasil);
    return "gagal";
  }
  return hasil as { status: string } & Partial<T>;
}

const argPemilik = (p: Pemilik) => ({ p_pemilik_tipe: p.tipe, p_pemilik_id: p.id });

export interface AksesBerlaku {
  akses_id: string;
  cakupan: "subtes" | "semua";
  subtes_id: string | null;
  tingkat: "reguler" | "hots";
  sumber: "bayar" | "bonus_kelas" | "admin";
  /** NULL menurut sumber: bayar = tanpa batas waktu; bonus_kelas = mengikuti kelas (admin tidak pernah NULL). */
  berakhir_pada: string | null;
}

/** Akses Paket Latihan yang sedang berlaku. Database belum dimigrasi (PGRST202) = belum ada akses. */
export async function aksesSiswa(userId: string): Promise<AksesBerlaku[] | "gagal"> {
  const { data, error } = await supabaseServer.rpc("latihan_akses_berlaku", { p_user_id: userId });
  if (error?.code === "PGRST202") return [];
  if (error) {
    console.error("[latihan] latihan_akses_berlaku gagal:", error);
    return "gagal";
  }
  return (data ?? []) as AksesBerlaku[];
}

export const aksesUntukSubtes = (akses: AksesBerlaku[], subtesId: string) =>
  akses.filter((a) => a.cakupan === "semua" || a.subtes_id === subtesId);

export interface SisaKuota {
  terpakai: number;
  batas: number;
  sisa: number;
}

/** Bukan id subtes mana pun. */
const SUBTES_NIHIL = "00000000-0000-0000-0000-000000000000";

/**
 * Sisa jatah TANPA menulis apa pun: latihan_mulai dengan batas 0 tidak pernah membuat
 * sesi (tak ada sesi subtes nihil untuk dilanjutkan, lalu berhenti di cek kuota) dan
 * mengembalikan `terpakai` — hitungan yang sama persis dengan yang menolak latihan baru.
 */
export async function kuotaLatihan(pemilik: Pemilik | null): Promise<SisaKuota | "gagal"> {
  const batas = batasKuota(pemilik?.tipe ?? "anon");
  let terpakai = 0;
  if (pemilik) {
    const r = await rpc<{ terpakai: number }>("latihan_mulai", {
      ...argPemilik(pemilik),
      p_subtes_id: SUBTES_NIHIL,
      p_jumlah: SOAL_PER_LATIHAN,
      p_batas_total: 0,
    });
    if (r === "gagal" || r.status !== "kuota_habis" || typeof r.terpakai !== "number") return "gagal";
    terpakai = r.terpakai;
  }
  return { terpakai, batas, sisa: Math.max(batas - terpakai, 0) };
}

/** Kategori subtes yang boleh dilatih (sama dengan yang ditampilkan di halaman pilih subtes). */
export const KATEGORI_SUBTES_LATIHAN = ["tps", "literasi"];

/** true bila subtes ini ada dan termasuk yang boleh dilatih. */
export async function subtesBolehDilatih(subtesId: string): Promise<boolean | "gagal"> {
  const { data, error } = await supabaseServer
    .from("subtes")
    .select("id")
    .eq("id", subtesId)
    .in("kategori", KATEGORI_SUBTES_LATIHAN)
    .maybeSingle();
  if (error) {
    console.error("[latihan] cek subtes gagal:", error);
    return "gagal";
  }
  return data !== null;
}

/** Urutan resmi subtes SNBT; nama di luar daftar diletakkan di belakang. */
const URUTAN_SUBTES = [
  "Penalaran Umum",
  "Pengetahuan dan Pemahaman Umum",
  "Pemahaman Bacaan dan Menulis",
  "Pengetahuan Kuantitatif",
  "Literasi Ilmu Pengetahuan",
  "Literasi dalam Bahasa Inggris",
  "Penalaran Matematika",
];

/** Subtes SNBT (kategori tps & literasi) beserta ada tidaknya soal terpublikasi. */
export async function daftarSubtesLatihan(): Promise<SubtesPilihan[] | "gagal"> {
  const gagal = (galat: unknown) => {
    console.error("[latihan] baca subtes gagal:", galat);
    return "gagal" as const;
  };
  const { data, error } = await supabaseServer.from("subtes").select("id, nama").in("kategori", KATEGORI_SUBTES_LATIHAN);
  if (error) return gagal(error);
  const subtes = (data ?? []) as { id: string; nama: string }[];
  // Cukup satu baris per subtes: yang dibutuhkan hanya ada/tidak, bukan jumlahnya.
  const contoh = await Promise.all(
    subtes.map(({ id }) =>
      supabaseServer.from("soal_bank").select("id").eq("subtes_id", id).eq("status", "terpublikasi").limit(1),
    ),
  );
  const rusak = contoh.find((r) => r.error);
  if (rusak) return gagal(rusak.error);
  const urut = (nama: string) => (URUTAN_SUBTES.indexOf(namaSubtesResmi(nama)) + 1 || URUTAN_SUBTES.length + 1);
  return subtes
    .map(({ id, nama }, i) => ({ id, nama, tersedia: (contoh[i].data?.length ?? 0) > 0 }))
    .sort((a, b) => urut(a.nama) - urut(b.nama) || a.nama.localeCompare(b.nama));
}

export interface ProgresLatihan {
  /** Terbaru lebih dulu. */
  berjalan: SesiBerjalan[];
  /** Ada jawaban tercatat di latihan mana pun milik pemilik ini. */
  adaJawaban: boolean;
  /** Id subtes yang sudah pernah dilatih (berjalan maupun selesai). */
  subtesPernah: string[];
  /** Jumlah soal dijawab per id subtes, semua latihan milik pemilik ini. */
  dikerjakan: Record<string, number>;
  /** Jumlah soal dijawab pada latihan yang memakai jatah gratis. */
  soalGratis: number;
  /** Waktu mulai tiap latihan berjalan, per id sesi (untuk daftar riwayat). */
  mulaiBerjalan: Record<string, string>;
}

/**
 * Latihan berjalan satu pemilik. Dibaca langsung dari tabel dengan service_role (tanpa
 * migrasi/RPC baru dan tanpa rute API), SELALU difilter pemilik. Hanya id & hitungan:
 * isi jawaban, kunci, dan pembahasan tidak pernah dibaca.
 */
export async function progresLatihan(pemilik: Pemilik | null): Promise<ProgresLatihan | "gagal"> {
  const kosong: ProgresLatihan = { berjalan: [], adaJawaban: false, subtesPernah: [], dikerjakan: {}, soalGratis: 0, mulaiBerjalan: {} };
  if (!pemilik) return kosong;
  const gagal = (galat: unknown) => {
    console.error("[latihan] baca progres gagal:", galat);
    return "gagal" as const;
  };
  const s = await supabaseServer
    .from("latihan_sesi")
    .select("id, subtes_id, status, jumlah_soal, sumber_akses, dibuat_pada")
    .eq("pemilik_tipe", pemilik.tipe)
    .eq("pemilik_id", pemilik.id)
    .order("dibuat_pada", { ascending: false });
  if (s.error) return gagal(s.error);
  const sesi = (s.data ?? []) as { id: string; subtes_id: string; status: string; jumlah_soal: number; sumber_akses: string; dibuat_pada: string }[];
  if (sesi.length === 0) return kosong;

  const jalan = sesi.filter((x) => x.status === "berjalan");
  // Dipotong per 100 sesi: satu jawaban PostgREST dibatasi 1000 baris, pemegang akses bisa melewatinya.
  const potongan = Array.from({ length: Math.ceil(sesi.length / 100) }, (_, i) => sesi.slice(i * 100, (i + 1) * 100));
  const [jawaban, t] = await Promise.all([
    Promise.all(
      potongan.map((bagian) =>
        supabaseServer
          .from("latihan_jawaban")
          .select("sesi_id")
          .in("sesi_id", bagian.map((x) => x.id))
          .not("dijawab_pada", "is", null),
      ),
    ),
    supabaseServer.from("subtes").select("id, nama").in("id", jalan.map((x) => x.subtes_id)),
  ]);
  const rusak = jawaban.find((j) => j.error)?.error ?? t.error;
  if (rusak) return gagal(rusak);
  const terjawab = jawaban.flatMap((j) => (j.data ?? []) as { sesi_id: string }[]);
  const perSesi = new Map<string, number>();
  for (const a of terjawab) perSesi.set(a.sesi_id, (perSesi.get(a.sesi_id) ?? 0) + 1);
  const dikerjakan: Record<string, number> = {};
  let soalGratis = 0;
  for (const x of sesi) {
    const n = perSesi.get(x.id) ?? 0;
    dikerjakan[x.subtes_id] = (dikerjakan[x.subtes_id] ?? 0) + n;
    if (x.sumber_akses !== "berbayar") soalGratis += n;
  }
  const nama = new Map(((t.data ?? []) as { id: string; nama: string }[]).map((x) => [x.id, x.nama]));
  return {
    berjalan: jalan.map((x) => ({
      sesiId: x.id,
      subtes: { id: x.subtes_id, nama: nama.get(x.subtes_id) ?? "Latihan" },
      dijawab: perSesi.get(x.id) ?? 0,
      jumlahSoal: x.jumlah_soal,
    })),
    adaJawaban: terjawab.length > 0,
    subtesPernah: [...new Set(sesi.map((x) => x.subtes_id))],
    dikerjakan,
    soalGratis,
    mulaiBerjalan: Object.fromEntries(jalan.map((x) => [x.id, x.dibuat_pada])),
  };
}

const PER_HALAMAN_RIWAYAT = 10;

export interface RiwayatLatihan {
  /** Terbaru lebih dulu. */
  item: { sesiId: string; subtesNama: string; selesaiPada: string; benar: number; total: number }[];
  halaman: number;
  jumlahHalaman: number;
}

/** Latihan SELESAI satu pemilik, tanpa batas waktu. Hanya skor: isi soal & kunci tidak dibaca. */
export async function riwayatLatihan(pemilik: Pemilik, halaman: number): Promise<RiwayatLatihan | "gagal"> {
  const gagal = (galat: unknown) => {
    console.error("[latihan] baca riwayat gagal:", galat);
    return "gagal" as const;
  };
  const selesai = (kolom: string, opsi?: { count: "exact"; head: true }) =>
    supabaseServer
      .from("latihan_sesi")
      .select(kolom, opsi)
      .eq("pemilik_tipe", pemilik.tipe)
      .eq("pemilik_id", pemilik.id)
      .eq("status", "selesai");
  // Dihitung dulu: meminta baris di luar jangkauan dijawab galat oleh PostgREST.
  const hitung = await selesai("id", { count: "exact", head: true });
  if (hitung.error) return gagal(hitung.error);
  const jumlahHalaman = Math.max(Math.ceil((hitung.count ?? 0) / PER_HALAMAN_RIWAYAT), 1);
  const kini = Math.min(Math.max(Math.trunc(halaman) || 1, 1), jumlahHalaman);
  const dari = (kini - 1) * PER_HALAMAN_RIWAYAT;
  const s = await selesai("id, subtes_id, jumlah_soal, selesai_pada")
    .order("selesai_pada", { ascending: false })
    .order("id", { ascending: false })
    .range(dari, dari + PER_HALAMAN_RIWAYAT - 1);
  if (s.error) return gagal(s.error);
  const sesi = (s.data ?? []) as unknown as { id: string; subtes_id: string; jumlah_soal: number; selesai_pada: string }[];
  if (sesi.length === 0) return { item: [], halaman: kini, jumlahHalaman };

  const [j, t] = await Promise.all([
    supabaseServer.from("latihan_jawaban").select("sesi_id").in("sesi_id", sesi.map((x) => x.id)).eq("benar", true),
    supabaseServer.from("subtes").select("id, nama").in("id", [...new Set(sesi.map((x) => x.subtes_id))]),
  ]);
  if (j.error || t.error) return gagal(j.error ?? t.error);
  const benar = (j.data ?? []) as { sesi_id: string }[];
  const nama = new Map(((t.data ?? []) as { id: string; nama: string }[]).map((x) => [x.id, x.nama]));
  return {
    item: sesi.map((x) => ({
      sesiId: x.id,
      subtesNama: nama.get(x.subtes_id) ?? "Latihan",
      selesaiPada: x.selesai_pada,
      benar: benar.filter((a) => a.sesi_id === x.id).length,
      total: x.jumlah_soal,
    })),
    halaman: kini,
    jumlahHalaman,
  };
}

/** Kuota bonus kelas satu subtes: soal berbeda yang boleh dikerjakan selama masa bonus. */
export interface KuotaBonus {
  kuota: number;
  sisa: number;
}

export type HasilMulai =
  | {
      status: "dimulai" | "dilanjutkan";
      sesiId: string;
      kuota: { terpakai: number; batas: number };
      /** Hanya untuk sesi yang memakai bonus kelas. */
      bonus?: KuotaBonus;
    }
  | { status: "kuota_habis"; kuota: { terpakai: number; batas: number } }
  /** Bonus kelas subtes ini terpakai habis dan tidak ada akses lain: tidak ada sesi yang dibuat. */
  | { status: "kuota_bonus_habis"; bonus: KuotaBonus }
  | { status: "soal_belum_tersedia" };

export async function mulaiLatihan(
  pemilik: Pemilik,
  subtesId: string,
  komposisi: KomposisiKesulitan | null = KOMPOSISI_LATIHAN.gratis,
): Promise<HasilMulai | "gagal"> {
  const batas = batasKuota(pemilik.tipe);
  const r = await rpc<{ sesi_id: string; terpakai: number; bonus_kuota: number; bonus_sisa: number }>("latihan_mulai", {
    ...argPemilik(pemilik),
    p_subtes_id: subtesId,
    p_jumlah: SOAL_PER_LATIHAN,
    p_batas_total: batas,
    // Hanya dikirim bila ada aturan: tanpa parameter ini latihan_mulai versi lama pun tetap cocok.
    ...(komposisi ? { p_komposisi: komposisi } : {}),
  });
  if (r === "gagal") return "gagal";
  const kuota = { terpakai: r.terpakai ?? 0, batas };
  const bonus = typeof r.bonus_kuota === "number" && typeof r.bonus_sisa === "number" ? { kuota: r.bonus_kuota, sisa: r.bonus_sisa } : undefined;
  if (r.status === "kuota_habis") return { status: "kuota_habis", kuota };
  if (r.status === "kuota_bonus_habis") return { status: "kuota_bonus_habis", bonus: bonus ?? { kuota: 0, sisa: 0 } };
  if (r.status === "soal_belum_tersedia") return { status: "soal_belum_tersedia" };
  if ((r.status !== "dimulai" && r.status !== "dilanjutkan") || !r.sesi_id) return "gagal";
  return { status: r.status, sesiId: r.sesi_id, kuota, ...(bonus ? { bonus } : {}) };
}

/**
 * Subtes yang latihan BERIKUTNYA akan memuat soal ulang: id subtes -> sisa soal yang belum pernah muncul bagi pemilik ini.
 * Satu RPC per halaman. Hanya pesan informasi: galat atau database belum dimigrasi (PGRST202) = tanpa pesan.
 */
export async function soalBaruMenipis(pemilik: Pemilik): Promise<Record<string, number>> {
  const { data, error } = await supabaseServer.rpc("latihan_soal_baru", { ...argPemilik(pemilik), p_jumlah_gratis: SOAL_PER_LATIHAN });
  if (error) {
    if (error.code !== "PGRST202") console.error("[latihan] latihan_soal_baru gagal:", error);
    return {};
  }
  return Object.fromEntries(((data ?? []) as { subtes_id: string; baru: number }[]).map((b) => [b.subtes_id, b.baru]));
}

/** Kuota bonus kelas per id subtes. Tanpa bonus sah = peta kosong; database belum dimigrasi (PGRST202) = kosong. */
export async function bonusRingkas(userId: string): Promise<Map<string, KuotaBonus> | "gagal"> {
  const { data, error } = await supabaseServer.rpc("latihan_bonus_ringkas", { p_user_id: userId });
  if (error?.code === "PGRST202") return new Map();
  if (error) {
    console.error("[latihan] latihan_bonus_ringkas gagal:", error);
    return "gagal";
  }
  return new Map(((data ?? []) as { subtes_id: string; kuota: number; sisa: number }[]).map((b) => [b.subtes_id, { kuota: b.kuota, sisa: b.sisa }]));
}

async function ambilSesi(pemilik: Pemilik, sesiId: string): Promise<SesiDb | null | "gagal"> {
  const r = await rpc<SesiDb>("latihan_baca_sesi", { p_sesi_id: sesiId, ...argPemilik(pemilik) });
  if (r === "gagal") return "gagal";
  if (r.status === "tidak_ditemukan") return null;
  return r.status === "ok" && r.sesi && r.jawaban ? { sesi: r.sesi, jawaban: r.jawaban } : "gagal";
}

interface SoalDb {
  id: string;
  tipe: string;
  redaksi: string;
  konten: unknown;
  stimulus_id: string | null;
}

const teks = (v: unknown): string => (typeof v === "string" ? v : "");
const larik = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Daftar-izin blok bacaan: hanya field di bawah, dengan tipe yang dipaksa; jenis lain dibuang. */
export function blokAman(blok: unknown): BlokStimulus[] {
  return larik(blok).flatMap((mentah): BlokStimulus[] => {
    const b = (typeof mentah === "object" && mentah !== null ? mentah : {}) as Record<string, unknown>;
    if (b.jenis === "teks") return [{ jenis: "teks", teks: teks(b.teks) }];
    if (b.jenis === "gambar") return [{ jenis: "gambar", media_id: teks(b.media_id), alt: teks(b.alt) }];
    if (b.jenis === "tabel") {
      return [
        {
          jenis: "tabel",
          judul: typeof b.judul === "string" ? b.judul : null,
          kepala: larik(b.kepala).map(teks),
          baris: larik(b.baris).map((r) => larik(r).map(teks)),
        },
      ];
    }
    return [];
  });
}

/** Muatan soal untuk baris-baris sesi MILIK pemanggil. */
async function muatSoal(baris: BarisJawaban[]): Promise<SoalMuatan[] | "gagal"> {
  const gagal = (galat: unknown) => {
    console.error("[latihan] baca soal gagal:", galat);
    return "gagal" as const;
  };
  const isi = await supabaseServer
    .from("soal_bank")
    .select("id, tipe, redaksi, konten, stimulus_id")
    .in("id", baris.map((b) => b.soal_id));
  if (isi.error) return gagal(isi.error);
  const soal = new Map(((isi.data ?? []) as SoalDb[]).map((s) => [s.id, s]));

  // Kunci & pembahasan hanya DIBACA untuk soal yang sudah dijawab.
  const idTerjawab = baris.filter((b) => b.dijawab).map((b) => b.soal_id);
  const rahasia = new Map<string, { kunci: unknown; pembahasan: string }>();
  if (idTerjawab.length > 0) {
    const r = await supabaseServer.from("soal_bank").select("id, kunci, pembahasan").in("id", idTerjawab);
    if (r.error) return gagal(r.error);
    for (const x of (r.data ?? []) as { id: string; kunci: unknown; pembahasan: string }[]) rahasia.set(x.id, x);
  }

  const idBacaan = [...new Set([...soal.values()].flatMap((s) => (s.stimulus_id ? [s.stimulus_id] : [])))];
  const bacaan = new Map<string, BlokStimulus[]>();
  if (idBacaan.length > 0) {
    const r = await supabaseServer.from("soal_stimulus").select("id, konten").in("id", idBacaan);
    if (r.error) return gagal(r.error);
    for (const x of (r.data ?? []) as { id: string; konten?: { blok?: unknown } }[]) {
      bacaan.set(x.id, blokAman(x.konten?.blok));
    }
  }

  const susunan: ReturnType<typeof susunSoal>[] = [];
  for (const b of baris) {
    const s = soal.get(b.soal_id);
    const kunci = rahasia.get(b.soal_id);
    const bacaanSoal = s?.stimulus_id ? bacaan.get(s.stimulus_id) : null;
    if (!s || (b.dijawab && !kunci) || bacaanSoal === undefined) return gagal(`isi soal ${b.soal_id} tidak lengkap`);
    const hasil: HasilSoalMuatan | null =
      b.dijawab && kunci
        ? { jawaban: b.jawaban, benar: b.benar === true, kunci: kunci.kunci, pembahasan: kunci.pembahasan }
        : null;
    susunan.push(
      susunSoal({ soalId: s.id, urutan: b.urutan, tipe: s.tipe, redaksi: s.redaksi, konten: s.konten, bacaan: bacaanSoal, hasil }),
    );
  }

  const url = await urlGambarSoal(susunan.flatMap((x) => x.mediaPerlu));
  return susunan.map(({ soal: s, mediaPerlu }) => ({
    ...s,
    media: Object.fromEntries(mediaPerlu.flatMap((id) => (url[id] ? [[id, url[id]]] : []))),
  }));
}

export interface SesiMuatan {
  sesiId: string;
  subtes: { id: string; nama: string };
  status: string;
  jumlahSoal: number;
  soal: SoalMuatan[];
}

/** null = tidak ada atau bukan milik pemanggil. */
export async function bacaLatihan(pemilik: Pemilik, sesiId: string): Promise<SesiMuatan | null | "gagal"> {
  const s = await ambilSesi(pemilik, sesiId);
  if (s === "gagal" || s === null) return s;
  const soal = await muatSoal(s.jawaban);
  if (soal === "gagal") return "gagal";
  const { id, subtes_id, subtes_nama, status, jumlah_soal } = s.sesi;
  return { sesiId: id, subtes: { id: subtes_id, nama: subtes_nama }, status, jumlahSoal: jumlah_soal, soal };
}

/** Ringkasan sesi tanpa isi soal dan kunci: satu pemanggilan RPC. */
export interface RingkasanSesi {
  sesiId: string;
  subtes: { id: string; nama: string };
  benar: number;
  total: number;
}

/** null = tidak ada atau bukan milik pemanggil. Tidak memuat soal maupun kunci jawaban. */
export async function ringkasanSesi(pemilik: Pemilik, sesiId: string): Promise<RingkasanSesi | null | "gagal"> {
  const s = await ambilSesi(pemilik, sesiId);
  if (s === "gagal" || s === null) return s;
  const { id, subtes_id, subtes_nama, jumlah_soal } = s.sesi;
  return {
    sesiId: id,
    subtes: { id: subtes_id, nama: subtes_nama },
    benar: s.jawaban.filter((j) => j.dijawab && j.benar === true).length,
    total: jumlah_soal,
  };
}

export type HasilJawab =
  | { status: "dicatat"; selesai: boolean; soal: SoalMuatan }
  | { status: "tidak_ditemukan" | "sudah_dijawab" | "jawaban_tidak_valid" };

export async function jawabLatihan(
  pemilik: Pemilik,
  sesiId: string,
  soalId: string,
  mentah: unknown,
): Promise<HasilJawab | "gagal"> {
  const s = await ambilSesi(pemilik, sesiId);
  if (s === "gagal") return "gagal";
  const baris = s?.jawaban.find((j) => j.soal_id === soalId);
  if (!baris) return { status: "tidak_ditemukan" };
  if (baris.dijawab) return { status: "sudah_dijawab" };

  const { data, error } = await supabaseServer
    .from("soal_bank")
    .select("tipe, konten, kunci, aturan_skor, bobot")
    .eq("id", soalId)
    .maybeSingle();
  if (error || !data) {
    console.error("[latihan] baca kunci gagal:", error);
    return "gagal";
  }
  const soal = data as { tipe: string; konten: unknown; kunci: unknown; aturan_skor: string | null; bobot: number | string | null };

  const jawaban = bersihkanJawaban(soal.tipe, soal.konten, mentah);
  if (!jawaban) return { status: "jawaban_tidak_valid" };

  let benar: boolean;
  try {
    benar = nilaiJawaban(soal, jawaban).benar;
  } catch (galat) {
    console.error(`[latihan] penilaian soal ${soalId} gagal:`, galat);
    return "gagal";
  }

  const catat = await rpc<{ selesai: boolean }>("latihan_catat_jawaban", {
    p_sesi_id: sesiId,
    ...argPemilik(pemilik),
    p_soal_id: soalId,
    p_jawaban: jawaban,
    p_benar: benar,
  });
  if (catat === "gagal") return "gagal";
  if (catat.status === "sudah_dijawab" || catat.status === "tidak_ditemukan") return { status: catat.status };
  if (catat.status !== "dicatat") return "gagal";

  // Kunci baru dibuka sesudah jawaban benar-benar tercatat.
  const muatan = await muatSoal([{ ...baris, jawaban, benar, dijawab: true }]);
  if (muatan === "gagal") return "gagal";
  return { status: "dicatat", selesai: catat.selesai === true, soal: muatan[0] };
}

export async function klaimLatihanAnon(
  anonId: string,
  userId: string,
): Promise<{ dipindahkan: number; tersisa: number; terpakai: number } | "gagal"> {
  const r = await rpc<{ dipindahkan: number; tersisa: number; terpakai: number }>("latihan_klaim_anon", {
    p_anon_id: anonId,
    p_user_id: userId,
    p_batas_total: KUOTA_LATIHAN.TOTAL,
  });
  if (r === "gagal" || r.status !== "diklaim") return "gagal";
  return { dipindahkan: r.dipindahkan ?? 0, tersisa: r.tersisa ?? 0, terpakai: r.terpakai ?? 0 };
}
