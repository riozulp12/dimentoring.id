/**
 * PR 3b-1 (sisi aplikasi): fulfillment Paket Latihan di jalankanPascaLunas, antrean refund (rute siswa + rute Admin),
 * pencatatan anomali, dan tampilan. Aturan database (RPC-nya) diuji di db/test_latihan_3b1_DRYRUN.sql (PGlite).
 * Supabase tiruan di memori; RPC ditiru lewat rpcHandlers. Komponen dirender sungguhan di proses terpisah.
 *
 * Jalankan: npm test
 */
import "./helpers/envSupabaseUji";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { before, beforeEach, describe, it } from "node:test";
import { NextRequest } from "next/server";
import { buatFakeSupabase, type Db } from "./_fakeSupabase";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth/session";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [ADMIN, SISWA, SISWA_B, PAY, PAY_B, REQ, ANOM, KELAS, PROMO] = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(uuid);

let db: Db;
let fake: ReturnType<typeof buatFakeSupabase>;
let fulfill: typeof import("@/lib/payment/fulfillPayment");
let anomali: typeof import("@/lib/payment/anomali");
let ajukanRoute: typeof import("@/app/api/pembayaran/refund/route");
let adminRoute: typeof import("@/app/api/admin/refund-pembayaran/route");

before(async () => {
  const { supabaseServer } = await import("@/lib/supabase/server");
  (await import("./helpers/sesiUji")).izinkanSesiUji(supabaseServer);
  Object.assign(supabaseServer as unknown as Record<string, unknown>, {
    from: (t: string) => fake.from(t),
    rpc: (n: string, a: Record<string, unknown>) => fake.rpc(n, a),
  });
  fulfill = await import("@/lib/payment/fulfillPayment");
  anomali = await import("@/lib/payment/anomali");
  ajukanRoute = await import("@/app/api/pembayaran/refund/route");
  adminRoute = await import("@/app/api/admin/refund-pembayaran/route");
});

const catatanLog: string[] = [];
beforeEach(() => {
  db = {
    notifikasi: [],
    user_roles: [
      { user_id: ADMIN, role_type: "admin", status: "active" },
      { user_id: SISWA, role_type: "student", status: "active" },
    ],
    kode_promo: [{ id: PROMO, kode: "HEMAT", jumlah_terpakai: 0 }],
    enrollments: [],
    users: [],
  };
  fake = buatFakeSupabase(db);
  fake.rpcHandlers.latihan_batas_laju = () => ({ data: true, error: null });
  catatanLog.length = 0;
});

const rpcNama = () => fake.rpcLog.map((c) => c.nama);
const anomaliDicatat = () => fake.rpcLog.filter((c) => c.nama === "catat_pembayaran_anomali").map((c) => c.args.p_jenis);
const bayarPaket = (lain: Record<string, unknown> = {}) => ({ id: PAY, user_id: SISWA, item_type: "paket_latihan", item_id: uuid(50), status: "berhasil", kode_promo_id: null, ...lain });
const bayarKelas = () => ({ id: PAY, user_id: SISWA, item_type: "kelas", item_id: KELAS, status: "berhasil", kode_promo_id: PROMO });

