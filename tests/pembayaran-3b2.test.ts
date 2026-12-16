/**
 * PR 3b-2 (sisi aplikasi): penagihan Paket Latihan lewat Mayar. Aturan database (latihan_siapkan_tagihan dst.) diuji di
 * db/test_latihan_3b2_DRYRUN.sql (PGlite). Di sini: pemetaan status, pembatasan metode bayar, rute create dengan Supabase TIRUAN dan
 * fetch TIRUAN (tidak pernah menyentuh database atau Mayar asli), rute admin, hemat, teks persetujuan, keadaan halaman hasil.
 *
 * Jalankan: npm test
 */
import "./helpers/envSupabaseUji";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, beforeEach, afterEach, describe, it } from "node:test";
import { NextRequest } from "next/server";
import { buatFakeSupabase, type Db } from "./_fakeSupabase";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import {
  METODE_BAYAR_MURAH,
  PESAN_KODE_GENERIK,
  PESAN_METODE_DITOLAK,
  PESAN_TAGIHAN_SEDANG_DIBUAT,
  namaPelangganMayar,
  pesanStatusTagihan,
  pilihMetodeBayar,
  statusUntukKlien,
} from "@/lib/payment/latihanTagihan";
import { isPaymentMethodRejected } from "@/lib/payment/mayarLogic";
import { hitungHemat, type ProdukHarga } from "@/lib/shared/latihan/hemat";
import { keadaanPaket } from "@/lib/shared/latihan/statusPaket";
import {
  KEBIJAKAN_PAKET_LATIHAN,
  RINGKASAN_REFUND_PAKET_LATIHAN,
  TEKS_PERSETUJUAN_PAKET_LATIHAN,
  VERSI_PERSETUJUAN_PAKET_LATIHAN,
} from "@/lib/shared/kebijakan";
import { hashIp } from "@/lib/shared/rateLimit";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [ADMIN, SISWA, PRODUK, PAYMENT, KODE] = [1, 2, 3, 4, 5].map(uuid);

// ---------------------------------------------------------------------------
// Logika murni
// ---------------------------------------------------------------------------
describe("pesanStatusTagihan", () => {
  const dikenal = [
    "input_tidak_valid", "akun_tidak_ditemukan", "penjualan_nonaktif", "produk_tidak_ditemukan", "produk_tidak_aktif", "harga_belum_diisi",
    "di_luar_jendela_jual", "produk_tidak_valid", "sudah_punya", "tagihan_menunggu", "terlalu_banyak_tagihan", "kode_tidak_valid",
    "kode_tidak_aktif", "kode_belum_berlaku", "kode_kedaluwarsa", "kode_kuota_habis", "kode_tidak_berlaku_paket", "harga_di_bawah_minimum",
  ];

  it("setiap status SQL punya pesan Indonesia dan kode HTTP 4xx", () => {
    for (const s of dikenal) {
      const { pesan, http } = pesanStatusTagihan(s);
      assert.ok(pesan.length > 10, s);
      assert.ok(http >= 400 && http < 500, `${s} -> ${http}`);
      assert.doesNotMatch(pesan, /[a-z]+_[a-z]+/, `pesan tidak boleh membocorkan kode internal: ${s}`);
    }
  });

  it("semua sebab kode tidak bisa dipakai memakai SATU pesan dan SATU status ke klien", () => {
    const kode = ["kode_tidak_valid", "kode_tidak_aktif", "kode_belum_berlaku", "kode_kedaluwarsa", "kode_kuota_habis", "kode_tidak_berlaku_paket"];
    for (const s of kode) {
      assert.deepEqual(pesanStatusTagihan(s), { pesan: PESAN_KODE_GENERIK, http: 400 }, s);
      assert.equal(statusUntukKlien(s), "kode_tidak_bisa_dipakai", s);
    }
    assert.equal(PESAN_KODE_GENERIK, "Kode tidak bisa dipakai.");
    assert.equal(statusUntukKlien("sudah_punya"), "sudah_punya");
  });

  it("persetujuan_diperlukan -> 400 berpesan Indonesia", () => {
    const { pesan, http } = pesanStatusTagihan("persetujuan_diperlukan");
    assert.equal(http, 400);
    assert.match(pesan, /persetujuan/i);
  });

  it("status tak dikenal / bukan string -> pesan umum 500, bukan kode internal", () => {
    for (const s of ["aneh", undefined, null, 5, "constructor", "__proto__", "toString"]) {
      assert.deepEqual(pesanStatusTagihan(s), { pesan: "Gagal menyiapkan tagihan. Coba lagi nanti.", http: 500 });
    }
  });

  it("penjualan mati -> 403 'segera hadir'; terlalu banyak tagihan -> 429", () => {
    assert.equal(pesanStatusTagihan("penjualan_nonaktif").http, 403);
    assert.match(pesanStatusTagihan("penjualan_nonaktif").pesan, /Segera hadir/);
    assert.equal(pesanStatusTagihan("terlalu_banyak_tagihan").http, 429);
  });
});

describe("pilihMetodeBayar: whitelist hanya bila dibatasi DAN di bawah ambang", () => {
  it("bendera mati -> tidak ada pembatasan, berapa pun jumlahnya", () => {
    for (const jumlah of [1, 9999, 49999, 50000, 90000]) assert.equal(pilihMetodeBayar({ jumlah, ambang: 50000, batasi: false }), undefined);
  });
  it("bendera hidup: di bawah ambang -> whitelist; tepat di ambang atau di atasnya -> tidak", () => {
    assert.deepEqual(pilihMetodeBayar({ jumlah: 49999, ambang: 50000, batasi: true }), METODE_BAYAR_MURAH);
    assert.equal(pilihMetodeBayar({ jumlah: 50000, ambang: 50000, batasi: true }), undefined);
    assert.equal(pilihMetodeBayar({ jumlah: 80000, ambang: 50000, batasi: true }), undefined);
  });
  it("ambang tidak valid (NaN/negatif/0) -> tidak membatasi", () => {
    for (const ambang of [NaN, -1, 0]) assert.equal(pilihMetodeBayar({ jumlah: 100, ambang, batasi: true }), undefined);
  });
});

