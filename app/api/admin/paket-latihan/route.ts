import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdminAktif, SESSION_COOKIE_NAME } from "@/lib/admin/enrollmentManual";
import { bacaProduk } from "@/lib/admin/paketLatihan";
import {
  akhirTanggalWib,
  cekBentrok,
  PESAN_TANGGAL_LAMPAU,
  periksaIsian,
  periksaPaketBaru,
  tanggalSah,
} from "@/lib/shared/latihan/paket";

const KOLOM_ISIAN = [
  ["nama", "nama"],
  ["hargaNormal", "harga_normal"],
  ["hargaDiskon", "harga_diskon"],
  ["berlakuSampai", "berlaku_sampai"],
  ["dijualMulai", "dijual_mulai"],
  ["dijualSampai", "dijual_sampai"],
  ["durasiMinimumHari", "durasi_minimum_hari"],
  ["aktif", "aktif"],
] as const;

/**
 * POST /api/admin/paket-latihan { aksi, ... } — semua perubahan Paket Latihan lewat RPC
 * (db/add_latihan_akses.sql, db/add_latihan_paket_daftar.sql), yang mencatat log_paket_latihan dalam transaksi yang sama.
 * Aksi: penjualan, jumlah_soal, buat_produk, simpan_produk, hapus_produk, beri_akses, cabut_akses.
 */
const POLA_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v: unknown): v is string => typeof v === "string" && POLA_ID.test(v);

const galat = (error: string, status: number) => NextResponse.json({ success: false, error }, { status });
const GAGAL = "Gagal menyimpan. Coba lagi nanti.";

const PESAN_STATUS: Record<string, [string, number]> = {
  bukan_admin: ["Cuma Admin yang bisa melakukan ini.", 403],
  tanggal_lampau: [PESAN_TANGGAL_LAMPAU, 409],
  bentrok: ["Sudah ada paket aktif untuk cakupan dan tingkat ini pada jendela penjualan yang sama.", 409],
  // Hanya muncul bila rollback db/add_latihan_3a_rollback.sql dipasang (penjaga harga lama kembali).
  harga_melanggar: [
    "Harga paket gabungan harus lebih murah daripada total harga satuan yang berlaku bersamaan (penjaga harga lama aktif kembali). Turunkan atau nonaktifkan paket gabungan itu dulu.",
    409,
  ],
  input_tidak_valid: ["Isian tidak valid.", 400],
  tidak_ditemukan: ["Data tidak ditemukan.", 404],
  alasan_wajib: ["Alasan wajib diisi.", 400],
  berakhir_lampau: ["Tanggal berakhir harus di masa depan.", 400],
  bukan_siswa: ["Akun itu bukan siswa aktif.", 400],
};
/** Keadaan sudah sesuai permintaan: dianggap berhasil. */
const BERHASIL = ["ok", "tidak_berubah", "sudah_ada", "sudah_dicabut"];

async function jalankan(nama: string, args: Record<string, unknown>) {
  const { data, error } = await supabaseServer.rpc(nama, args);
  const status = (data as { status?: string } | null)?.status ?? "";
  if (!error && BERHASIL.includes(status)) {
    const hasil = (data as { hasil?: unknown } | null)?.hasil;
    return NextResponse.json({ success: true, status, ...(typeof hasil === "string" ? { hasil } : {}) });
  }
  const baku = error ? undefined : PESAN_STATUS[status];
  // Pesan spesifik dari database (mis. nama paket yang bentrok) menggantikan pesan baku bila ada.
  const khusus = (data as { pesan?: unknown } | null)?.pesan;
  if (baku) return galat(typeof khusus === "string" && khusus ? khusus : baku[0], baku[1]);
  console.error(`[admin/paket-latihan] ${nama} gagal:`, error ?? data);
  return galat(GAGAL, 500);
}

function gagalBaca(error: unknown) {
  console.error("[admin/paket-latihan] baca produk gagal:", error);
  return galat(GAGAL, 500);
}

