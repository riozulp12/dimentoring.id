/**
 * Aturan Ruang Mentor, modul MURNI (tanpa Supabase/Next) supaya bisa dites. Akses data lewat `Deps`
 * (isi nyatanya di lib/ruangMentor/data.ts). Semua penolakan izin = 404 supaya keberadaan tidak bocor.
 * Urutan setiap pembukaan: izin -> batas laju -> tulis log -> baru data. Gagal tulis log = tolak.
 */

export const BATAS_PDF_BYTE = 10 * 1024 * 1024;
export const SOAL_PER_HALAMAN = 10;
export const JENDELA_DETIK = 600;
export const BATAS_LAJU = { pembahasan: 60, materi: 30, soal_daftar: 120 } as const;
/** Umur "tiket" pembukaan materi: bytes hanya bisa diambil sesaat sesudah pembukaan tercatat. */
export const BERLAKU_BUKA_DETIK = 300;

export type Jenis = keyof typeof BATAS_LAJU;
export type Peran = "mentor" | "admin";
export interface Sesi {
  userId: string;
  role: string;
}
export interface Subtes {
  id: string;
  nama: string;
  kategori: string;
}
export interface KelasRingkas {
  id: string;
  tampilDiKatalog: boolean;
  /** Pendaftaran lunas yang belum keluar; `selesai` = semua sesinya sudah terkonfirmasi. */
  pendaftaran: { selesai: boolean }[];
}
export interface Materi {
  id: string;
  subtesId: string;
  judul: string;
  path: string;
}

export interface DepsIzin {
  peranAktif(userId: string, peran: Peran): Promise<boolean | "gagal">;
  /** Baris kelas_subtes_mentor milik mentor ini. */
  pasanganMentor(mentorId: string): Promise<{ kelasId: string; subtesId: string }[] | "gagal">;
  kelas(ids: string[]): Promise<KelasRingkas[] | "gagal">;
}
export interface DepsBuka extends DepsIzin {
  /** false = batas terlampaui. */
  catatLaju(kunci: string, batas: number, jendelaDetik: number): Promise<boolean | "gagal">;
  /** id baris log, atau "gagal". */
  tulisLog(baris: { pembuka_user_id: string; pembuka_peran: Peran; jenis: Jenis; objek_id: string; subtes_id: string }): Promise<string | "gagal">;
}

export type Tolakan = { status: "ditolak" | "gagal" | "dibatasi" };
const DITOLAK = { status: "ditolak" } as const;
const GAGAL = { status: "gagal" } as const;

/** Kelas aktif = masih ditawarkan di katalog, ATAU masih ada siswa lunas yang belum keluar dan belum selesai. */
export const kelasMasihAktif = (k: KelasRingkas) => k.tampilDiKatalog || k.pendaftaran.some((p) => !p.selesai);

export const isUuid = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** SATU-SATUNYA aturan izin: admin = semua subtes; mentor = subtes pasangannya di kelas yang masih aktif. */
export async function subtesDiizinkan(
  sesi: Sesi | null,
  deps: DepsIzin,
): Promise<{ status: "boleh"; peran: Peran; subtes: Set<string> | "semua" } | Tolakan> {
  if (!sesi || (sesi.role !== "mentor" && sesi.role !== "admin")) return DITOLAK;
  const peran: Peran = sesi.role;
  const aktif = await deps.peranAktif(sesi.userId, peran);
  if (aktif === "gagal") return GAGAL;
  if (!aktif) return DITOLAK;
  if (peran === "admin") return { status: "boleh", peran, subtes: "semua" };
  const pasangan = await deps.pasanganMentor(sesi.userId);
  if (pasangan === "gagal") return GAGAL;
  if (pasangan.length === 0) return { status: "boleh", peran, subtes: new Set() };
  const kelas = await deps.kelas([...new Set(pasangan.map((p) => p.kelasId))]);
  if (kelas === "gagal") return GAGAL;
  const hidup = new Set(kelas.filter(kelasMasihAktif).map((k) => k.id));
  return { status: "boleh", peran, subtes: new Set(pasangan.filter((p) => hidup.has(p.kelasId)).map((p) => p.subtesId)) };
}

export async function izinSubtes(sesi: Sesi | null, subtesId: string, deps: DepsIzin): Promise<{ status: "boleh"; peran: Peran } | Tolakan> {
  if (!isUuid(subtesId)) return DITOLAK;
  const izin = await subtesDiizinkan(sesi, deps);
  if (izin.status !== "boleh") return izin;
  return izin.subtes === "semua" || izin.subtes.has(subtesId) ? { status: "boleh", peran: izin.peran } : DITOLAK;
}