describe("jalankanPascaLunas: item_type paket_latihan", () => {
  it("memanggil latihan_fulfill_pembayaran, MELEWATI referral, tidak menyentuh enrollments, memberi tahu siswa", async () => {
    fake.rpcHandlers.latihan_fulfill_pembayaran = () => ({ data: { status: "ok", diberikan: 1, sudah_ada: 0 }, error: null });
    await fulfill.jalankanPascaLunas(bayarPaket(), { pertamaKali: true });
    assert.deepEqual(rpcNama(), ["latihan_fulfill_pembayaran"]);
    assert.ok(!rpcNama().includes("konversi_referral"));
    assert.ok(!rpcNama().includes("enrollment_aktifkan_ulang"));
    assert.equal(fake.log.filter((l) => l.table === "enrollments").length, 0);
    assert.equal(db.notifikasi.length, 1);
    assert.equal(db.notifikasi[0].user_id, SISWA);
    assert.deepEqual(anomaliDicatat(), []);
  });

  it("run ulang (akses sudah ada): tidak mengirim pemberitahuan lagi", async () => {
    fake.rpcHandlers.latihan_fulfill_pembayaran = () => ({ data: { status: "ok", diberikan: 0, sudah_ada: 1 }, error: null });
    await fulfill.jalankanPascaLunas(bayarPaket(), { pertamaKali: false });
    assert.equal(db.notifikasi.length, 0);
  });

  it("promo lewat pakai_kode_promo (atomik), DULU sebelum akses; tabel kode_promo tidak ditulis dari TS", async () => {
    fake.rpcHandlers.pakai_kode_promo = () => ({ data: { status: "dihitung" }, error: null });
    fake.rpcHandlers.latihan_fulfill_pembayaran = () => ({ data: { status: "ok", diberikan: 1 }, error: null });
    await fulfill.jalankanPascaLunas(bayarPaket({ kode_promo_id: PROMO }), { pertamaKali: true });
    assert.deepEqual(rpcNama(), ["pakai_kode_promo", "latihan_fulfill_pembayaran"]);
    assert.deepEqual(fake.rpcLog[0].args, { p_kode_promo_id: PROMO, p_payment_id: PAY });
    assert.equal(fake.log.filter((l) => l.table === "kode_promo").length, 0);
    assert.equal(db.kode_promo[0].jumlah_terpakai, 0);
  });

  it("kuota promo penuh (melebihi_batas): akses TETAP diberikan, tidak melempar", async () => {
    fake.rpcHandlers.pakai_kode_promo = () => ({ data: { status: "melebihi_batas" }, error: null });
    fake.rpcHandlers.latihan_fulfill_pembayaran = () => ({ data: { status: "ok", diberikan: 1 }, error: null });
    await fulfill.jalankanPascaLunas(bayarPaket({ kode_promo_id: PROMO }), { pertamaKali: true });
    assert.ok(rpcNama().includes("latihan_fulfill_pembayaran"));
  });

  it("RPC promo gagal: melempar PascaLunasError, anomali fulfillment_gagal, akses TIDAK dicoba", async () => {
    fake.rpcHandlers.pakai_kode_promo = () => ({ data: null, error: { message: "x", code: "XX000" } });
    await assert.rejects(fulfill.jalankanPascaLunas(bayarPaket({ kode_promo_id: PROMO }), { pertamaKali: true }), fulfill.PascaLunasError);
    assert.deepEqual(anomaliDicatat(), ["fulfillment_gagal"]);
    assert.ok(!rpcNama().includes("latihan_fulfill_pembayaran"));
  });

  it("fulfillment gagal (galat RPC): melempar PascaLunasError (webhook 500) dan mencatat anomali", async () => {
    fake.rpcHandlers.latihan_fulfill_pembayaran = () => ({ data: null, error: { message: "x", code: "XX000" } });
    await assert.rejects(fulfill.jalankanPascaLunas(bayarPaket(), { pertamaKali: true }), fulfill.PascaLunasError);
    assert.deepEqual(anomaliDicatat(), ["fulfillment_gagal"]);
    assert.equal(db.notifikasi.length, 0);
  });

  it("fungsi SQL belum dipasang (PGRST202): melempar, bukan diam-diam menganggap berhasil", async () => {
    await assert.rejects(fulfill.jalankanPascaLunas(bayarPaket(), { pertamaKali: true }), fulfill.PascaLunasError);
    assert.deepEqual(anomaliDicatat(), ["fulfillment_gagal"]);
  });

  it("snapshot tidak valid: melempar; anomali dicatat oleh SQL (TS tidak menggandakan)", async () => {
    fake.rpcHandlers.latihan_fulfill_pembayaran = () => ({ data: { status: "snapshot_tidak_valid" }, error: null });
    await assert.rejects(fulfill.jalankanPascaLunas(bayarPaket(), { pertamaKali: true }), fulfill.PascaLunasError);
    assert.deepEqual(anomaliDicatat(), []);
  });

  it("status lain yang tak lazim (mis. belum_lunas): melempar dan mencatat anomali", async () => {
    fake.rpcHandlers.latihan_fulfill_pembayaran = () => ({ data: { status: "belum_lunas" }, error: null });
    await assert.rejects(fulfill.jalankanPascaLunas(bayarPaket(), { pertamaKali: true }), fulfill.PascaLunasError);
    assert.deepEqual(anomaliDicatat(), ["fulfillment_gagal"]);
  });

  it("payment sudah refunded: tidak ada akses, tidak melempar (tidak diulang webhook), tidak ada pemberitahuan", async () => {
    fake.rpcHandlers.latihan_fulfill_pembayaran = () => ({ data: { status: "refunded" }, error: null });
    await fulfill.jalankanPascaLunas(bayarPaket(), { pertamaKali: false });
    assert.equal(db.notifikasi.length, 0);
  });

  it("pencatatan anomali yang gagal tidak menutupi galat aslinya", async () => {
    fake.rpcHandlers.latihan_fulfill_pembayaran = () => ({ data: null, error: { message: "x", code: "XX000" } });
    fake.rpcHandlers.catat_pembayaran_anomali = () => ({ data: null, error: { message: "mati", code: "XX000" } });
    await assert.rejects(fulfill.jalankanPascaLunas(bayarPaket(), { pertamaKali: true }), fulfill.PascaLunasError);
  });
});