async function namaSubtesLatihan(): Promise<Map<string, string> | null> {
  const { data, error } = await supabaseServer.from("subtes").select("id, nama").in("kategori", ["tps", "literasi"]);
  if (error) return null;
  return new Map(((data ?? []) as { id: string; nama: string }[]).map((s) => [s.id, s.nama]));
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminAktif(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!auth.ok) return galat(auth.error, auth.status);
  const p_admin_id = auth.adminId;

  let body: Record<string, unknown>;
  try {
    body = ((await request.json()) ?? {}) as Record<string, unknown>;
  } catch {
    return galat("Body request harus JSON yang valid.", 400);
  }

  if (body.aksi === "penjualan") {
    if (typeof body.aktif !== "boolean") return galat("Isian tidak valid.", 400);
    return jalankan("latihan_simpan_penjualan", { p_admin_id, p_aktif: body.aktif });
  }

  if (body.aksi === "pengaturan_bayar") {
    // Angka bulat dalam batas yang sama dengan CHECK di basis data; SQL memeriksa ulang dan mencatat log. Hanya kunci yang dikirim diubah.
    const batas: Record<string, [number, number]> = {
      hargaBayarMinimum: [1, 10_000_000],
      ambangMetodeMurah: [0, 100_000_000],
      maksTagihanMenunggu: [1, 20],
    };
    const kolom: Record<string, string> = {
      hargaBayarMinimum: "harga_bayar_minimum",
      ambangMetodeMurah: "ambang_metode_murah",
      maksTagihanMenunggu: "maks_tagihan_menunggu",
    };
    const data: Record<string, unknown> = {};
    for (const [kunci, [min, maks]] of Object.entries(batas)) {
      if (body[kunci] === undefined) continue;
      const v = body[kunci];
      if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > maks) {
        return galat(`Nilai ${kunci} harus bilangan bulat ${min} sampai ${maks}.`, 400);
      }
      data[kolom[kunci]] = v;
    }
    if (body.batasiMetodeMurah !== undefined) {
      if (typeof body.batasiMetodeMurah !== "boolean") return galat("Isian tidak valid.", 400);
      data.batasi_metode_murah = body.batasiMetodeMurah;
    }
    if (Object.keys(data).length === 0) return galat("Tidak ada pengaturan yang dikirim.", 400);
    return jalankan("latihan_simpan_pengaturan_bayar", { p_admin_id, p_data: data });
  }

  if (body.aksi === "jumlah_soal") {
    const { subtesId, jumlah } = body;
    const sah = jumlah === null || (Number.isInteger(jumlah) && (jumlah as number) >= 1 && (jumlah as number) <= 50);
    if (!isId(subtesId) || !sah) return galat("Jumlah soal diisi 1 sampai 50.", 400);
    return jalankan("latihan_simpan_jumlah_soal", { p_admin_id, p_subtes_id: subtesId, p_jumlah: jumlah });
  }

  if (body.aksi === "buat_produk") {
    const nama = await namaSubtesLatihan();
    if (nama === null) return gagalBaca("subtes");
    const baru = periksaPaketBaru(body, new Set(nama.keys()));
    if ("pesan" in baru) return galat(baru.pesan, 400);
    const semua = await bacaProduk();
    if (semua === null) return gagalBaca("produk");
    const { cakupan, subtesId, subtesIds, tingkat, ...isian } = baru.data;
    const melanggar = cekBentrok([...semua, { ...isian, id: "baru", cakupan, subtesId, subtesIds, tingkat }]);
    if (melanggar) return galat(melanggar, 409);
    return jalankan("latihan_simpan_produk", {
      p_admin_id,
      p_produk_id: null,
      p_data: {
        nama: isian.nama,
        cakupan,
        tingkat,
        ...(cakupan === "subtes" ? { subtes_id: subtesId } : {}),
        ...(cakupan === "pilihan" ? { subtes_ids: subtesIds } : {}),
        harga_normal: isian.hargaNormal,
        harga_diskon: isian.hargaDiskon,
        dijual_mulai: isian.dijualMulai,
        dijual_sampai: isian.dijualSampai,
        aktif: isian.aktif,
      },
    });
  }

  if (body.aksi === "simpan_produk") {
    if (!isId(body.produkId)) return galat("Produk tidak valid.", 400);
    const semua = await bacaProduk();
    if (semua === null) return gagalBaca("produk");
    const lama = semua.find((p) => p.id === body.produkId);
    if (!lama) return galat("Produk tidak ditemukan.", 404);
    // Diperiksa sebagai gabungan nilai tersimpan + kiriman; yang diteruskan hanya kiriman.
    const isian = periksaIsian(body, lama);
    if ("pesan" in isian) return galat(isian.pesan, 400);
    const melanggar = cekBentrok(semua.map((p) => (p.id === lama.id ? { ...p, ...isian.data } : p)));
    if (melanggar) return galat(melanggar, 409);
    return jalankan("latihan_simpan_produk", {
      p_admin_id,
      p_produk_id: lama.id,
      p_data: Object.fromEntries(
        KOLOM_ISIAN.filter(([kunci]) => body[kunci] !== undefined).map(([kunci, kolom]) => [
          kolom,
          kunci === "nama" && typeof body.nama === "string" ? body.nama.trim() : body[kunci],
        ]),
      ),
    });
  }

  if (body.aksi === "hapus_produk") {
    if (!isId(body.produkId)) return galat("Produk tidak valid.", 400);
    return jalankan("latihan_hapus_produk", { p_admin_id, p_produk_id: body.produkId });
  }

  const alasan = typeof body.alasan === "string" ? body.alasan.trim().slice(0, 500) : "";

  if (body.aksi === "beri_akses") {
    const { userId, produkId, berakhir } = body;
    if (!isId(userId)) return galat("Pilih siswanya dulu.", 400);
    if (!isId(produkId)) return galat("Pilih produknya dulu.", 400);
    if (!tanggalSah(berakhir)) return galat("Isi tanggal berakhir.", 400);
    if (!alasan) return galat("Alasan wajib diisi.", 400);
    const { data, error } = await supabaseServer
      .from("paket_latihan_produk")
      .select("subtes_id, tingkat")
      .eq("id", produkId)
      .is("diarsipkan_pada", null)
      .maybeSingle();
    if (error) return gagalBaca(error);
    const produk = data as { subtes_id: string | null; tingkat: string } | null;
    if (!produk) return galat("Produk tidak ditemukan.", 404);
    return jalankan("latihan_beri_akses_admin", {
      p_admin_id,
      p_user_id: userId,
      p_subtes_id: produk.subtes_id,
      p_tingkat: produk.tingkat,
      p_berakhir_pada: akhirTanggalWib(berakhir),
      p_alasan: alasan,
      p_produk_id: produkId,
    });
  }

  if (body.aksi === "cabut_akses") {
    if (!isId(body.aksesId)) return galat("Akses tidak valid.", 400);
    if (!alasan) return galat("Alasan wajib diisi.", 400);
    return jalankan("latihan_cabut_akses", { p_admin_id, p_akses_id: body.aksesId, p_alasan: alasan });
  }

  return galat("Aksi tidak dikenal.", 400);
}