describe("isPaymentMethodRejected", () => {
  it("hanya 400/422 yang menyebut paymentMethod", () => {
    assert.equal(isPaymentMethodRejected(400, { messages: "paymentMethod is invalid" }), true);
    assert.equal(isPaymentMethodRejected(422, { messages: "payment_method not allowed" }), true);
    assert.equal(isPaymentMethodRejected(400, { messages: "redirectUrl invalid" }), false);
    assert.equal(isPaymentMethodRejected(500, { messages: "paymentMethod" }), false);
    assert.equal(isPaymentMethodRejected(400, null), false);
  });
});

describe("namaPelangganMayar", () => {
  it("nama akun dipakai; kosong -> bagian lokal email; tanpa keduanya -> nama umum", () => {
    assert.equal(namaPelangganMayar("  Budi Santoso ", "b@x.id"), "Budi Santoso");
    assert.equal(namaPelangganMayar("", "ani.w@x.id"), "ani.w");
    assert.equal(namaPelangganMayar(null, null), "Siswa Dimentoring");
  });
});

describe("hitungHemat", () => {
  const p = (id: string, cakupan: ProdukHarga["cakupan"], subtesIds: string[], harga: number, tingkat: ProdukHarga["tingkat"] = "reguler"): ProdukHarga => ({
    id, cakupan, tingkat, subtesIds, harga,
  });
  const semua = [
    p("a", "subtes", ["s1"], 30000),
    p("b", "subtes", ["s2"], 40000),
    p("c", "subtes", ["s3"], 50000),
    p("g", "pilihan", ["s1", "s2"], 60000),
    p("all", "semua", [], 100000),
    p("h", "subtes", ["s1"], 5000, "hots"),
  ];
  it("satuan tidak pernah hemat", () => assert.equal(hitungHemat(semua[0], semua), 0));
  it("pilihan = jumlah satuan termurah per subtes dikurangi harga paket", () => assert.equal(hitungHemat(semua[3], semua), 10000));
  it("semua = jumlah satuan semua subtes dikurangi harga", () => assert.equal(hitungHemat(semua[4], semua), 20000));
  it("tingkat lain tidak dihitung", () => assert.equal(hitungHemat(semua[3], semua), 10000));
  it("lebih mahal dari satuan -> 0, bukan negatif; subtes tanpa satuan -> 0", () => {
    assert.equal(hitungHemat(p("x", "pilihan", ["s1", "s2"], 90000), semua), 0);
    assert.equal(hitungHemat(p("y", "pilihan", ["s1", "s9"], 10000), semua), 0);
  });
});

describe("keadaanPaket (halaman hasil)", () => {
  const k = (status: "menunggu" | "berhasil" | "gagal" | "refunded", extra: { kedaluwarsa?: boolean; aksesAktif?: boolean } = {}) =>
    keadaanPaket({ status, namaPaket: "P", kedaluwarsa: false, aksesAktif: false, ...extra });
  it("menunggu / kedaluwarsa / gagal / refunded", () => {
    assert.equal(k("menunggu"), "menunggu");
    assert.equal(k("menunggu", { kedaluwarsa: true }), "kedaluwarsa");
    assert.equal(k("gagal"), "gagal");
    assert.equal(k("refunded"), "refunded");
  });
  it("berhasil belum cukup: 'akses aktif' hanya bila akses sudah ada", () => {
    assert.equal(k("berhasil"), "akses_disiapkan");
    assert.equal(k("berhasil", { aksesAktif: true }), "akses_aktif");
  });
  it("aksesAktif/kedaluwarsa tidak mengubah status yang bukan miliknya", () => {
    assert.equal(k("menunggu", { aksesAktif: true }), "menunggu");
    assert.equal(k("gagal", { aksesAktif: true }), "gagal");
  });
});