describe("jalankanPascaLunas: kelas (regresi)", () => {
  it("promo kelas lewat pakai_kode_promo bila tersedia; cara lama TIDAK jalan", async () => {
    fake.rpcHandlers.pakai_kode_promo = () => ({ data: { status: "dihitung" }, error: null });
    await assert.rejects(fulfill.jalankanPascaLunas(bayarKelas(), { pertamaKali: true }), /upsert enrollments/); // tiruan: upsert tanpa balikan
    assert.equal(db.kode_promo[0].jumlah_terpakai, 0);
    assert.equal(fake.log.filter((l) => l.table === "kode_promo").length, 0);
  });

  it("fungsi SQL belum ada: kelas memakai cara lama (jumlah_terpakai naik), referral tetap dipanggil, tidak melempar karena promo", async () => {
    await assert.rejects(fulfill.jalankanPascaLunas(bayarKelas(), { pertamaKali: true }), /upsert enrollments/);
    assert.equal(db.kode_promo[0].jumlah_terpakai, 1);
    assert.ok(rpcNama().includes("konversi_referral"));
  });

  it("beli ulang setelah refund: enrollment_aktifkan_ulang dipanggil SEBELUM upsert pendaftaran", async () => {
    fake.rpcHandlers.enrollment_aktifkan_ulang = () => ({ data: { status: "ok" }, error: null });
    await assert.rejects(fulfill.jalankanPascaLunas(bayarKelas(), { pertamaKali: true }), /upsert enrollments/);
    const i = fake.rpcLog.findIndex((c) => c.nama === "enrollment_aktifkan_ulang");
    assert.ok(i >= 0);
    assert.deepEqual(fake.rpcLog[i].args, { p_user_id: SISWA, p_kelas_id: KELAS, p_payment_id: PAY });
  });

  it("enrollment_aktifkan_ulang galat pada BEKAS REFUND: run gagal supaya dicoba ulang, pendaftaran tidak disentuh", async () => {
    db.enrollments.push({ user_id: SISWA, kelas_id: KELAS, alasan_keluar: "refund" });
    fake.rpcHandlers.enrollment_aktifkan_ulang = () => ({ data: null, error: { message: "x", code: "42501" } });
    await assert.rejects(fulfill.jalankanPascaLunas(bayarKelas(), { pertamaKali: true }), /enrollment_aktifkan_ulang/);
    assert.equal(fake.log.filter((l) => l.table === "enrollments").length, 0);
    assert.deepEqual(anomaliDicatat(), []);
  });

  it("enrollment_aktifkan_ulang galat pada pendaftaran BARU: dicatat (anomali) dan DILANJUTKAN seperti dulu (upsert pendaftaran dicoba)", async () => {
    fake.rpcHandlers.enrollment_aktifkan_ulang = () => ({ data: null, error: { message: "x", code: "42501" } });
    await assert.rejects(fulfill.jalankanPascaLunas(bayarKelas(), { pertamaKali: true }), /upsert enrollments/); // tiruan: upsert tanpa balikan
    assert.deepEqual(anomaliDicatat(), ["fulfillment_gagal"]);
    assert.ok(rpcNama().includes("konversi_referral"));
  });

  it("enrollment_aktifkan_ulang galat dan status pendaftaran tidak terbaca: diperlakukan sebagai bekas refund (gagal keras)", async () => {
    fake.rpcHandlers.enrollment_aktifkan_ulang = () => ({ data: null, error: { message: "x", code: "42501" } });
    fake.gagal.add("enrollments");
    await assert.rejects(fulfill.jalankanPascaLunas(bayarKelas(), { pertamaKali: true }), /enrollment_aktifkan_ulang/);
  });
});

