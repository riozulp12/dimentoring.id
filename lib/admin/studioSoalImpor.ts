import "server-only";
import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { olahDocx, type GambarSiap, type HasilOlahDocx } from "@/lib/admin/docxIsi";
import { berawalanZip } from "@/lib/admin/docxZip";
import { saringKembar, sidikBerkas, type CiriGambar, type SoalBank } from "@/lib/admin/soalKembar";
import { BUCKET_MEDIA, BUCKET_STAGING, hapusBerkas, unggahGambar, type BarisMedia } from "@/lib/admin/mediaSoal";
import { mediaDariKonten } from "@/lib/shared/studio-soal/gambar";
import {
  bisaSimpan,
  susunImpor,
  type HasilImpor,
  type MasukanImpor,
  type SubtesImpor,
  type TopikImpor,
} from "@/lib/shared/studio-soal/impor";
import { BATAS_BYTE_DOCX } from "@/lib/shared/studio-soal/imporDocx";

/**
 * Sisi server unggah soal massal "Buatan Sendiri" (Admin), jalur CSV dan DOCX.
 * Hasil pratinjau dari klien TIDAK dipercaya: pratinjau & simpan sama-sama
 * menyusun ulang dari berkas yang diunggah, lewat susunImpor() yang sama.
 */

export const BATAS_BYTE_CSV = 2 * 1024 * 1024;
/** Sama dengan max-rows PostgREST: bank dibaca per halaman supaya tidak terpotong diam-diam. */
const UKURAN_HALAMAN = 1000;
const MAKS_PESAN = 500;
const POLA_NAMA_STAGING = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.docx$/;

export interface BodyImpor {
  soalCsv: string;
  bacaanCsv: string | null;
  namaBerkas: string;
  lewatiGalat: boolean;
}

export function parseBodyImpor(body: unknown): { ok: true; data: BodyImpor } | { ok: false; error: string } {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return { ok: false, error: "Permintaan tidak valid." };
  const b = body as Record<string, unknown>;
  if (typeof b.soalCsv !== "string" || b.soalCsv.trim() === "") return { ok: false, error: "Berkas soal.csv belum diunggah." };
  if (b.bacaanCsv !== undefined && b.bacaanCsv !== null && typeof b.bacaanCsv !== "string") {
    return { ok: false, error: "Berkas bacaan.csv tidak valid." };
  }
  const bacaanCsv = typeof b.bacaanCsv === "string" && b.bacaanCsv.trim() !== "" ? b.bacaanCsv : null;
  for (const [nama, isi] of [["soal.csv", b.soalCsv], ["bacaan.csv", bacaanCsv]] as const) {
    if (isi === null) continue;
    if (Buffer.byteLength(isi, "utf8") > BATAS_BYTE_CSV) return { ok: false, error: `${nama} terlalu besar (maks. 2 MB).` };
    if (isi.includes("�")) {
      return { ok: false, error: `${nama} bukan UTF-8. Di Excel pilih "CSV UTF-8 (Comma delimited)" saat menyimpan.` };
    }
  }
  const namaBerkas = typeof b.namaBerkas === "string" ? b.namaBerkas.trim().slice(0, 200) : "";
  return { ok: true, data: { soalCsv: b.soalCsv, bacaanCsv, namaBerkas: namaBerkas || "soal.csv", lewatiGalat: b.lewatiGalat === true } };
}

type MasukanBerkas = Pick<
  MasukanImpor,
  "soalCsv" | "bacaanCsv" | "soalBaris" | "bacaanBaris" | "bacaanBlok" | "soalGambar" | "galatTambahan"
>;

async function semuaBaris<T>(tabel: string, kolom: string, saring?: { kolom: string; bukan: string }): Promise<T[]> {
  const hasil: T[] = [];
  for (let dari = 0; ; dari += UKURAN_HALAMAN) {
    let q = supabaseServer.from(tabel).select(kolom);
    if (saring) q = q.neq(saring.kolom, saring.bukan);
    const { data, error } = await q.order("id").range(dari, dari + UKURAN_HALAMAN - 1);
    if (error) throw new Error(`${tabel}: ${error.message}`);
    hasil.push(...((data ?? []) as T[]));
    if ((data ?? []).length < UKURAN_HALAMAN) return hasil;
  }
}

type GambarLama = { id: string; mime: string; ukuran_byte: number; lebar: number; tinggi: number };