describe("teks persetujuan & kebijakan", () => {
  it("teks persetujuan persis sesuai ketentuan", () => {
    assert.equal(TEKS_PERSETUJUAN_PAKET_LATIHAN, "Paket Latihan adalah produk digital; saya sudah membaca ketentuan pengembalian dana.");
  });
  it("versi persetujuan adalah konstanta tak kosong yang dicatat di server; kode pembayaran tidak mengimpor modul teks kebijakan", () => {
    assert.match(VERSI_PERSETUJUAN_PAKET_LATIHAN, /^[a-z0-9-]{1,40}$/);
    assert.doesNotMatch(readFileSync("app/api/payment/latihan/create/route.ts", "utf8"), /kebijakan/i);
  });
  it("halaman kebijakan tidak lagi menampilkan penanda draf", () => {
    assert.doesNotMatch(readFileSync("app/kebijakan/page.tsx", "utf8"), /KEBIJAKAN_PAKET_LATIHAN_STATUS/);
  });
  it("komponen katalog memakai konstanta itu dan tombol bayar dikunci sampai dicentang", () => {
    const sumber = readFileSync("components/latihan/KatalogPaket.tsx", "utf8");
    assert.match(sumber, /TEKS_PERSETUJUAN_PAKET_LATIHAN/);
    assert.match(sumber, /disabled=\{[^}]*!setuju/);
    // Klien hanya mengirim produk_id dan kode_promo; tidak ada angka harga di badan permintaan.
    assert.doesNotMatch(sumber, /JSON\.stringify\(\{[^}]*(jumlah|amount|harga)/);
  });
  it("kebijakan: ada bagian Paket Latihan; angka 3 dan 14 hari kerja; akses tanpa batas + 30 hari", () => {
    const teks = KEBIJAKAN_PAKET_LATIHAN.flatMap((s) => [s.judul, ...(s.paragraf ?? []), ...(s.butir ?? []), ...(s.penutup ?? [])]).join("\n");
    assert.match(teks, /3 hari kerja/);
    assert.match(teks, /14 hari kerja/);
    assert.doesNotMatch(teks, /belum final|draf/i, "angka sudah disetujui: tidak lagi ditandai belum final");
    assert.match(teks, /dalam 3 hari kerja dan pengembalian dana dalam 14 hari kerja/);
    assert.match(teks, /tanpa batas waktu selama layanan Dimentoring tersedia/);
    assert.match(teks, /30 hari/);
    assert.match(teks, /Mayar/);
    assert.ok(RINGKASAN_REFUND_PAKET_LATIHAN.length >= 3);
    const ringkasan = RINGKASAN_REFUND_PAKET_LATIHAN.join(" ");
    for (const frasa of [/akses tidak aktif/i, /tidak bisa dibuka/i, /ganda/i]) assert.match(ringkasan, frasa);
  });
});

// ---------------------------------------------------------------------------
// Rute create (Supabase + Mayar TIRUAN)
// ---------------------------------------------------------------------------
let db: Db;
let fake: ReturnType<typeof buatFakeSupabase>;
let createRoute: typeof import("@/app/api/payment/latihan/create/route");
let pratinjauRoute: typeof import("@/app/api/latihan/paket/pratinjau/route");
let adminRoute: typeof import("@/app/api/admin/paket-latihan/route");
let promoRoute: typeof import("@/app/api/admin/promo-paket/route");
const fetchAsli = globalThis.fetch;
let mayarBodies: Record<string, unknown>[];
/** Respons Mayar berikutnya (antrean); kosong = sukses. */
let mayarBalasan: { statusCode: number; messages: string }[];

function fakeFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = String(input);
  assert.ok(url.startsWith("https://api.mayar.io/hl/v2/"), `fetch ke host tak terduga: ${url}`);
  mayarBodies.push(JSON.parse(String(init?.body ?? "{}")));
  const balas = mayarBalasan.shift();
  const isi = balas
    ? { statusCode: balas.statusCode, messages: balas.messages, data: null }
    : { statusCode: 200, messages: "success", data: { id: `mayar-${mayarBodies.length}`, link: `https://contoh.myr.id/invoices/${mayarBodies.length}` } };
  return Promise.resolve(new Response(JSON.stringify(isi), { status: 200, headers: { "content-type": "application/json" } }));
}

const hasilSiap = (lain: Record<string, unknown> = {}) => ({
  status: "ok",
  payment_id: PAYMENT,
  order_id: "DMT-LAT-1",
  jumlah: 80000,
  metode_dibatasi: false,
  batasi_metode_murah: false,
  ambang_metode_murah: 50000,
  ringkasan: { nama_paket: "Paket PU Reguler" },
  ...lain,
});

before(async () => {
  process.env.MAYAR_BASE_URL = "https://api.mayar.io";
  process.env.MAYAR_API_KEY = "kunci-tiruan";
  process.env.APP_BASE_URL = "https://dimentoring.id";
  delete process.env.PAYMENT_PROVIDER;
  delete process.env.VERCEL_ENV;
  const { supabaseServer } = await import("@/lib/supabase/server");
  (await import("./helpers/sesiUji")).izinkanSesiUji(supabaseServer);
  Object.assign(supabaseServer as unknown as Record<string, unknown>, {
    from: (t: string) => fake.from(t),
    rpc: (n: string, a: Record<string, unknown>) => fake.rpc(n, a),
  });
  createRoute = await import("@/app/api/payment/latihan/create/route");
  pratinjauRoute = await import("@/app/api/latihan/paket/pratinjau/route");
  adminRoute = await import("@/app/api/admin/paket-latihan/route");
  promoRoute = await import("@/app/api/admin/promo-paket/route");
});

beforeEach(() => {
  db = {
    users: [
      { id: SISWA, nama: "Budi Santoso", email: "budi@contoh.id" },
      { id: ADMIN, nama: "Admin Uji", email: "admin@contoh.id" },
    ],
    user_roles: [
      { user_id: ADMIN, role_type: "admin", status: "active" },
      { user_id: SISWA, role_type: "student", status: "active" },
    ],
    lead_rate_limit: [],
  };
  fake = buatFakeSupabase(db);
  mayarBodies = [];
  mayarBalasan = [];
  globalThis.fetch = fakeFetch as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = fetchAsli;
});

const rpcNama = () => fake.rpcLog.map((c) => c.nama);