describe("anomali.ts", () => {
  it("jenisAnomaliLunasTerlambat: refunded, gagal baru, gagal kedaluwarsa, status lain bukan anomali", () => {
    const sekarang = new Date("2026-12-15T12:00:00Z");
    const jam = (n: number) => new Date(sekarang.getTime() - n * 3600_000);
    assert.equal(anomali.jenisAnomaliLunasTerlambat("refunded", jam(1), sekarang), "lunas_setelah_refund");
    assert.equal(anomali.jenisAnomaliLunasTerlambat("gagal", jam(2), sekarang), "lunas_setelah_gagal");
    assert.equal(anomali.jenisAnomaliLunasTerlambat("gagal", jam(25), sekarang), "lunas_setelah_kedaluwarsa");
    assert.equal(anomali.jenisAnomaliLunasTerlambat("menunggu", jam(1), sekarang), null);
    assert.equal(anomali.jenisAnomaliLunasTerlambat("berhasil", jam(1), sekarang), null);
  });

  it("tutupAnomaliOtomatis: hanya memanggil RPC-nya, diam bila fungsi SQL belum ada, tidak pernah melempar", async () => {
    await anomali.tutupAnomaliOtomatis(PAY, "nominal_beda");
    assert.deepEqual(fake.rpcLog.map((c) => [c.nama, c.args.p_jenis]), [["tutup_anomali_otomatis", "nominal_beda"]]);
    fake.rpcHandlers.tutup_anomali_otomatis = () => {
      throw new Error("putus");
    };
    await anomali.tutupAnomaliOtomatis(PAY, "fulfillment_gagal");
  });

  it("catatAnomaliPembayaran tidak pernah melempar, juga bila RPC melempar", async () => {
    fake.rpcHandlers.catat_pembayaran_anomali = () => {
      throw new Error("putus");
    };
    await anomali.catatAnomaliPembayaran(PAY, "bayar_ganda", "x");
  });
});