/** Izin + batas laju + log untuk satu pembukaan. */
export async function catatPembukaan(
  sesi: Sesi | null,
  jenis: Jenis,
  subtesId: string,
  objekId: string,
  deps: DepsBuka,
): Promise<{ status: "boleh"; logId: string; peran: Peran } | Tolakan> {
  const izin = await izinSubtes(sesi, subtesId, deps);
  if (izin.status !== "boleh") return izin;
  const laju = await deps.catatLaju(`ruang-mentor-${jenis}:${sesi!.userId}`, BATAS_LAJU[jenis], JENDELA_DETIK);
  if (laju === "gagal") return GAGAL;
  if (!laju) return { status: "dibatasi" };
  const logId = await deps.tulisLog({
    pembuka_user_id: sesi!.userId,
    pembuka_peran: izin.peran,
    jenis,
    objek_id: objekId,
    subtes_id: subtesId,
  });
  return logId === "gagal" ? GAGAL : { status: "boleh", logId, peran: izin.peran };
}

export const KODE_TOLAKAN = { ditolak: 404, gagal: 500, dibatasi: 429 } as const;
export const PESAN_TOLAKAN = {
  ditolak: "Tidak ditemukan.",
  gagal: "Gagal memproses. Coba lagi nanti.",
  dibatasi: "Terlalu banyak dibuka. Coba lagi beberapa menit lagi.",
} as const;

const TANPA_CACHE = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };
export const json = (isi: Record<string, unknown>, status = 200) =>
  Response.json({ success: status < 400, ...isi }, { status, headers: TANPA_CACHE });
export const jsonTolak = (t: Tolakan) => json({ error: PESAN_TOLAKAN[t.status] }, KODE_TOLAKAN[t.status]);

/** Mentor tidak boleh melihat soal HOTS di Ruang Mentor (daftar maupun pembahasan); admin melihat semua. */
export const bolehLihatTingkat = (peran: string, tingkat: string) => peran === "admin" || tingkat !== "hots";

export interface DepsPembahasan<T> extends DepsBuka {
  /** Hanya soal terbit; TANPA kunci dan pembahasan. */
  soalTerbit(soalId: string): Promise<{ subtesId: string; tingkat: string } | null | "gagal">;
  isiPembahasan(soalId: string): Promise<T | "gagal">;
}

export async function layaniPembahasan<T>(sesi: Sesi | null, soalId: unknown, deps: DepsPembahasan<T>): Promise<Response> {
  if (!sesi || !isUuid(soalId)) return jsonTolak(DITOLAK);
  const soal = await deps.soalTerbit(soalId);
  if (soal === "gagal") return jsonTolak(GAGAL);
  // Soal yang tidak boleh dilihat diperlakukan sama dengan soal yang tidak ada (tanpa log).
  if (!soal || !bolehLihatTingkat(sesi.role, soal.tingkat)) return jsonTolak(DITOLAK);
  const buka = await catatPembukaan(sesi, "pembahasan", soal.subtesId, soalId, deps);
  if (buka.status !== "boleh") return jsonTolak(buka);
  const isi = await deps.isiPembahasan(soalId);
  return isi === "gagal" ? jsonTolak(GAGAL) : json({ pembahasan: isi });
}

export interface DepsMateri extends DepsBuka {
  /** Hanya materi terbit yang tidak diarsipkan. */
  materiTerbit(id: string): Promise<Materi | null | "gagal">;
}
export interface DepsBerkas extends DepsMateri {
  bukaSah(logId: string, userId: string, materiId: string, sejak: Date): Promise<boolean | "gagal">;
  unduh(path: string): Promise<Blob | "gagal">;
}

export async function bukaMateri(
  sesi: Sesi | null,
  subtesId: string,
  materiId: string,
  deps: DepsMateri,
): Promise<{ status: "boleh"; materi: Materi; logId: string } | Tolakan> {
  if (!sesi || !isUuid(materiId)) return DITOLAK;
  const materi = await deps.materiTerbit(materiId);
  if (materi === "gagal") return GAGAL;
  if (!materi || materi.subtesId !== subtesId) return DITOLAK;
  const buka = await catatPembukaan(sesi, "materi", materi.subtesId, materi.id, deps);
  return buka.status === "boleh" ? { status: "boleh", materi, logId: buka.logId } : buka;
}