/** Soal di bank (semua penulis, semua status kecuali diarsipkan) beserta bacaan dan ciri gambarnya. */
async function muatBank() {
  const [soal, bacaan, media] = await Promise.all([
    semuaBaris<Omit<SoalBank, "bacaan"> & { stimulus_id: string | null }>(
      "soal_bank",
      "id, tipe, redaksi, konten, stimulus_id, status, penulis_id",
      { kolom: "status", bukan: "diarsipkan" },
    ),
    semuaBaris<{ id: string; konten: unknown }>("soal_stimulus", "id, konten"),
    semuaBaris<GambarLama>("soal_media", "id, mime, ukuran_byte, lebar, tinggi"),
  ]);
  const petaBacaan = new Map(bacaan.map((b) => [b.id, b.konten]));
  const bank: SoalBank[] = soal.map((s) => ({ ...s, bacaan: s.stimulus_id ? (petaBacaan.get(s.stimulus_id) ?? null) : null }));
  const penulis = [...new Set(bank.map((s) => s.penulis_id))];
  const nama = await supabaseServer.from("users").select("id, nama").in("id", penulis);
  if (nama.error) throw new Error(`users: ${nama.error.message}`);
  return { bank, media, namaPenulis: new Map((nama.data ?? []).map((u) => [u.id as string, u.nama as string])) };
}

const ciriBerkas = (g: { mime: string; lebar: number; tinggi: number }, byte: number) => `${g.mime} ${byte} ${g.lebar}x${g.tinggi}`;

const waktuWib = (iso: string) => {
  const format = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", ...o }).format(new Date(iso));
  return `${format({ day: "numeric", month: "long", year: "numeric" })} pukul ${format({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" })} WIB`;
};

const berkasSudahDiimpor = (dibuatPada: string, nama: string | null | undefined) =>
  NextResponse.json(
    { success: false, error: `Berkas ini sudah pernah diimpor pada ${waktuWib(dibuatPada)} oleh ${nama || "Admin lain"}.` },
    { status: 409 },
  );

/** Yang dibawa dari pemeriksaan ke penyimpanan: hash berkas + jumlah batch saat bank dibaca (penjaga balapan). */
export interface TandaImpor {
  sidikBerkas: string;
  jumlahBatch: number;
}

/**
 * Susun ulang dari berkas yang diunggah memakai data referensi terbaru dari database, tolak berkas yang
 * sudah pernah diimpor, dan buang butir kembar. Dipakai pratinjau DAN simpan.
 */
export async function susunImporDariDb(
  masukan: Partial<MasukanBerkas>,
  sidik: string,
  gambar: GambarSiap[] = [],
): Promise<{ ok: true; hasil: HasilImpor; tanda: TandaImpor } | { ok: false; respons: NextResponse }> {
  const gagal = (sebab: unknown) => {
    console.error("[admin/studio-soal/impor] gagal memuat referensi:", sebab);
    return { ok: false as const, respons: gagalReferensi() };
  };

  // Berkas kembar hanya bila batch lamanya masih punya soal yang tidak diarsipkan (yang dibuang sudah terhapus).
  const sama = await supabaseServer
    .from("soal_impor_batch")
    .select("id, admin_id, dibuat_pada")
    .eq("sidik_berkas", sidik)
    .order("dibuat_pada", { ascending: false });
  if (sama.error) return gagal(sama.error);
  if (sama.data?.length) {
    const hidup = await supabaseServer
      .from("soal_bank")
      .select("impor_batch_id")
      .in("impor_batch_id", sama.data.map((b) => b.id))
      .neq("status", "diarsipkan")
      .limit(1);
    if (hidup.error) return gagal(hidup.error);
    const batchHidup = sama.data.find((b) => b.id === hidup.data?.[0]?.impor_batch_id);
    if (batchHidup) {
      const u = await supabaseServer.from("users").select("nama").eq("id", batchHidup.admin_id).maybeSingle();
      return { ok: false, respons: berkasSudahDiimpor(batchHidup.dibuat_pada as string, u.data?.nama as string | undefined) };
    }
  }

  // Dihitung SEBELUM bank dibaca: batch yang masuk sesudahnya membuat database menolak simpan.
  const batch = await supabaseServer.from("soal_impor_batch").select("id", { count: "exact", head: true });
  if (batch.error) return gagal(batch.error);

  const [subtesRes, topikRes] = await Promise.all([
    supabaseServer.from("subtes").select("id, nama, kategori"),
    supabaseServer.from("soal_topik").select("id, subtes_id, nama"),
  ]);
  if (subtesRes.error || topikRes.error) return gagal(subtesRes.error ?? topikRes.error);
  let isiBank: Awaited<ReturnType<typeof muatBank>>;
  try {
    isiBank = await muatBank();
  } catch (e) {
    return gagal(e);
  }

  const hasil = susunImpor({
    soalCsv: masukan.soalCsv ?? "",
    bacaanCsv: masukan.bacaanCsv,
    soalBaris: masukan.soalBaris,
    bacaanBaris: masukan.bacaanBaris,
    bacaanBlok: masukan.bacaanBlok,
    soalGambar: masukan.soalGambar,
    galatTambahan: masukan.galatTambahan,
    subtes: (subtesRes.data ?? []) as SubtesImpor[],
    topik: (topikRes.data ?? []) as TopikImpor[],
    redaksiAda: isiBank.bank.map((s) => s.redaksi),
  });
  const peta = new Map([
    ...isiBank.media.map((m) => [m.id, ciriBerkas(m, m.ukuran_byte)] as const),
    ...gambar.map((g) => [g.media_id, ciriBerkas(g, g.data.length)] as const),
  ]);
  const ciri: CiriGambar = (id) => peta.get(id);
  return {
    ok: true,
    hasil: saringKembar(hasil, isiBank.bank, { ciri, namaPenulis: isiBank.namaPenulis }),
    tanda: { sidikBerkas: sidik, jumlahBatch: batch.count ?? 0 },
  };
}

