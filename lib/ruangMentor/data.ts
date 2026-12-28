import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { cookies } from "next/headers";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { hasRoleAktif } from "@/lib/admin/enrollmentManual";
import { urlGambarSoal } from "@/lib/admin/mediaSoal";
import { blokAman } from "@/lib/latihan/server";
import { catatLaju } from "@/lib/latihan/http";
import { susunSoal, type SoalMuatan } from "@/lib/latihan/muatan";
import { getProgresSesiPerPendaftaran } from "@/lib/shared/progresSesiData";
import { urutkanSubtes } from "@/lib/shared/studio-soal/penugasan";
import type { BlokStimulus } from "@/lib/shared/studio-soal/tipe";
import { SOAL_PER_HALAMAN, type DepsBerkas, type DepsPembahasan, type KelasRingkas, type Peran, type Subtes } from "@/lib/ruangMentor/inti";

export const BUCKET_MATERI = "materi-subtes";

export const sesiSaatIni = async () => bacaSesi((await cookies()).get(SESSION_COOKIE_NAME)?.value);

function galat(apa: string, error: unknown): "gagal" {
  console.error(`[ruang-mentor] ${apa} gagal:`, error);
  return "gagal";
}

async function kelas(ids: string[]): Promise<KelasRingkas[] | "gagal"> {
  const [k, e] = await Promise.all([
    supabaseServer.from("kelas").select("id, tampil_di_katalog, jumlah_sesi").in("id", ids),
    supabaseServer.from("enrollments").select("id, kelas_id").in("kelas_id", ids).eq("status_pembayaran", "lunas").is("tanggal_keluar", null),
  ]);
  if (k.error || e.error) return galat("baca kelas", k.error ?? e.error);
  const daftar = (k.data ?? []) as { id: string; tampil_di_katalog: boolean; jumlah_sesi: number | null }[];
  const daftarDaftar = (e.data ?? []) as { id: string; kelas_id: string }[];
  const jumlah = new Map(daftar.map((x) => [x.id, x.jumlah_sesi]));
  const progres = await getProgresSesiPerPendaftaran(daftarDaftar.map((p) => ({ id: p.id, jumlahSesi: jumlah.get(p.kelas_id) ?? null })));
  return daftar.map((x) => ({
    id: x.id,
    tampilDiKatalog: x.tampil_di_katalog,
    pendaftaran: daftarDaftar.filter((p) => p.kelas_id === x.id).map((p) => ({ selesai: progres.get(p.id)?.selesai === true })),
  }));
}

export interface PembahasanSoal {
  tipe: string;
  konten: Record<string, unknown>;
  media: SoalMuatan["media"];
  kunci: unknown;
  pembahasan: string;
}

export const depsRuang: DepsBerkas & DepsPembahasan<PembahasanSoal> = {
  peranAktif: hasRoleAktif,
  async pasanganMentor(mentorId) {
    const { data, error } = await supabaseServer.from("kelas_subtes_mentor").select("kelas_id, subtes_id").eq("mentor_id", mentorId);
    if (error) return galat("baca kelas_subtes_mentor", error);
    return (data ?? []).map((r) => ({ kelasId: r.kelas_id as string, subtesId: r.subtes_id as string }));
  },
  kelas,
  catatLaju,
  async tulisLog(baris) {
    const { data, error } = await supabaseServer.from("ruang_mentor_log").insert(baris).select("id").single();
    return error || !data ? galat("tulis log", error) : (data.id as string);
  },
  async soalTerbit(soalId) {
    const { data, error } = await supabaseServer
      .from("soal_bank")
      .select("subtes_id, tingkat_kesulitan")
      .eq("id", soalId)
      .eq("status", "terpublikasi")
      .maybeSingle();
    if (error) return galat("baca soal", error);
    return data ? { subtesId: data.subtes_id as string, tingkat: data.tingkat_kesulitan as string } : null;
  },
  async isiPembahasan(soalId) {
    const { data, error } = await supabaseServer
      .from("soal_bank")
      .select("id, tipe, redaksi, konten, kunci, pembahasan")
      .eq("id", soalId)
      .eq("status", "terpublikasi")
      .single();
    if (error || !data) return galat("baca pembahasan", error);
    const { soal, mediaPerlu } = susunSoal({
      soalId,
      urutan: 1,
      tipe: data.tipe as string,
      redaksi: data.redaksi as string,
      konten: data.konten,
      bacaan: null,
      hasil: { jawaban: null, benar: false, kunci: data.kunci, pembahasan: (data.pembahasan as string) ?? "" },
    });
    return {
      tipe: soal.tipe,
      konten: soal.konten,
      media: await urlGambarSoal(mediaPerlu),
      kunci: soal.hasil!.kunci,
      pembahasan: soal.hasil!.pembahasan,
    };
  },
  async materiTerbit(id) {
    const { data, error } = await supabaseServer
      .from("materi_subtes")
      .select("id, subtes_id, judul, path_storage")
      .eq("id", id)
      .eq("status", "terbit")
      .is("diarsipkan_pada", null)
      .maybeSingle();
    if (error) return galat("baca materi", error);
    return data ? { id: data.id, subtesId: data.subtes_id, judul: data.judul, path: data.path_storage } : null;
  },
  async bukaSah(logId, userId, materiId, sejak) {
    const { data, error } = await supabaseServer
      .from("ruang_mentor_log")
      .select("id")
      .eq("id", logId)
      .eq("pembuka_user_id", userId)
      .eq("jenis", "materi")
      .eq("objek_id", materiId)
      .gte("dibuka_pada", sejak.toISOString())
      .maybeSingle();
    return error ? galat("periksa tiket", error) : Boolean(data);
  },
  async unduh(path) {
    const { data, error } = await supabaseServer.storage.from(BUCKET_MATERI).download(path);
    return error || !data ? galat("unduh materi", error) : data;
  },
};