/** Bytes PDF untuk penampil. Butuh tiket (id log pembukaan milik akun ini), jadi alamatnya tidak bisa dibuka langsung. */
export async function layaniBerkas(sesi: Sesi | null, materiId: string, tiket: string | null, deps: DepsBerkas): Promise<Response> {
  if (!sesi || !isUuid(materiId) || !isUuid(tiket)) return jsonTolak(DITOLAK);
  const materi = await deps.materiTerbit(materiId);
  if (materi === "gagal") return jsonTolak(GAGAL);
  if (!materi) return jsonTolak(DITOLAK);
  const izin = await izinSubtes(sesi, materi.subtesId, deps);
  if (izin.status !== "boleh") return jsonTolak(izin);
  const sah = await deps.bukaSah(tiket, sesi.userId, materi.id, new Date(Date.now() - BERLAKU_BUKA_DETIK * 1000));
  if (sah === "gagal") return jsonTolak(GAGAL);
  if (!sah) return jsonTolak(DITOLAK);
  const berkas = await deps.unduh(materi.path);
  if (berkas === "gagal") return jsonTolak(GAGAL);
  return new Response(berkas.stream(), {
    headers: {
      ...TANPA_CACHE,
      "Content-Type": "application/pdf",
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

// ---------- unggahan Admin ----------

/** Nama berkas tanpa folder dan karakter aneh; null bila bukan .pdf. Hanya untuk judul bawaan, bukan path. */
export function sanitasiNamaPdf(nama: unknown): string | null {
  if (typeof nama !== "string") return null;
  const dasar = (nama.split(/[\\/]/).pop() ?? "").replace(/[^\p{L}\p{N} ._()-]/gu, "").trim();
  return /\.pdf$/i.test(dasar) && dasar.length > 4 ? dasar.slice(-150) : null;
}

export function periksaPermintaanUnggah(nama: unknown, ukuran: unknown): { ok: true; nama: string } | { ok: false; error: string; status: number } {
  const bersih = sanitasiNamaPdf(nama);
  if (!bersih) return { ok: false, error: "Hanya berkas .pdf yang diterima.", status: 400 };
  if (typeof ukuran !== "number" || !(ukuran > 0)) return { ok: false, error: "Berkas kosong.", status: 400 };
  if (ukuran > BATAS_PDF_BYTE) return { ok: false, error: "Berkas terlalu besar (maks. 10 MB).", status: 413 };
  return { ok: true, nama: bersih };
}

/** Pemeriksaan isi SESUDAH berkas ada di Storage: ukuran asli dan magic bytes %PDF-. */
export async function periksaIsiPdf(berkas: Blob): Promise<string | null> {
  if (berkas.size > BATAS_PDF_BYTE) return "Berkas terlalu besar (maks. 10 MB).";
  const awal = new TextDecoder("latin1").decode(await berkas.slice(0, 5).arrayBuffer());
  return awal === "%PDF-" ? null : "Isi berkas bukan PDF.";
}

export interface MasukanMateri {
  subtesId: string;
  path: string;
  judul: string;
  deskripsi: string | null;
  urutan: number;
}

export interface DepsSimpan {
  unduh(path: string): Promise<Blob | "gagal">;
  hapus(path: string): Promise<void>;
  /** "ganda" = path ini sudah tercatat (berkasnya dipakai, jangan dihapus). */
  sisip(baris: Record<string, unknown>): Promise<"ok" | "ganda" | "gagal">;
}

export const rapikanJudul = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 150) : "");
export const rapikanDeskripsi = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 1000) : null);
export const rapikanUrutan = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 100000 ? v : 0);

/** Path selalu buatan server: <subtesId>/<uuid>.pdf. */
export function pathSah(path: unknown, subtesId: string): path is string {
  if (typeof path !== "string") return false;
  const [folder, berkas, lebih] = path.split("/");
  return lebih === undefined && folder === subtesId && Boolean(berkas?.endsWith(".pdf")) && isUuid(berkas.slice(0, -4));
}

/** Langkah kedua unggahan: periksa berkas yang SUDAH ada di Storage, baru catat barisnya. Berkas tidak sah dibuang. */
export async function simpanUnggahan(adminId: string, m: MasukanMateri, deps: DepsSimpan): Promise<Response> {
  const berkas = await deps.unduh(m.path);
  if (berkas === "gagal") return json({ error: "Berkas belum terunggah. Coba lagi." }, 400);
  const salah = await periksaIsiPdf(berkas);
  if (salah) {
    await deps.hapus(m.path);
    return json({ error: salah }, 400);
  }
  const hasil = await deps.sisip({
    subtes_id: m.subtesId,
    judul: m.judul,
    deskripsi: m.deskripsi,
    urutan: m.urutan,
    path_storage: m.path,
    ukuran_bytes: berkas.size,
    diunggah_oleh: adminId,
  });
  if (hasil === "ganda") return json({ error: "Berkas ini sudah tersimpan." }, 409);
  if (hasil === "gagal") {
    // Tidak tercatat = berkas yatim di Storage.
    await deps.hapus(m.path);
    return json({ error: "Gagal menyimpan materi. Unggah ulang berkasnya." }, 500);
  }
  return json({});
}