export const gagalReferensi = () =>
  NextResponse.json({ success: false, error: "Data subtes belum bisa dimuat. Coba lagi sebentar lagi." }, { status: 500 });

/** Respons pratinjau (kunci jawaban ikut karena hanya Admin yang melihat layar ini). */
export function responsPratinjau(hasil: HasilImpor) {
  const cek = bisaSimpan(hasil, false);
  const cekLewati = bisaSimpan(hasil, true);
  return NextResponse.json({
    success: true,
    ringkasan: hasil.ringkasan,
    gambarBacaan: hasil.gambarBacaan,
    pratinjau: hasil.pratinjau,
    galat: hasil.galat.slice(0, MAKS_PESAN),
    peringatan: hasil.peringatan.slice(0, MAKS_PESAN),
    galatTerpotong: hasil.galat.length > MAKS_PESAN,
    bisaSimpan: cek.ok,
    bisaSimpanLewatiGalat: cekLewati.ok,
    alasanTidakBisa: cek.ok ? null : cek.alasan,
  });
}

/**
 * Simpan hasil susunImpor sebagai DRAF lewat RPC studio_soal_impor_unik (satu
 * transaksi berkunci, db/impor_tolak_kembar.sql). Gambar yang dipakai soal/bacaan yang disimpan diunggah ke Storage
 * dulu; bila RPC gagal, unggahannya dihapus lagi (best-effort).
 */
export async function simpanBatch(
  adminId: string,
  { hasil, tanda }: { hasil: HasilImpor; tanda: TandaImpor },
  namaBerkas: string,
  lewatiGalat: boolean,
  gambar: GambarSiap[] = [],
) {
  const cek = bisaSimpan(hasil, lewatiGalat);
  if (!cek.ok) return NextResponse.json({ success: false, error: cek.alasan }, { status: 422 });

  const dipakai = new Set([...hasil.soal, ...hasil.stimulus].flatMap((x) => mediaDariKonten(x.konten)));
  let media: BarisMedia[] = [];
  if (dipakai.size > 0) {
    const unggahan = await unggahGambar(gambar.filter((g) => dipakai.has(g.media_id)));
    if (!unggahan) {
      return NextResponse.json({ success: false, error: "Gambar belum bisa disimpan. Coba lagi sebentar lagi." }, { status: 500 });
    }
    media = unggahan;
  }

  const { data, error } = await supabaseServer.rpc("studio_soal_impor_unik", {
    p_admin_id: adminId,
    p_batch: {
      nama_berkas: namaBerkas,
      sidik_berkas: tanda.sidikBerkas,
      jumlah_batch_dilihat: tanda.jumlahBatch,
      jumlah_baris: hasil.ringkasan.jumlahBaris,
      jumlah_gagal: hasil.ringkasan.jumlahGalat,
      stimulus: hasil.stimulus,
      soal: hasil.soal,
      ...(media.length > 0 ? { media } : {}),
    },
  });
  const tersimpan = !error && (data as { status?: unknown } | null)?.status === "disimpan";
  if (!tersimpan) await hapusBerkas(BUCKET_MEDIA, media.map((m) => m.path));
  if (error) {
    console.error("[admin/studio-soal/impor/simpan] studio_soal_impor_unik failed:", error);
    return NextResponse.json({ success: false, error: "Soal belum tersimpan. Coba lagi sebentar lagi." }, { status: 500 });
  }

  const r = (data ?? {}) as {
    status?: unknown;
    batch_id?: unknown;
    jumlah_soal?: unknown;
    jumlah_stimulus?: unknown;
    dibuat_pada?: string;
    nama?: string;
  };
  switch (r.status) {
    case "disimpan":
      return NextResponse.json({
        success: true,
        batchId: r.batch_id,
        jumlahSoal: r.jumlah_soal,
        jumlahBacaan: r.jumlah_stimulus,
        jumlahDilewati: hasil.ringkasan.jumlahGalat,
        jumlahBacaanDilewati: hasil.ringkasan.jumlahBacaanDilewati,
        jumlahGambar: media.length,
        namaBerkas,
        kembar: hasil.kembar ?? [],
      });
    case "berkas_sudah":
      return berkasSudahDiimpor(String(r.dibuat_pada), r.nama);
    case "bank_berubah":
      return NextResponse.json(
        { success: false, error: "Ada impor lain yang baru saja tersimpan. Coba simpan lagi supaya soal kembar diperiksa ulang." },
        { status: 409 },
      );
    case "bukan_admin":
      return NextResponse.json({ success: false, error: "Cuma Admin yang bisa mengunggah soal." }, { status: 403 });
    case "terlalu_banyak":
      return NextResponse.json({ success: false, error: "Maksimal 300 soal per unggahan." }, { status: 422 });
    case "data_tidak_valid":
      console.error("[admin/studio-soal/impor/simpan] data ditolak database:", r);
      return NextResponse.json(
        { success: false, error: "Database menolak data unggahan, tidak ada soal yang tersimpan. Periksa berkasnya lalu coba lagi." },
        { status: 422 },
      );
    default:
      return NextResponse.json({ success: false, error: "Permintaan unggah tidak valid." }, { status: 400 });
  }
}