// ---------------------------------------------------------------------------
// Rute siswa: POST /api/pembayaran/refund
// ---------------------------------------------------------------------------
function ajukan(peran: "student" | "admin" | null, body: unknown, userId = SISWA, headers: Record<string, string> = {}) {
  return ajukanRoute.POST(
    new NextRequest("http://localhost/api/pembayaran/refund", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        host: "localhost",
        origin: "http://localhost",
        ...(peran ? { cookie: `${SESSION_COOKIE_NAME}=${createSessionToken({ userId, role: peran })}` } : {}),
        ...headers,
      },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

describe("POST /api/pembayaran/refund (siswa)", () => {
  it("tanpa login 401; admin 403; lintas situs 403 — tanpa menyentuh database", async () => {
    assert.equal((await ajukan(null, { paymentId: PAY, alasan: "x" })).status, 401);
    assert.equal((await ajukan("admin", { paymentId: PAY, alasan: "x" }, ADMIN)).status, 403);
    assert.equal((await ajukan("student", { paymentId: PAY, alasan: "x" }, SISWA, { origin: "http://jahat.example" })).status, 403);
    assert.ok(!rpcNama().includes("refund_ajukan"));
  });

  it("kepemilikan: user_id ke RPC SELALU dari sesi, bukan dari body; pembayaran milik orang lain -> 404", async () => {
    fake.rpcHandlers.refund_ajukan = (a) =>
      a.p_user_id === SISWA ? { data: { status: "tidak_ditemukan" }, error: null } : { data: { status: "ok", item_type: "kelas" }, error: null };
    const res = await ajukan("student", { paymentId: PAY_B, alasan: "salah bayar", userId: SISWA_B, user_id: SISWA_B });
    assert.equal(res.status, 404);
    const panggilan = fake.rpcLog.find((c) => c.nama === "refund_ajukan")!;
    assert.deepEqual(panggilan.args, { p_payment_id: PAY_B, p_user_id: SISWA, p_alasan: "salah bayar" });
  });

  it("berhasil: 200, semua Admin aktif diberi tahu (tanpa nama siswa), siswa tidak", async () => {
    fake.rpcHandlers.refund_ajukan = () => ({ data: { status: "ok", permintaan_id: REQ, item_type: "paket_latihan" }, error: null });
    const res = await ajukan("student", { paymentId: PAY, alasan: "  terbayar dua kali  " });
    assert.equal(res.status, 200);
    assert.equal(fake.rpcLog.find((c) => c.nama === "refund_ajukan")!.args.p_alasan, "terbayar dua kali");
    assert.deepEqual(db.notifikasi.map((n) => n.user_id), [ADMIN]);
    assert.ok(!JSON.stringify(db.notifikasi).includes("Siswa Uji"));
  });

  it("notifikasi Admin gagal tidak menggagalkan permintaan yang sudah tersimpan", async () => {
    fake.rpcHandlers.refund_ajukan = () => ({ data: { status: "ok", item_type: "kelas" }, error: null });
    fake.gagal.add("notifikasi");
    assert.equal((await ajukan("student", { paymentId: PAY, alasan: "x" })).status, 200);
  });

  it("validasi: id bukan UUID, alasan kosong / terlalu panjang, body bukan JSON -> 400 tanpa memanggil RPC", async () => {
    assert.equal((await ajukan("student", { paymentId: "bukan-uuid", alasan: "x" })).status, 400);
    assert.equal((await ajukan("student", { paymentId: PAY, alasan: "   " })).status, 400);
    assert.equal((await ajukan("student", { paymentId: PAY, alasan: "a".repeat(501) })).status, 400);
    assert.equal((await ajukan("student", { paymentId: PAY, alasan: 5 })).status, 400);
    assert.equal((await ajukan("student", "bukan json")).status, 400);
    assert.ok(!rpcNama().includes("refund_ajukan"));
  });

  it("status SQL dipetakan ke pesan ramah: sudah_ada 409, sudah_selesai 409, jenis_tidak_didukung 400; tak dikenal 500", async () => {
    const coba = async (status: string) => {
      fake.rpcHandlers.refund_ajukan = () => ({ data: { status }, error: null });
      return (await ajukan("student", { paymentId: PAY, alasan: "x" })).status;
    };
    assert.equal(await coba("sudah_ada"), 409);
    assert.equal(await coba("sudah_selesai"), 409);
    assert.equal(await coba("jenis_tidak_didukung"), 400);
    assert.equal(await coba("status_aneh"), 500);
  });

  it("batas laju: lewat batas -> 429 dan refund_ajukan TIDAK dipanggil; pencatat laju galat -> 500", async () => {
    fake.rpcHandlers.latihan_batas_laju = () => ({ data: false, error: null });
    assert.equal((await ajukan("student", { paymentId: PAY, alasan: "x" })).status, 429);
    assert.ok(!rpcNama().includes("refund_ajukan"));
    const kunci = fake.rpcLog.filter((c) => c.nama === "latihan_batas_laju").map((c) => String(c.args.p_kunci));
    assert.ok(kunci[0].startsWith(`refund-ajukan:akun:${SISWA}`));
    fake.rpcHandlers.latihan_batas_laju = () => ({ data: null, error: { message: "x" } });
    assert.equal((await ajukan("student", { paymentId: PAY, alasan: "x" })).status, 500);
  });

  it("galat RPC -> 500 dengan pesan umum (tanpa detail database)", async () => {
    fake.rpcHandlers.refund_ajukan = () => ({ data: null, error: { message: "relation permintaan_refund does not exist", code: "42P01" } });
    const res = await ajukan("student", { paymentId: PAY, alasan: "x" });
    assert.equal(res.status, 500);
    assert.ok(!JSON.stringify(await res.json()).includes("permintaan_refund"));
  });
});

// ---------------------------------------------------------------------------
// Rute Admin: POST /api/admin/refund-pembayaran
// ---------------------------------------------------------------------------
function admin(peran: "admin" | "student" | "mentor" | null, body: unknown, userId = ADMIN) {
  return adminRoute.POST(
    new NextRequest("http://localhost/api/admin/refund-pembayaran", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(peran ? { cookie: `${SESSION_COOKIE_NAME}=${createSessionToken({ userId, role: peran })}` } : {}),
      },
      body: JSON.stringify(body),
    }),
  );
}
const setuju = { aksi: "putuskan", permintaanId: REQ, setujui: true, jenis: "kesalahan_kami", jumlahDana: 90000, catatan: "Bayar ganda" };