function kirim(handler: (r: NextRequest) => Promise<Response>, peran: "student" | "admin" | null, body: unknown, userId = SISWA, headerTambahan: Record<string, string> = {}) {
  return handler(
    new NextRequest("http://localhost/api/x", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        host: "localhost",
        origin: "http://localhost",
        ...(peran ? { cookie: `${SESSION_COOKIE_NAME}=${createSessionToken({ userId, role: peran })}` } : {}),
        ...headerTambahan,
      },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}
/** Persetujuan dikirim true secara bawaan (seperti klien yang mencentang); tes yang menguji penolakan mengatur sendiri. */
const beli = (body: unknown, peran: "student" | "admin" | null = "student", userId = SISWA) =>
  kirim(
    createRoute.POST,
    peran,
    body && typeof body === "object" && !("setuju_ketentuan" in body) && "produk_id" in body ? { ...body, setuju_ketentuan: true } : body,
    userId,
  );

describe("POST /api/payment/latihan/create", () => {
  it("tanpa login -> 401; mentor -> 403; produk_id bukan UUID -> 400; tidak ada RPC maupun panggilan Mayar", async () => {
    assert.equal((await beli({ produk_id: PRODUK }, null)).status, 401);
    const mentor = await kirim(createRoute.POST, "mentor" as "student", { produk_id: PRODUK });
    assert.equal(mentor.status, 403);
    assert.equal((await beli({ produk_id: "bukan-uuid" })).status, 400);
    assert.equal((await beli({})).status, 400);
    assert.deepEqual(rpcNama(), []);
    assert.equal(mayarBodies.length, 0);
  });

  it("tanpa setuju_ketentuan === true: 400 berpesan, tidak ada tagihan (RPC), tidak ada panggilan Mayar, tidak ada rate limit terpakai", async () => {
    fake.rpcHandlers.latihan_siapkan_tagihan = () => ({ data: hasilSiap(), error: null });
    for (const setuju of [undefined, false, "true", 1, null, "ya", [true]]) {
      const isi: Record<string, unknown> = { produk_id: PRODUK };
      if (setuju !== undefined) isi.setuju_ketentuan = setuju;
      const r = await kirim(createRoute.POST, "student", isi);
      const json = await r.json();
      assert.equal(r.status, 400, String(setuju));
      assert.equal(json.status, "persetujuan_diperlukan");
      assert.match(json.error, /persetujuan/i);
    }
    assert.deepEqual(rpcNama(), []);
    assert.equal(mayarBodies.length, 0);
    assert.equal(db.lead_rate_limit.length, 0);
  });

  it("persetujuan benar: versi teks diteruskan ke SQL (yang mencatat versi + waktu di snapshot)", async () => {
    fake.rpcHandlers.latihan_siapkan_tagihan = () => ({ data: hasilSiap(), error: null });
    fake.rpcHandlers.latihan_catat_tagihan_gateway = () => ({ data: { status: "ok" }, error: null });
    const r = await kirim(createRoute.POST, "student", { produk_id: PRODUK, setuju_ketentuan: true });
    assert.equal(r.status, 200);
    assert.equal(fake.rpcLog.find((c) => c.nama === "latihan_siapkan_tagihan")?.args.p_persetujuan_versi, VERSI_PERSETUJUAN_PAKET_LATIHAN);
  });

  it("SQL menolak persetujuan kosong (pagar kedua): status dipetakan 400", async () => {
    fake.rpcHandlers.latihan_siapkan_tagihan = () => ({ data: { status: "persetujuan_diperlukan" }, error: null });
    const r = await beli({ produk_id: PRODUK });
    assert.equal(r.status, 400);
    assert.equal(mayarBodies.length, 0);
  });

  it("kode promo gagal (semua sebab): pesan dan status klien sama, rincian tidak bocor", async () => {
    for (const s of ["kode_tidak_valid", "kode_tidak_aktif", "kode_kedaluwarsa", "kode_kuota_habis", "kode_tidak_berlaku_paket", "kode_belum_berlaku"]) {
      fake.rpcHandlers.latihan_siapkan_tagihan = () => ({ data: { status: s, harga_sebelum_diskon: 90000 }, error: null });
      const r = await beli({ produk_id: PRODUK, kode_promo: "COBA" });
      const json = await r.json();
      assert.equal(r.status, 400, s);
      assert.equal(json.error, PESAN_KODE_GENERIK, s);
      assert.equal(json.status, "kode_tidak_bisa_dipakai", s);
      assert.doesNotMatch(JSON.stringify(json), /kedaluwarsa|kuota|aktif|belum_berlaku|tidak_valid|tidak_berlaku/i, s);
    }
  });

  it("lintas situs ditolak sebelum apa pun", async () => {
    const r = await createRoute.POST(
      new NextRequest("http://localhost/api/x", {
        method: "POST",
        headers: { "content-type": "application/json", host: "localhost", origin: "http://jahat.example", "sec-fetch-site": "cross-site" },
        body: JSON.stringify({ produk_id: PRODUK }),
      }),
    );
    assert.equal(r.status, 403);
    assert.deepEqual(rpcNama(), []);
  });

  it("jumlah ke Mayar SELALU dari SQL: jumlah/harga/amount kiriman klien diabaikan", async () => {
    fake.rpcHandlers.latihan_siapkan_tagihan = () => ({ data: hasilSiap(), error: null });
    fake.rpcHandlers.latihan_catat_tagihan_gateway = () => ({ data: { status: "ok" }, error: null });
    const r = await beli({ produk_id: PRODUK, jumlah: 1, amount: 1, harga: 1, harga_akhir: 1, kode_promo: "HEMAT" });
    assert.equal(r.status, 200);
    assert.equal(mayarBodies.length, 1);
    assert.equal(mayarBodies[0].amount, 80000);
    const panggilan = fake.rpcLog.find((c) => c.nama === "latihan_siapkan_tagihan");
    assert.deepEqual(Object.keys(panggilan?.args ?? {}).sort(), ["p_admin_uji", "p_kode_promo", "p_persetujuan_versi", "p_produk_id", "p_user_id"]);
    assert.equal(panggilan?.args.p_persetujuan_versi, VERSI_PERSETUJUAN_PAKET_LATIHAN);
    assert.equal(panggilan?.args.p_kode_promo, "HEMAT");
    assert.equal(panggilan?.args.p_user_id, SISWA);
    assert.equal(panggilan?.args.p_admin_uji, false);
  });

  it("nama di Mayar = nama akun (bukan nama paket) dan email akun; deskripsi memuat nama paket; redirect ke halaman hasil; kedaluwarsa 24 jam", async () => {
    fake.rpcHandlers.latihan_siapkan_tagihan = () => ({ data: hasilSiap(), error: null });
    fake.rpcHandlers.latihan_catat_tagihan_gateway = () => ({ data: { status: "ok" }, error: null });
    const r = await beli({ produk_id: PRODUK });
    const json = await r.json();
    assert.equal(json.success, true);
    assert.equal(json.payment_url, "https://contoh.myr.id/invoices/1");
    const b = mayarBodies[0];
    assert.equal(b.name, "Budi Santoso");
    assert.equal(b.email, "budi@contoh.id");
    assert.match(String(b.description), /Paket PU Reguler/);
    assert.equal(b.redirectUrl, "https://dimentoring.id/payment-status/DMT-LAT-1");
    assert.deepEqual(b.extraData, { orderId: "DMT-LAT-1" });
    const sisa = new Date(String(b.expiredAt)).getTime() - Date.now();
    assert.ok(sisa > 23.9 * 3600_000 && sisa <= 24 * 3600_000 + 5000, `expiredAt ${sisa}`);
    const catat = fake.rpcLog.find((c) => c.nama === "latihan_catat_tagihan_gateway");
    assert.equal(catat?.args.p_gateway_reference, "mayar-1");
  });

  it("admin: p_admin_uji = true (SQL memeriksa ulang perannya)", async () => {
    fake.rpcHandlers.latihan_siapkan_tagihan = () => ({ data: hasilSiap(), error: null });
    fake.rpcHandlers.latihan_catat_tagihan_gateway = () => ({ data: { status: "ok" }, error: null });
    const r = await beli({ produk_id: PRODUK }, "admin", ADMIN);
    assert.equal(r.status, 200);
    assert.equal(fake.rpcLog.find((c) => c.nama === "latihan_siapkan_tagihan")?.args.p_admin_uji, true);
  });

  it("tanpa pembatasan: bendera mati -> Mayar TIDAK menerima paymentMethod, juga untuk jumlah kecil", async () => {
    fake.rpcHandlers.latihan_siapkan_tagihan = () => ({ data: hasilSiap({ jumlah: 15000, batasi_metode_murah: false }), error: null });
    fake.rpcHandlers.latihan_catat_tagihan_gateway = () => ({ data: { status: "ok" }, error: null });
    await beli({ produk_id: PRODUK });
    assert.equal("paymentMethod" in mayarBodies[0], false);
  });

  it("bendera hidup + di bawah ambang -> paymentMethod = whitelist; di atas ambang -> tanpa field", async () => {
    fake.rpcHandlers.latihan_catat_tagihan_gateway = () => ({ data: { status: "ok" }, error: null });
    fake.rpcHandlers.latihan_siapkan_tagihan = () => ({ data: hasilSiap({ jumlah: 15000, batasi_metode_murah: true }), error: null });
    await beli({ produk_id: PRODUK });
    assert.deepEqual(mayarBodies[0].paymentMethod, [...METODE_BAYAR_MURAH]);
    fake.rpcHandlers.latihan_siapkan_tagihan = () => ({ data: hasilSiap({ jumlah: 80000, batasi_metode_murah: true }), error: null });
    await beli({ produk_id: PRODUK });
    assert.equal("paymentMethod" in mayarBodies[1], false);
  });

  it("Mayar menolak pembatasan: tagihan digagalkan, 502 dengan pesan jelas, dan TIDAK ADA percobaan ulang tanpa pembatasan", async () => {
    fake.rpcHandlers.latihan_siapkan_tagihan = () => ({ data: hasilSiap({ jumlah: 15000, batasi_metode_murah: true }), error: null });
    fake.rpcHandlers.latihan_gagalkan_tagihan = () => ({ data: { status: "ok" }, error: null });
    mayarBalasan = [{ statusCode: 400, messages: "paymentMethod tidak didukung" }];
    const r = await beli({ produk_id: PRODUK });
    const json = await r.json();
    assert.equal(r.status, 502);
    assert.equal(json.error, PESAN_METODE_DITOLAK);
    assert.equal(json.status, "metode_ditolak");
    // Satu-satunya panggilan Mayar memuat pembatasan; tidak ada panggilan kedua tanpa paymentMethod.
    assert.equal(mayarBodies.length, 1);
    assert.ok("paymentMethod" in mayarBodies[0]);
    assert.ok(!mayarBodies.some((b) => !("paymentMethod" in b)));
    const gagalkan = fake.rpcLog.find((c) => c.nama === "latihan_gagalkan_tagihan");
    assert.equal(gagalkan?.args.p_payment_id, PAYMENT);
    assert.equal(gagalkan?.args.p_alasan, "metode_ditolak");
    assert.ok(!rpcNama().includes("latihan_catat_tagihan_gateway"));
  });

  it("redirectUrl ditolak Mayar tetap mempertahankan pembatasan metode saat mengulang", async () => {
    fake.rpcHandlers.latihan_siapkan_tagihan = () => ({ data: hasilSiap({ jumlah: 15000, batasi_metode_murah: true }), error: null });
    fake.rpcHandlers.latihan_catat_tagihan_gateway = () => ({ data: { status: "ok" }, error: null });
    mayarBalasan = [{ statusCode: 400, messages: "redirectUrl not supported" }];
    const r = await beli({ produk_id: PRODUK });
    assert.equal(r.status, 200);
    assert.equal(mayarBodies.length, 2);
    assert.ok(mayarBodies.every((b) => Array.isArray(b.paymentMethod)));
    assert.equal("redirectUrl" in mayarBodies[1], false);
  });

  it("Mayar gagal biasa: tagihan digagalkan, 502; Mayar 429 -> 429", async () => {
    fake.rpcHandlers.latihan_siapkan_tagihan = () => ({ data: hasilSiap(), error: null });
    fake.rpcHandlers.latihan_gagalkan_tagihan = () => ({ data: { status: "ok" }, error: null });
    mayarBalasan = [{ statusCode: 500, messages: "boom" }];
    assert.equal((await beli({ produk_id: PRODUK })).status, 502);
    assert.equal(fake.rpcLog.filter((c) => c.nama === "latihan_gagalkan_tagihan").length, 1);
    mayarBalasan = [{ statusCode: 429, messages: "terlalu cepat" }];
    assert.equal((await beli({ produk_id: PRODUK })).status, 429);
    assert.equal(fake.rpcLog.filter((c) => c.nama === "latihan_gagalkan_tagihan").length, 2);
  });

  it("gagal mencatat tautan -> tagihan digagalkan, siswa tidak diberi tautan", async () => {
    fake.rpcHandlers.latihan_siapkan_tagihan = () => ({ data: hasilSiap(), error: null });
    fake.rpcHandlers.latihan_catat_tagihan_gateway = () => ({ data: { status: "referensi_dobel" }, error: null });
    fake.rpcHandlers.latihan_gagalkan_tagihan = () => ({ data: { status: "ok" }, error: null });
    const r = await beli({ produk_id: PRODUK });
    const json = await r.json();
    assert.equal(r.status, 502);
    assert.equal(json.payment_url, undefined);
    assert.equal(fake.rpcLog.filter((c) => c.nama === "latihan_gagalkan_tagihan").length, 1);
  });

  it("status SQL non-ok dipetakan ke pesan Indonesia dan Mayar tidak dipanggil", async () => {
    fake.rpcHandlers.latihan_siapkan_tagihan = () => ({ data: { status: "penjualan_nonaktif" }, error: null });
    const r = await beli({ produk_id: PRODUK });
    assert.equal(r.status, 403);
    assert.match((await r.json()).error, /Segera hadir/);
    assert.equal(mayarBodies.length, 0);
  });

  it("tagihan menunggu yang sama: memakai ulang tautan tersimpan, tidak membuat payment request baru di Mayar", async () => {
    fake.rpcHandlers.latihan_siapkan_tagihan = () => ({
      data: { status: "tagihan_menunggu", order_id: "DMT-LAMA", tautan_bayar: "https://contoh.myr.id/invoices/lama", jumlah: 80000, kode_diabaikan: false },
      error: null,
    });
    const r = await beli({ produk_id: PRODUK });
    const json = await r.json();
    assert.equal(r.status, 200);
    assert.equal(json.payment_url, "https://contoh.myr.id/invoices/lama");
    assert.equal(json.tagihan_lama, true);
    assert.equal(json.jumlah_lama, 80000);
    assert.equal(json.kode_diabaikan, false);
    assert.equal(mayarBodies.length, 0);
  });

  it("tagihan menunggu + kode baru diabaikan: jumlah lama dan penanda diteruskan ke klien", async () => {
    fake.rpcHandlers.latihan_siapkan_tagihan = () => ({
      data: { status: "tagihan_menunggu", order_id: "DMT-LAMA", tautan_bayar: "https://contoh.myr.id/invoices/lama", jumlah: 90000, kode_diabaikan: true },
      error: null,
    });
    const json = await (await beli({ produk_id: PRODUK, kode_promo: "BARU" })).json();
    assert.equal(json.jumlah_lama, 90000);
    assert.equal(json.kode_diabaikan, true);
    assert.equal(json.tagihan_lama, true);
    assert.equal(mayarBodies.length, 0);
  });

  it("katalog: tagihan lama memunculkan pesan + Lanjutkan/Batal sebelum ke Mayar; setuju_ketentuan dikirim hanya bila dicentang", () => {
    const sumber = readFileSync("components/latihan/KatalogPaket.tsx", "utf8");
    assert.match(sumber, /Kamu masih punya tagihan sebelumnya \(/);
    assert.match(sumber, /Kode promo baru tidak diterapkan pada tagihan itu\./);
    assert.match(sumber, /Lanjutkan/);
    assert.match(sumber, /setuju_ketentuan: setuju === true/);
    // Redirect langsung ke Mayar hanya di dua tempat: tagihan baru dan tombol Lanjutkan.
    assert.equal(sumber.match(/window\.location\.href = /g)?.length, 2);
    assert.ok(sumber.indexOf("json.tagihan_lama === true") < sumber.indexOf("window.location.href = json.payment_url"));
  });

  it("tagihan menunggu yang belum punya tautan -> 409 'sedang dibuat'", async () => {
    fake.rpcHandlers.latihan_siapkan_tagihan = () => ({ data: { status: "tagihan_menunggu", order_id: "DMT-LAMA", tautan_bayar: null }, error: null });
    const r = await beli({ produk_id: PRODUK });
    assert.equal(r.status, 409);
    assert.equal((await r.json()).error, PESAN_TAGIHAN_SEDANG_DIBUAT);
    assert.equal(mayarBodies.length, 0);
  });

  it("rate limit per akun: percobaan ke-16 dalam sejam ditolak 429 sebelum RPC", async () => {
    fake.rpcHandlers.latihan_siapkan_tagihan = () => ({ data: { status: "penjualan_nonaktif" }, error: null });
    // Tiruan tidak mengisi created_at otomatis: catatan sebelumnya diisi langsung.
    db.lead_rate_limit = Array.from({ length: 15 }, () => ({ kunci: `tagihan-paket:${SISWA}`, created_at: new Date().toISOString() }));
    const sebelum = fake.rpcLog.length;
    assert.equal((await beli({ produk_id: PRODUK })).status, 429);
    assert.equal(fake.rpcLog.length, sebelum);
  });

  it("webhook/fulfillPayment tidak disentuh: rute create tidak menulis tabel payments dari TS", async () => {
    fake.rpcHandlers.latihan_siapkan_tagihan = () => ({ data: hasilSiap(), error: null });
    fake.rpcHandlers.latihan_catat_tagihan_gateway = () => ({ data: { status: "ok" }, error: null });
    await beli({ produk_id: PRODUK });
    assert.equal(fake.log.filter((l) => l.table === "payments").length, 0);
    const sumber = readFileSync("app/api/payment/latihan/create/route.ts", "utf8");
    assert.doesNotMatch(sumber, /status:\s*["']berhasil["']/);
  });
});

describe("POST /api/latihan/paket/pratinjau", () => {
  it("harus login; hasil dari SQL; angka klien diabaikan", async () => {
    assert.equal((await kirim(pratinjauRoute.POST, null, { produk_id: PRODUK })).status, 401);
    fake.rpcHandlers.latihan_hitung_harga = () => ({
      data: { status: "ok", harga_sebelum_diskon: 90000, diskon: 10000, harga_akhir: 80000, kode: "HEMAT" },
      error: null,
    });
    const r = await kirim(pratinjauRoute.POST, "student", { produk_id: PRODUK, kode_promo: "HEMAT", harga_akhir: 1 });
    const json = await r.json();
    assert.equal(r.status, 200);
    assert.equal(json.harga_akhir, 80000);
    assert.deepEqual(Object.keys(fake.rpcLog.find((c) => c.nama === "latihan_hitung_harga")?.args ?? {}).sort(), ["p_kode_promo", "p_produk_id"]);
  });
  it("kode tidak berlaku -> pesan Indonesia dari pemetaan", async () => {
    fake.rpcHandlers.latihan_hitung_harga = () => ({ data: { status: "kode_tidak_berlaku_paket" }, error: null });
    const r = await kirim(pratinjauRoute.POST, "student", { produk_id: PRODUK, kode_promo: "KELAS10" });
    assert.equal(r.status, 400);
    assert.equal((await r.json()).error, PESAN_KODE_GENERIK);
  });

  it("semua jenis kode gagal: respons identik (pesan, status, bentuk), tanpa harga produk", async () => {
    const hasil = new Set<string>();
    for (const s of ["kode_tidak_valid", "kode_tidak_aktif", "kode_belum_berlaku", "kode_kedaluwarsa", "kode_kuota_habis", "kode_tidak_berlaku_paket"]) {
      fake.rpcHandlers.latihan_hitung_harga = () => ({ data: { status: s, harga_sebelum_diskon: 90000 }, error: null });
      const r = await kirim(pratinjauRoute.POST, "student", { produk_id: PRODUK, kode_promo: "TEBAK" });
      hasil.add(r.status + JSON.stringify(await r.json()));
    }
    assert.equal(hasil.size, 1);
    const [satu] = [...hasil];
    assert.doesNotMatch(satu, /90000|harga/);
    assert.match(satu, /Kode tidak bisa dipakai\./);
  });

  it("produk yang tidak dijual (SQL: produk_tidak_ditemukan): respons generik 404 tanpa harga", async () => {
    fake.rpcHandlers.latihan_hitung_harga = () => ({ data: { status: "produk_tidak_ditemukan" }, error: null });
    const r = await kirim(pratinjauRoute.POST, "student", { produk_id: PRODUK });
    const json = await r.json();
    assert.equal(r.status, 404);
    assert.equal(json.harga_sebelum_diskon, undefined);
    assert.equal(json.status, "produk_tidak_ditemukan");
  });

  it("rate limit per IP selain per akun: IP yang sama dari akun lain tetap dibatasi (429, tanpa RPC)", async () => {
    fake.rpcHandlers.latihan_hitung_harga = () => ({ data: { status: "kode_tidak_valid" }, error: null });
    const kunciIp = `pratinjau-paket-ip:${hashIp("203.0.113.9")}`;
    db.lead_rate_limit = Array.from({ length: 120 }, () => ({ kunci: kunciIp, created_at: new Date().toISOString() }));
    const r = await kirim(pratinjauRoute.POST, "student", { produk_id: PRODUK, kode_promo: "X" }, SISWA, { "x-real-ip": "203.0.113.9" });
    assert.equal(r.status, 429);
    assert.deepEqual(rpcNama(), []);
    // IP lain: lolos.
    const lain = await kirim(pratinjauRoute.POST, "student", { produk_id: PRODUK, kode_promo: "X" }, SISWA, { "x-real-ip": "198.51.100.7" });
    assert.equal(lain.status, 400);
    assert.ok(db.lead_rate_limit.some((b) => b.kunci === `pratinjau-paket-ip:${hashIp("198.51.100.7")}`));
  });
});

// ---------------------------------------------------------------------------
// Rute admin
// ---------------------------------------------------------------------------
describe("POST /api/admin/paket-latihan aksi pengaturan_bayar", () => {
  const simpan = (body: Record<string, unknown>, peran: "student" | "admin" = "admin") =>
    kirim(adminRoute.POST, peran, { aksi: "pengaturan_bayar", ...body }, peran === "admin" ? ADMIN : SISWA);

  it("siswa ditolak (403) dan tidak ada RPC", async () => {
    const r = await simpan({ hargaBayarMinimum: 10000 }, "student");
    assert.ok(r.status === 401 || r.status === 403);
    assert.ok(!rpcNama().includes("latihan_simpan_pengaturan_bayar"));
  });

  it("angka di luar batas / bukan bilangan bulat / bukan angka ditolak 400 di server", async () => {
    for (const body of [
      { hargaBayarMinimum: 0 }, { hargaBayarMinimum: 1.5 }, { hargaBayarMinimum: "10000" }, { hargaBayarMinimum: 10_000_001 },
      { ambangMetodeMurah: -1 }, { ambangMetodeMurah: 100_000_001 }, { maksTagihanMenunggu: 0 }, { maksTagihanMenunggu: 21 },
      { batasiMetodeMurah: "ya" }, {},
    ]) {
      const r = await simpan(body);
      assert.equal(r.status, 400, JSON.stringify(body));
    }
    assert.ok(!rpcNama().includes("latihan_simpan_pengaturan_bayar"));
  });

  it("nilai sah diteruskan ke SQL (yang mencatat log) hanya untuk kunci yang dikirim", async () => {
    fake.rpcHandlers.latihan_simpan_pengaturan_bayar = () => ({ data: { status: "ok" }, error: null });
    const r = await simpan({ hargaBayarMinimum: 12000, batasiMetodeMurah: true });
    assert.equal(r.status, 200);
    const c = fake.rpcLog.find((x) => x.nama === "latihan_simpan_pengaturan_bayar");
    assert.equal(c?.args.p_admin_id, ADMIN);
    assert.deepEqual(c?.args.p_data, { harga_bayar_minimum: 12000, batasi_metode_murah: true });
  });
});

describe("POST /api/admin/promo-paket", () => {
  const atur = (body: unknown, peran: "student" | "admin" = "admin") => kirim(promoRoute.POST, peran, body, peran === "admin" ? ADMIN : SISWA);

  it("siswa ditolak; isian tidak valid 400", async () => {
    const r = await atur({ kodePromoId: KODE, berlaku: true, produkIds: [] }, "student");
    assert.ok(r.status === 401 || r.status === 403);
    assert.equal((await atur({ kodePromoId: "x", berlaku: true })).status, 400);
    assert.equal((await atur({ kodePromoId: KODE, berlaku: "ya" })).status, 400);
    assert.equal((await atur({ kodePromoId: KODE, berlaku: true, produkIds: ["bukan-uuid"] })).status, 400);
    assert.ok(!rpcNama().includes("latihan_atur_promo_paket"));
  });

  it("tidak berlaku -> daftar produk dikosongkan; berlaku -> diteruskan", async () => {
    fake.rpcHandlers.latihan_atur_promo_paket = () => ({ data: { status: "ok" }, error: null });
    assert.equal((await atur({ kodePromoId: KODE, berlaku: false, produkIds: [PRODUK] })).status, 200);
    assert.deepEqual(fake.rpcLog.at(-1)?.args.p_produk_ids, []);
    assert.equal((await atur({ kodePromoId: KODE, berlaku: true, produkIds: [PRODUK] })).status, 200);
    assert.deepEqual(fake.rpcLog.at(-1)?.args.p_produk_ids, [PRODUK]);
    assert.equal(fake.rpcLog.at(-1)?.args.p_admin_id, ADMIN);
  });

  it("status SQL produk tidak ditemukan -> 400 berpesan", async () => {
    fake.rpcHandlers.latihan_atur_promo_paket = () => ({ data: { status: "produk_tidak_ditemukan" }, error: null });
    assert.equal((await atur({ kodePromoId: KODE, berlaku: true, produkIds: [PRODUK] })).status, 400);
  });
});

describe("tampilan: pembayaran saya, halaman hasil, panel promo", () => {
  it("Pembayaran Saya menaut ke #paket-latihan untuk paket; kalimat refund kelas hanya bila ada pembayaran kelas", () => {
    const s = readFileSync("components/siswa/PembayaranSayaClient.tsx", "utf8");
    assert.match(s, /HREF_KEBIJAKAN_PAKET_LATIHAN/);
    assert.match(s, /adaPaket \? \(/);
    assert.match(s, /adaKelas \? \(/);
    assert.match(s, /Aturan refund kelas ada di/);
    assert.ok(s.indexOf("adaKelas ? (") < s.indexOf("Aturan refund kelas ada di"));
  });
  it("halaman hasil paket menampilkan nomor pesanan di semua keadaan dan di petunjuk WA", () => {
    const s = readFileSync("components/siswa/PaymentStatusPaketLatihan.tsx", "utf8");
    assert.equal(s.match(/<NomorPesanan orderId=\{orderId\} \/>/g)?.length, 4);
    assert.match(s, /sebutkan nomor pesanan/);
  });
  it("panel promo memperingatkan kode paket yang juga berlaku di kelas", () => {
    const panel = readFileSync("components/admin/PromoPaketLatihanPanel.tsx", "utf8");
    assert.match(panel, /berlaku && berlakuSemuaKelas/);
    assert.match(panel, /kode ini juga akan berlaku di checkout kelas/);
    assert.match(readFileSync("components/admin/KodePromoClient.tsx", "utf8"), /berlakuSemuaKelas=\{paketTarget\.berlakuSemuaKelas\}/);
  });
});

describe("tidak ada perubahan di jalur yang dilarang", () => {
  it("fulfillPayment.ts dan webhook tidak menyebut fungsi/kolom 3b-2", () => {
    for (const f of ["lib/payment/fulfillPayment.ts", "app/api/payment/webhook/mayar/route.ts"]) {
      const s = readFileSync(f, "utf8");
      assert.doesNotMatch(s, /latihan_siapkan_tagihan|tautan_bayar|latihan_catat_tagihan_gateway/, f);
    }
  });
});