// ---------------------------------------------------------------------------
// DOCX (berkas diambil dari bucket impor-staging, bukan dari body permintaan)
// ---------------------------------------------------------------------------

export interface MasukanDocx {
  /** Lokasi berkas di bucket impor-staging. */
  path: string;
  namaBerkas: string;
  lewatiGalat: boolean;
  masukan: Extract<HasilOlahDocx, { ok: true }>["masukan"];
  gambar: GambarSiap[];
  /** SHA-256 byte berkas Word. */
  sidikBerkas: string;
}

/** Berkas staging hanya milik admin pembuatnya: "<adminId>/<uuid>.docx". */
export function pathStagingMilik(path: unknown, adminId: string): path is string {
  if (typeof path !== "string") return false;
  const [pemilik, nama, ...sisa] = path.split("/");
  return pemilik === adminId && sisa.length === 0 && POLA_NAMA_STAGING.test(nama ?? "");
}

/**
 * Body JSON { path, namaBerkas?, lewatiGalat? }: pastikan path milik admin ini,
 * unduh dari Storage, periksa ukuran & tanda ZIP "PK", lalu olahDocx() menolak isi
 * yang tidak didukung dan menguraikannya jadi baris perantara untuk susunImpor().
 * Mengembalikan NextResponse bila ditolak.
 */
export async function siapkanMasukanDocx(
  request: Request,
  adminId: string,
): Promise<{ ok: true; data: MasukanDocx } | { ok: false; respons: NextResponse }> {
  const tolak = (error: string, status: number) => ({ ok: false as const, respons: NextResponse.json({ success: false, error }, { status }) });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return tolak("Permintaan tidak valid.", 400);
  }
  const b = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  if (!pathStagingMilik(b.path, adminId)) return tolak("Berkas unggahan ini bukan milik Anda. Pilih berkasnya lagi.", 403);

  const unduh = await supabaseServer.storage.from(BUCKET_STAGING).download(b.path);
  if (unduh.error || !unduh.data) {
    console.error("[admin/studio-soal/impor] gagal mengunduh berkas staging:", unduh.error);
    return tolak("Berkas unggahan tidak ditemukan. Pilih berkasnya lalu periksa lagi.", 404);
  }
  if (unduh.data.size === 0) return tolak("Berkas kosong.", 400);
  if (unduh.data.size > BATAS_BYTE_DOCX) return tolak("Berkas terlalu besar (maks. 25 MB).", 413);

  const buffer = Buffer.from(await unduh.data.arrayBuffer());
  if (!berawalanZip(buffer)) return tolak("Berkas bukan dokumen Word (.docx) yang valid.", 400);

  const olah = await olahDocx(buffer);
  if (!olah.ok) return tolak(olah.error, olah.status);
  const namaBerkas = typeof b.namaBerkas === "string" ? b.namaBerkas.trim().slice(0, 200) : "";
  return {
    ok: true,
    data: {
      path: b.path,
      namaBerkas: namaBerkas || "soal.docx",
      lewatiGalat: b.lewatiGalat === true,
      masukan: olah.masukan,
      gambar: olah.media,
      sidikBerkas: sidikBerkas(buffer),
    },
  };
}