describe("POST /api/admin/refund-pembayaran (Admin)", () => {
  it("peran: tanpa login 401; siswa 403; mentor 403; admin yang sudah dinonaktifkan 403 — RPC tidak dipanggil", async () => {
    assert.equal((await admin(null, setuju)).status, 401);
    assert.equal((await admin("student", setuju, SISWA)).status, 403);
    assert.equal((await admin("mentor", setuju, uuid(77))).status, 403);
    db.user_roles[0].status = "inactive";
    assert.equal((await admin("admin", setuju)).status, 403);
    assert.equal(fake.rpcLog.length, 0);
  });

  it("setujui: id admin dari sesi (bukan body), argumen sesuai; hasil eksekusi manual kelas diteruskan", async () => {
    fake.rpcHandlers.refund_putuskan = () => ({ data: { status: "ok", hasil: "disetujui", eksekusi_manual_diperlukan: true }, error: null });
    const res = await admin("admin", { ...setuju, oleh: SISWA, p_oleh: SISWA });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { success: true, status: "ok", hasil: "disetujui", eksekusiManualDiperlukan: true });
    assert.deepEqual(fake.rpcLog[0].args, {
      p_permintaan_id: REQ,
      p_oleh: ADMIN,
      p_setujui: true,
      p_jenis: "kesalahan_kami",
      p_jumlah_dana: 90000,
      p_catatan: "Bayar ganda",
    });
  });

  it("tolak wajib beralasan; alasan dikirim sebagai catatan, jenis & jumlah null", async () => {
    assert.equal((await admin("admin", { aksi: "putuskan", permintaanId: REQ, setujui: false, catatan: "  " })).status, 400);
    assert.equal(fake.rpcLog.length, 0);
    fake.rpcHandlers.refund_putuskan = () => ({ data: { status: "ok", hasil: "ditolak" }, error: null });
    assert.equal((await admin("admin", { aksi: "putuskan", permintaanId: REQ, setujui: false, catatan: "Di luar kebijakan" })).status, 200);
    assert.deepEqual(fake.rpcLog[0].args, { p_permintaan_id: REQ, p_oleh: ADMIN, p_setujui: false, p_jenis: null, p_jumlah_dana: null, p_catatan: "Di luar kebijakan" });
  });

  it("validasi: id, jenis, jumlah (nol/negatif/NaN/teks), catatan terlalu panjang, aksi tak dikenal, body bukan objek", async () => {
    const buruk: unknown[] = [
      { ...setuju, permintaanId: "x" },
      { ...setuju, jenis: "bebas" },
      { ...setuju, jumlahDana: 0 },
      { ...setuju, jumlahDana: 0.5 },
      { ...setuju, jumlahDana: 0.994 },
      { ...setuju, jumlahDana: -5 },
      { ...setuju, jumlahDana: "90000" },
      { ...setuju, setujui: "ya" },
      { ...setuju, catatan: "a".repeat(501) },
      { aksi: "selesai", permintaanId: "x" },
      { aksi: "anomali_selesai", anomaliId: 5 },
      { aksi: "hapus" },
      [],
    ];
    for (const b of buruk) assert.equal((await admin("admin", b)).status, 400, JSON.stringify(b));
    assert.equal(fake.rpcLog.length, 0);
  });

  it("status SQL dipetakan: bukan_admin 403, tidak_ditemukan 404, jumlah_tidak_valid 400, belum_disetujui 409; klik ganda dianggap berhasil", async () => {
    const coba = async (status: string) => {
      fake.rpcHandlers.refund_tandai_selesai = () => ({ data: { status }, error: null });
      return (await admin("admin", { aksi: "selesai", permintaanId: REQ, catatan: "TRF 123" })).status;
    };
    assert.equal(await coba("bukan_admin"), 403);
    assert.equal(await coba("tidak_ditemukan"), 404);
    assert.equal(await coba("belum_disetujui"), 409);
    assert.equal(await coba("sudah_selesai"), 200);
    assert.equal(await coba("ok"), 200);
    assert.equal(await coba("status_aneh"), 500);
    fake.rpcHandlers.refund_putuskan = () => ({ data: { status: "jumlah_tidak_valid" }, error: null });
    assert.equal((await admin("admin", setuju)).status, 400);
  });

  it("anomali_selesai memanggil pembayaran_anomali_selesai dengan id admin dari sesi", async () => {
    fake.rpcHandlers.pembayaran_anomali_selesai = () => ({ data: { status: "ok" }, error: null });
    assert.equal((await admin("admin", { aksi: "anomali_selesai", anomaliId: ANOM, catatan: "Sudah dicek" })).status, 200);
    assert.deepEqual(fake.rpcLog[0].args, { p_anomali_id: ANOM, p_oleh: ADMIN, p_catatan: "Sudah dicek" });
  });

  it("galat RPC -> 500 pesan umum", async () => {
    fake.rpcHandlers.refund_putuskan = () => ({ data: null, error: { message: "detail rahasia", code: "XX000" } });
    const res = await admin("admin", setuju);
    assert.equal(res.status, 500);
    assert.ok(!JSON.stringify(await res.json()).includes("rahasia"));
  });
});