export async function daftarSubtes(boleh: Set<string> | "semua"): Promise<Subtes[] | "gagal"> {
  if (boleh !== "semua" && boleh.size === 0) return [];
  const q = supabaseServer.from("subtes").select("id, nama, kategori");
  const { data, error } = await (boleh === "semua" ? q : q.in("id", [...boleh]));
  return error ? galat("baca subtes", error) : urutkanSubtes((data ?? []) as Subtes[]);
}

/** Daftar soal terbit TANPA kunci dan pembahasan (kolomnya tidak pernah dipilih). Panggil SESUDAH pembukaan tercatat. */
export async function daftarSoal(subtesId: string, halaman: number, peran: Peran): Promise<{ soal: SoalMuatan[]; total: number } | "gagal"> {
  const dari = (halaman - 1) * SOAL_PER_HALAMAN;
  let kueri = supabaseServer
    .from("soal_bank")
    .select("id, tipe, redaksi, konten, stimulus_id", { count: "exact" })
    .eq("subtes_id", subtesId)
    .eq("status", "terpublikasi");
  // Disaring di kueri supaya total dan halaman ikut; bacaan hanya diambil dari soal yang lolos.
  if (peran !== "admin") kueri = kueri.neq("tingkat_kesulitan", "hots");
  const s = await kueri
    .order("created_at")
    .order("id")
    .range(dari, dari + SOAL_PER_HALAMAN - 1);
  if (s.error) return galat("daftar soal", s.error);
  const baris = (s.data ?? []) as { id: string; tipe: string; redaksi: string; konten: unknown; stimulus_id: string | null }[];
  const idBacaan = [...new Set(baris.flatMap((b) => (b.stimulus_id ? [b.stimulus_id] : [])))];
  const bacaan = new Map<string, BlokStimulus[]>();
  if (idBacaan.length > 0) {
    const r = await supabaseServer.from("soal_stimulus").select("id, konten").in("id", idBacaan);
    if (r.error) return galat("daftar bacaan", r.error);
    for (const x of (r.data ?? []) as { id: string; konten?: { blok?: unknown } }[]) bacaan.set(x.id, blokAman(x.konten?.blok));
  }
  const susunan = baris.map((b, i) =>
    susunSoal({
      soalId: b.id,
      urutan: dari + i + 1,
      tipe: b.tipe,
      redaksi: b.redaksi,
      konten: b.konten,
      bacaan: b.stimulus_id ? (bacaan.get(b.stimulus_id) ?? null) : null,
      hasil: null,
    }),
  );
  const url = await urlGambarSoal(susunan.flatMap((x) => x.mediaPerlu));
  return {
    total: s.count ?? 0,
    soal: susunan.map(({ soal, mediaPerlu }) => ({
      ...soal,
      media: Object.fromEntries(mediaPerlu.flatMap((id) => (url[id] ? [[id, url[id]]] : []))),
    })),
  };
}

export interface MateriRingkas {
  id: string;
  judul: string;
  deskripsi: string | null;
}

export async function daftarMateri(subtesId: string): Promise<MateriRingkas[] | "gagal"> {
  const { data, error } = await supabaseServer
    .from("materi_subtes")
    .select("id, judul, deskripsi")
    .eq("subtes_id", subtesId)
    .eq("status", "terbit")
    .is("diarsipkan_pada", null)
    .order("urutan")
    .order("dibuat_pada");
  return error ? galat("daftar materi", error) : ((data ?? []) as MateriRingkas[]);
}

export async function namaPengguna(userId: string): Promise<string | "gagal"> {
  const { data, error } = await supabaseServer.from("users").select("nama").eq("id", userId).single();
  return error || !data ? galat("baca nama", error) : (data.nama as string);
}