// ---------------------------------------------------------------------------
// Tampilan (dirender di proses terpisah: react-dom/server menolak kondisi "react-server" runner tes)
// ---------------------------------------------------------------------------
function render(modul: string, props: unknown): string {
  const kode = `
    const React = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const mod = await import(${JSON.stringify(modul)});
    const Komponen = typeof mod.default === "function" ? mod.default : mod.default.default;
    process.stdout.write(renderToStaticMarkup(React.createElement(Komponen, JSON.parse(process.argv[1]))));
  `;
  return execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", kode, JSON.stringify(props)], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: { ...process.env, NODE_OPTIONS: "" },
  });
}

const item = (lain: Record<string, unknown> = {}) => ({
  paymentId: PAY,
  orderId: "ORD-1",
  itemType: "paket_latihan",
  namaItem: "Paket Penalaran Umum",
  jumlah: 90000,
  status: "berhasil",
  tanggal: "2026-12-01T03:00:00Z",
  refund: null,
  ...lain,
});

describe("tampilan siswa: Pembayaran Saya", () => {
  it("pembayaran lunas tanpa refund: tombol 'Ajukan refund', teks kebijakan sehari-hari + tautan + catatan orang tua/wali", () => {
    const html = render("@/components/siswa/PembayaranSayaClient", { items: [item()] });
    assert.ok(html.includes("Ajukan refund"));
    assert.ok(html.includes("Paket Penalaran Umum"));
    // PR 3b-2: pembayaran paket menaut ke ketentuan Paket Latihan; kalimat refund kelas hanya bila ada pembayaran kelas.
    assert.ok(html.includes("/kebijakan#paket-latihan"));
    assert.ok(!html.includes("/kebijakan#refund") && !html.includes("Aturan refund kelas"));
    assert.ok(html.includes("dua kali"));
    assert.ok(html.includes("orang tua atau wali"));
    assert.ok(html.includes("Rp90.000"));
    const kelas = render("@/components/siswa/PembayaranSayaClient", { items: [item({ itemType: "kelas", namaItem: "Kelas SNBT" })] });
    assert.ok(kelas.includes("/kebijakan#refund") && kelas.includes("Aturan refund kelas"));
    assert.ok(!kelas.includes("/kebijakan#paket-latihan"));
  });

  it("status refund tampil dengan bahasa sehari-hari; yang sedang diproses/selesai TANPA tombol; ditolak boleh mengajukan lagi", () => {
    const tampil = (refund: unknown) => render("@/components/siswa/PembayaranSayaClient", { items: [item({ refund })] });
    const diajukan = tampil({ status: "diajukan", alasanAdmin: null });
    assert.ok(diajukan.includes("Diajukan") && !diajukan.includes("Ajukan refund"));
    const setuju = tampil({ status: "disetujui", alasanAdmin: null });
    assert.ok(setuju.includes("Disetujui") && !setuju.includes("Ajukan refund"));
    const selesai = tampil({ status: "selesai", alasanAdmin: null });
    assert.ok(selesai.includes("Selesai") && !selesai.includes("Ajukan refund"));
    const tolak = tampil({ status: "ditolak", alasanAdmin: "Di luar kebijakan" });
    assert.ok(tolak.includes("Ditolak: Di luar kebijakan") && tolak.includes("Ajukan refund"));
  });

  it("sudah refunded: tanpa tombol; daftar kosong & galat baca punya pesan sendiri", () => {
    assert.ok(!render("@/components/siswa/PembayaranSayaClient", { items: [item({ status: "refunded" })] }).includes("Ajukan refund"));
    assert.ok(render("@/components/siswa/PembayaranSayaClient", { items: [] }).includes("Belum ada pembayaran"));
    assert.ok(render("@/components/siswa/PembayaranSayaClient", { items: null }).includes("Gagal memuat"));
  });
});

const permintaan = (lain: Record<string, unknown> = {}) => ({
  id: REQ,
  paymentId: PAY,
  orderId: "ORD-1",
  itemType: "paket_latihan",
  namaItem: "Paket Penalaran Umum",
  namaSiswa: "Siswa Uji",
  jumlahBayar: 90000,
  alasanSiswa: "Terbayar dua kali",
  status: "diajukan",
  jenisRefund: null,
  jumlahDana: null,
  alasanAdmin: null,
  eksekusiManualDiperlukan: false,
  transferCatatan: null,
  dibuatPada: "2026-12-10T03:00:00Z",
  ...lain,
});
const anom = (lain: Record<string, unknown> = {}) => ({
  id: ANOM,
  paymentId: PAY,
  orderId: "ORD-1",
  jenis: "bayar_ganda",
  catatan: "Pembayaran kedua untuk produk yang sama.",
  dibuatPada: "2026-12-10T03:00:00Z",
  selesaiPada: null,
  catatanSelesai: null,
  ...lain,
});

describe("tampilan Admin: Refund dan anomali pembayaran", () => {
  it("dua tab dengan hitungan; antrean menampilkan alasan siswa dan tombol 'Putuskan'", () => {
    const html = render("@/components/admin/RefundPembayaranClient", { refund: [permintaan()], anomali: [anom()] });
    assert.ok(html.includes("Permintaan refund (1)"));
    assert.ok(html.includes("Anomali pembayaran (1)"));
    assert.ok(html.includes("Terbayar dua kali"));
    assert.ok(html.includes("Putuskan"));
    assert.ok(html.includes("transfer manual"));
  });

  it("disetujui: 'Tandai selesai transfer'; kelas disetujui memunculkan peringatan 'dikerjakan manual (SQL)'", () => {
    const paket = render("@/components/admin/RefundPembayaranClient", {
      refund: [permintaan({ status: "disetujui", jenisRefund: "kesalahan_kami", jumlahDana: 90000 })],
      anomali: [],
    });
    assert.ok(paket.includes("Tandai selesai transfer"));
    assert.ok(!paket.includes("dikerjakan manual (SQL)"));
    const kelas = render("@/components/admin/RefundPembayaranClient", {
      refund: [permintaan({ itemType: "kelas", status: "disetujui", jenisRefund: "lainnya", jumlahDana: 50000, eksekusiManualDiperlukan: true })],
      anomali: [],
    });
    assert.ok(kelas.includes("Pembatalan kelas dikerjakan manual (SQL)"));
  });

  it("riwayat (ditolak/selesai) tidak punya tombol aksi; kosong dan galat baca punya pesan sendiri", () => {
    const html = render("@/components/admin/RefundPembayaranClient", {
      refund: [permintaan({ status: "ditolak", alasanAdmin: "Di luar kebijakan" }), permintaan({ id: uuid(60), status: "selesai", jenisRefund: "lainnya", jumlahDana: 1000 })],
      anomali: [],
    });
    assert.ok(!html.includes("Putuskan") && !html.includes("Tandai selesai transfer"));
    assert.ok(html.includes("Di luar kebijakan"));
    assert.ok(render("@/components/admin/RefundPembayaranClient", { refund: [], anomali: [] }).includes("Belum ada permintaan refund"));
    assert.ok(render("@/components/admin/RefundPembayaranClient", { refund: null, anomali: null }).includes("Gagal memuat antrean refund"));
  });
});
