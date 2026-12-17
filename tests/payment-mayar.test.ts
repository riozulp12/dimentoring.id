/**
 * Test pembayaran Mayar — logika murni (lib/payment/mayarLogic.ts) + route
 * create/webhook dijalankan terhadap Supabase TIRUAN di memori dan fetch
 * TIRUAN untuk API Mayar (tidak pernah menyentuh database atau Mayar asli).
 *
 * Jalankan: npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, beforeEach, describe, it } from "node:test";
import {
  checkAmount,
  checkMayarBaseUrl,
  computeExpiredAt,
  computeTagihan,
  decideRecheckAction,
  extractWebhookRefs,
  isProductionDeployment,
  isRedirectUrlRejected,
  mapMayarStatus,
  resolveAppBaseUrl,
  resolvePaymentProvider,
} from "@/lib/payment/mayarLogic";

// ---------------------------------------------------------------------------
// Logika murni
// ---------------------------------------------------------------------------

describe("pemilihan provider", () => {
  it("PAYMENT_PROVIDER kosong / tidak dikenali -> mayar", () => {
    for (const value of [undefined, "", "  ", "xendit", "midtrans", "MAYAR", "mayar"]) {
      assert.equal(resolvePaymentProvider(value), "mayar");
    }
  });
});

describe("guard base URL Mayar", () => {
  const cek = (baseUrl: string | undefined, isProductionEnv: boolean, allowProdInPreview = false) =>
    checkMayarBaseUrl({ baseUrl, isProductionEnv, allowProdInPreview });

  it("kombinasi benar diterima, path selalu /hl/v2", () => {
    assert.deepEqual(cek("https://api.mayar.io", false), { ok: true, apiBaseUrl: "https://api.mayar.io/hl/v2" });
    assert.deepEqual(cek("https://api.mayar.id/hl/v1/", true), { ok: true, apiBaseUrl: "https://api.mayar.id/hl/v2" });
  });

  it("production + sandbox ditolak (juga dengan MAYAR_ALLOW_PROD_IN_PREVIEW)", () => {
    assert.equal(cek("https://api.mayar.io/hl/v2", true).ok, false);
    assert.equal(cek("https://api.mayar.io/hl/v2", true, true).ok, false);
  });

  it("non-production + production ditolak, kecuali dilonggarkan eksplisit", () => {
    assert.equal(cek("https://api.mayar.id/hl/v2", false).ok, false);
    assert.equal(cek("https://api.mayar.id/hl/v2", false, true).ok, true);
  });

  it("kosong, bukan https, atau host asing ditolak", () => {
    for (const url of [undefined, "", "bukan url", "http://api.mayar.io", "https://api.mayar.io.evil.com", "https://evil.com"]) {
      assert.equal(cek(url, false).ok, false, String(url));
    }
  });

  it("Production ditentukan VERCEL_ENV kalau ada (Preview = bukan production walau NODE_ENV=production)", () => {
    assert.equal(isProductionDeployment({ NODE_ENV: "production", VERCEL_ENV: "preview" }), false);
    assert.equal(isProductionDeployment({ NODE_ENV: "production", VERCEL_ENV: "production" }), true);
    assert.equal(isProductionDeployment({ NODE_ENV: "production" }), true);
    assert.equal(isProductionDeployment({ NODE_ENV: "development" }), false);
    assert.equal(isProductionDeployment({}), false);
  });
});

describe("expiredAt & tagihan", () => {
  it("expiredAt = 24 jam dari sekarang, format ISO", () => {
    const now = new Date("2026-10-16T00:00:00.000Z");
    assert.equal(computeExpiredAt(now), "2026-10-17T00:00:00.000Z");
    assert.equal(computeExpiredAt(now, 1), "2026-10-16T01:00:00.000Z");
  });

  it("tagihan = harga final dibulatkan, tanpa potongan tambahan", () => {
    assert.equal(computeTagihan(90000), 90000);
    assert.equal(computeTagihan(89999.6), 90000);
  });
});

describe("pemetaan status Mayar", () => {
  it("cuma 'paid' persis yang dianggap lunas", () => {
    assert.equal(mapMayarStatus("paid"), "paid");
    assert.equal(mapMayarStatus("PAID"), "paid");
    assert.equal(mapMayarStatus("unpaid"), "unpaid");
    assert.equal(mapMayarStatus("closed"), "closed");
    assert.equal(mapMayarStatus("expired"), "closed");
    for (const value of [true, 1, null, undefined, "success", "settled", "pending", ""]) {
      assert.equal(mapMayarStatus(value), "unknown", String(value));
    }
  });
});

describe("pencocokan nominal", () => {
  it("sama -> cocok; beda -> tidak_cocok; beda + biaya ditanggung pembeli -> ragu", () => {
    assert.equal(checkAmount({ expected: 90000, actual: 90000, feeBorneByCustomer: false }), "cocok");
    assert.equal(checkAmount({ expected: 90000, actual: "90000", feeBorneByCustomer: false }), "cocok");
    assert.equal(checkAmount({ expected: 90000, actual: 1000, feeBorneByCustomer: false }), "tidak_cocok");
    assert.equal(checkAmount({ expected: 90000, actual: 94000, feeBorneByCustomer: true }), "ragu");
    assert.equal(checkAmount({ expected: 90000, actual: undefined, feeBorneByCustomer: false }), "tidak_cocok");
    assert.equal(checkAmount({ expected: 90000, actual: NaN, feeBorneByCustomer: true }), "ragu");
  });
});

describe("aturan recheck (kedaluwarsa)", () => {
  const createdAt = new Date("2026-10-15T00:00:00.000Z");
  const jam = (h: number) => new Date(createdAt.getTime() + h * 3600_000);

  it("paid -> lunas, berapa pun umurnya", () => {
    assert.equal(decideRecheckAction({ mayarStatus: "paid", createdAt, now: jam(100) }), "lunas");
  });
  it("unpaid < 24 jam -> tunggu; > 24 jam -> gagal", () => {
    assert.equal(decideRecheckAction({ mayarStatus: "unpaid", createdAt, now: jam(23) }), "tunggu");
    assert.equal(decideRecheckAction({ mayarStatus: "unpaid", createdAt, now: jam(25) }), "gagal");
  });
  it("closed -> gagal walau belum 24 jam", () => {
    assert.equal(decideRecheckAction({ mayarStatus: "closed", createdAt, now: jam(1) }), "gagal");
  });
  it("status tidak dikenal TIDAK PERNAH gagal hanya karena waktu", () => {
    assert.equal(decideRecheckAction({ mayarStatus: "unknown", createdAt, now: jam(1000) }), "tunggu");
  });
});

describe("payload webhook & lain-lain", () => {
  it("kandidat id urut productId -> id -> transactionId, non-string diabaikan", () => {
    assert.deepEqual(extractWebhookRefs({ data: { id: "b", transactionId: "c", productId: "a", amount: 1 } }), [
      { field: "productId", value: "a" },
      { field: "id", value: "b" },
      { field: "transactionId", value: "c" },
    ]);
    assert.deepEqual(extractWebhookRefs({ data: { id: 5, productId: "" } }), []);
    assert.deepEqual(extractWebhookRefs(null), []);
    assert.deepEqual(extractWebhookRefs({ id: "top-level-tidak-dipakai" }), []);
  });

  it("deteksi 400 'redirectUrl is not supported'", () => {
    assert.equal(isRedirectUrlRejected(400, { messages: "redirectUrl is not supported on payment requests" }), true);
    assert.equal(isRedirectUrlRejected(400, { messages: "Validation error" }), false);
    assert.equal(isRedirectUrlRejected(429, { messages: "redirectUrl is not supported" }), false);
  });

  it("APP_BASE_URL diutamakan, cadangan origin request", () => {
    assert.equal(resolveAppBaseUrl("https://dimentoring.id/", "https://preview.vercel.app"), "https://dimentoring.id");
    assert.equal(resolveAppBaseUrl("", "https://preview.vercel.app"), "https://preview.vercel.app");
    assert.equal(resolveAppBaseUrl("bukan url", "https://preview.vercel.app"), "https://preview.vercel.app");
  });
});

describe("file statis", () => {
  it("checkout & halaman menunggu tidak memuat snap.js / teks nomor VA", () => {
    for (const file of [
      "components/siswa/CheckoutForm.tsx",
      "components/siswa/PaymentStatusPoller.tsx",
      "app/(protected)/(siswa)/checkout/[kelasId]/page.tsx",
      "app/(protected)/(siswa)/payment-status/[orderId]/page.tsx",
    ]) {
      const source = readFileSync(file, "utf8");
      assert.doesNotMatch(source, /snap\.js|window\.snap|midtrans/i, file);
      assert.doesNotMatch(source, /nomor VA/i, file);
    }
  });

  it(".env.example cuma placeholder tanpa nilai (4 payment + bendera Lead Capture + saklar Jadi Mentor + email Resend + WhatsApp Fonnte + saklar Latihan Siswa + pengaman pendaftaran), tanpa variabel Midtrans", () => {
    const lines = readFileSync(".env.example", "utf8")
      .split(/\r?\n/)
      .filter((line) => line.trim() && !line.trim().startsWith("#"));
    assert.deepEqual(lines, [
      "PAYMENT_PROVIDER=",
      "MAYAR_API_KEY=",
      "MAYAR_BASE_URL=",
      "APP_BASE_URL=",
      "NEXT_PUBLIC_LEAD_CAPTURE_ENABLED=",
      "NEXT_PUBLIC_JADI_MENTOR_AKTIF=",
      "NEXT_PUBLIC_META_PIXEL_ID=",
      "RESEND_API_KEY=",
      "EMAIL_FROM_ADDRESS=",
      "EMAIL_FROM_NAME=",
      "EMAIL_REPLY_TO=",
      "NEXT_PUBLIC_TURNSTILE_SITE_KEY=",
      "TURNSTILE_SECRET_KEY=",
      "VERIFIKASI_EMAIL_AKTIF=",
      "FONNTE_TOKEN=",
      "WA_NOTIF_ENABLED=",
      "WA_NOTIF_BATAS_HARIAN=",
      "SESI_PILIHAN_AKTIF=",
      "SILABUS_SNBT_AKTIF=",
      "LATIHAN_SISWA_AKTIF=",
    ]);
  });
});

// ---------------------------------------------------------------------------
// Route create & webhook terhadap Supabase + Mayar tiruan
// ---------------------------------------------------------------------------

type Row = Record<string, unknown>;
let db: Record<string, Row[]>;
let failOnce: { table: string; op: string } | null = null;
let idSeq = 0;

type Result = { data: unknown; error: { code: string; message: string } | null; count?: number };

class FakeQuery implements PromiseLike<Result> {
  private filters: ((row: Row) => boolean)[] = [];
  private op: "select" | "update" | "insert" | "upsert" = "select";
  private values: Row[] = [];
  private upsertOpts: { onConflict?: string; ignoreDuplicates?: boolean } = {};
  private limitN: number | null = null;
  private returning = false;

  constructor(private table: string) {}

  select() {
    this.returning = true;
    return this;
  }
  update(values: Row) {
    this.op = "update";
    this.values = [values];
    return this;
  }
  insert(values: Row | Row[]) {
    this.op = "insert";
    this.values = Array.isArray(values) ? values : [values];
    return this;
  }
  upsert(values: Row | Row[], opts: { onConflict?: string; ignoreDuplicates?: boolean } = {}) {
    this.op = "upsert";
    this.values = Array.isArray(values) ? values : [values];
    this.upsertOpts = opts;
    return this;
  }
  eq(column: string, value: unknown) {
    this.filters.push((row) => row[column] === value);
    return this;
  }
  neq(column: string, value: unknown) {
    this.filters.push((row) => row[column] !== value);
    return this;
  }
  is(column: string, value: unknown) {
    this.filters.push((row) => (row[column] ?? null) === value);
    return this;
  }
  not(column: string, _op: string, value: unknown) {
    this.filters.push((row) => (row[column] ?? null) !== value);
    return this;
  }
  in(column: string, values: unknown[]) {
    this.filters.push((row) => values.includes(row[column]));
    return this;
  }
  order() {
    return this;
  }
  limit(n: number) {
    this.limitN = n;
    return this;
  }
  maybeSingle() {
    return this.run().then((r) => ({ ...r, data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data }));
  }
  single() {
    return this.run().then((r) => ({ ...r, data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data }));
  }
  then<A, B>(onfulfilled?: ((value: Result) => A | PromiseLike<A>) | null, onrejected?: ((reason: unknown) => B | PromiseLike<B>) | null) {
    return this.run().then(onfulfilled, onrejected);
  }

  private async run(): Promise<Result> {
    if (failOnce && failOnce.table === this.table && failOnce.op === this.op) {
      failOnce = null;
      return { data: null, error: { code: "XX000", message: "gagal tiruan" } };
    }
    const rows = (db[this.table] ??= []);
    const match = (row: Row) => this.filters.every((f) => f(row));

    if (this.op === "update") {
      const hit = rows.filter(match);
      for (const row of hit) Object.assign(row, this.values[0]);
      return { data: this.returning ? hit : null, error: null };
    }
    if (this.op === "insert" || this.op === "upsert") {
      const out: Row[] = [];
      const keys = this.upsertOpts.onConflict?.split(",") ?? [];
      for (const value of this.values) {
        const existing = keys.length ? rows.find((row) => keys.every((k) => row[k] === value[k])) : undefined;
        if (existing) {
          if (!this.upsertOpts.ignoreDuplicates) Object.assign(existing, value);
          out.push(existing);
        } else {
          const row = { id: `${this.table}-${++idSeq}`, ...value };
          rows.push(row);
          out.push(row);
        }
      }
      return { data: this.returning ? out : null, error: null };
    }
    let hit = rows.filter(match);
    if (this.limitN !== null) hit = hit.slice(0, this.limitN);
    return { data: hit, error: null, count: hit.length };
  }
}

/** Respons Mayar tiruan per gateway_reference. */
let mayarPayments: Record<string, { status: string; amount: number; trx?: { id: string; status: string; amount: number } }>;
let mayarCalls: string[];
/** Panggilan rpc() — pencatatan anomali (db/add_latihan_3b1.sql) diperiksa dari sini. */
const rpcCalls: { nama: string; args: Record<string, unknown> }[] = [];
let anomaliGagal = false;
/** Kode galat untuk rpc enrollment_aktifkan_ulang (null = berhasil). */
let ulangGalat: string | null = null;
const anomaliDicatat = () => rpcCalls.filter((c) => c.nama === "catat_pembayaran_anomali").map((c) => `${c.args.p_payment_id}:${c.args.p_jenis}`);

async function fakeFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = String(input);
  mayarCalls.push(`${init?.method ?? "GET"} ${url}`);
  assert.ok(url.startsWith("https://api.mayar.io/hl/v2/"), `fetch ke host tak terduga: ${url}`);
  const reply = (statusCode: number, data: unknown) =>
    new Response(JSON.stringify({ statusCode, messages: statusCode === 200 ? "success" : "Not Found", data }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });

  const path = url.slice("https://api.mayar.io/hl/v2".length);
  if (path === "/payments/create") {
    const body = JSON.parse(String(init?.body));
    const id = `mayar-${++idSeq}`;
    mayarPayments[id] = { status: "unpaid", amount: body.amount };
    return reply(200, { id, transactionId: `trx-${id}`, link: `https://contoh.myr.id/invoices/${id}`, redirectUrl: body.redirectUrl ?? null });
  }
  const paymentMatch = path.match(/^\/payments\/([^/]+)$/);
  if (paymentMatch) {
    const p = mayarPayments[decodeURIComponent(paymentMatch[1])];
    if (!p) return reply(404, null);
    return reply(200, { id: paymentMatch[1], status: p.status, amount: p.amount, transactions: p.trx ? [{ id: p.trx.id }] : [] });
  }
  const trxMatch = path.match(/^\/transactions\/([^/]+)$/);
  if (trxMatch) {
    const entry = Object.entries(mayarPayments).find(([, p]) => p.trx?.id === decodeURIComponent(trxMatch[1]));
    if (!entry) return reply(404, null);
    const [linkId, p] = entry;
    return reply(200, { id: p.trx!.id, status: p.trx!.status, amount: p.trx!.amount, paymentMethod: "QRIS", paymentLinkId: linkId });
  }
  return reply(404, null);
}

type WebhookModule = typeof import("@/app/api/payment/webhook/mayar/route");
type CreateModule = typeof import("@/app/api/payment/create/route");
type SessionModule = typeof import("@/lib/auth/session");
let webhookRoute: WebhookModule;
let createRoute: CreateModule;
let sessionLib: SessionModule;

const SISWA = "siswa-1";
const KELAS = "kelas-1";

before(async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://localhost:54321";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-key";
  process.env.SESSION_SECRET = "test-session-secret";
  process.env.MAYAR_BASE_URL = "https://api.mayar.io";
  process.env.MAYAR_API_KEY = "kunci-tiruan";
  process.env.APP_BASE_URL = "https://dimentoring.id";
  delete process.env.PAYMENT_PROVIDER;
  delete process.env.VERCEL_ENV;
  const { supabaseServer } = await import("@/lib/supabase/server");
  (await import("./helpers/sesiUji")).izinkanSesiUji(supabaseServer);
  (supabaseServer as unknown as { from: (t: string) => FakeQuery }).from = (table: string) => new FakeQuery(table);
  (supabaseServer as unknown as { rpc: (n: string, a: Record<string, unknown>) => Promise<unknown> }).rpc = async (nama, args) => {
    rpcCalls.push({ nama, args });
    if (nama === "enrollment_aktifkan_ulang" && ulangGalat) return { data: null, error: { code: ulangGalat, message: "galat tiruan" } };
    if (nama === "catat_pembayaran_anomali" && anomaliGagal) return { data: null, error: { code: "XX000", message: "gagal tiruan" } };
    return { data: { status: "tidak_ada" }, error: null };
  };
  globalThis.fetch = fakeFetch as typeof fetch;

  webhookRoute = await import("@/app/api/payment/webhook/mayar/route");
  createRoute = await import("@/app/api/payment/create/route");
  sessionLib = await import("@/lib/auth/session");
});

beforeEach(() => {
  failOnce = null;
  mayarCalls = [];
  mayarPayments = {
    "mayar-lunas": { status: "paid", amount: 90000, trx: { id: "trx-lunas", status: "paid", amount: 90000 } },
    "mayar-belum": { status: "unpaid", amount: 90000 },
    "mayar-kurang": { status: "paid", amount: 90000, trx: { id: "trx-kurang", status: "paid", amount: 1000 } },
  };
  const payment = (id: string, gatewayReference: string): Row => ({
    id,
    user_id: SISWA,
    item_type: "kelas",
    item_id: KELAS,
    order_id: `DMT-${id}`,
    status: "menunggu",
    jumlah: 90000,
    jumlah_sebelum_diskon: 100000,
    kode_promo_id: null,
    gateway_reference: gatewayReference,
    dibuat_pada: new Date().toISOString(),
    mentor_offline_id: null,
    lokasi_siswa_lat: null,
    lokasi_siswa_lng: null,
    jadwal_pilihan: null,
  });
  db = {
    payments: [payment("p-lunas", "mayar-lunas"), payment("p-belum", "mayar-belum"), payment("p-kurang", "mayar-kurang")],
    payment_subtes_pilihan: [{ payment_id: "p-lunas", subtes_id: "subtes-1" }],
    kelas: [
      {
        id: KELAS,
        nama: "Kelas Uji",
        harga: 90000,
        mode_pembelajaran: "online",
        link_lynkid: null,
        jadwal: null,
        jadwal_pilih_siswa: false,
        jumlah_sesi: 3,
        tampil_di_katalog: true,
        subtes_id: null,
      },
    ],
    users: [{ id: SISWA, nama: "Siswa", email: "siswa@example.com" }],
    enrollments: [],
    enrollment_subtes: [],
    sesi_kelas: [],
    notifikasi: [],
    referrals: [],
    kelas_mentor: [],
    kelas_subtes: [],
  };
});

async function postWebhook(payload: unknown) {
  const { NextRequest } = await import("next/server");
  return webhookRoute.POST(
    new NextRequest("http://localhost/api/payment/webhook/mayar", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    }),
  );
}

const snapshot = () => JSON.stringify(db);

describe("webhook Mayar", () => {
  it("webhook palsu (id tidak dikenal) tidak mengubah apa pun dan tidak memanggil Mayar", async () => {
    const before = snapshot();
    const res = await postWebhook({ event: "payment.received", data: { id: "palsu", productId: "palsu-2", status: true, amount: 90000 } });
    assert.equal(res.status, 200);
    assert.equal(snapshot(), before);
    assert.deepEqual(mayarCalls, []);
  });

  it("payload mengaku lunas tapi GET Mayar bilang unpaid -> tidak berubah", async () => {
    const before = snapshot();
    const res = await postWebhook({ event: "payment.received", data: { productId: "mayar-belum", status: true, amount: 90000 } });
    assert.equal(res.status, 200);
    assert.equal(snapshot(), before);
    assert.equal(mayarCalls.length, 1);
  });

  it("paid tapi nominal transaksi tidak cocok -> TIDAK dilunasi", async () => {
    const before = snapshot();
    const res = await postWebhook({ data: { productId: "mayar-kurang" } });
    assert.equal(res.status, 200);
    assert.equal(snapshot(), before);
  });

  it("webhook asli: lunas, enrollment + subtes + sesi + notifikasi; dicocokkan lewat data.id kalau productId tidak cocok", async () => {
    const res = await postWebhook({ data: { productId: "bukan-ini", id: "mayar-lunas" } });
    assert.equal(res.status, 200);
    const payment = db.payments.find((p) => p.id === "p-lunas")!;
    assert.equal(payment.status, "berhasil");
    assert.equal(payment.metode, "qris");
    assert.ok(payment.tanggal_lunas);
    assert.equal(db.enrollments.length, 1);
    assert.equal(db.enrollments[0].status_pembayaran, "lunas");
    assert.equal(db.enrollment_subtes.length, 1);
    assert.equal(db.sesi_kelas.length, 3);
    assert.equal(db.notifikasi.length, 1);
  });

  it("webhook ganda tidak membuat enrollment/sesi/notifikasi ganda", async () => {
    for (let i = 0; i < 3; i++) {
      assert.equal((await postWebhook({ data: { productId: "mayar-lunas" } })).status, 200);
    }
    assert.equal(db.enrollments.length, 1);
    assert.equal(db.enrollment_subtes.length, 1);
    assert.equal(db.sesi_kelas.length, 3);
    assert.equal(db.notifikasi.length, 1);
  });

  it("langkah pasca-lunas gagal -> HTTP 500; kiriman ulang melengkapinya tanpa duplikat", async () => {
    failOnce = { table: "enrollments", op: "upsert" };
    assert.equal((await postWebhook({ data: { productId: "mayar-lunas" } })).status, 500);
    assert.equal(db.payments.find((p) => p.id === "p-lunas")!.status, "berhasil");
    assert.equal(db.enrollments.length, 0);
    assert.equal(db.notifikasi.length, 0);

    assert.equal((await postWebhook({ data: { productId: "mayar-lunas" } })).status, 200);
    assert.equal(db.enrollments.length, 1);
    assert.equal(db.sesi_kelas.length, 3);
    assert.equal(db.notifikasi.length, 1);

    assert.equal((await postWebhook({ data: { productId: "mayar-lunas" } })).status, 200);
    assert.equal(db.notifikasi.length, 1);
  });

  it("anomali: paid di Mayar tapi payment 'gagal' / 'refunded' / kedaluwarsa -> dicatat, status TIDAK berubah", async () => {
    rpcCalls.length = 0;
    const p = db.payments.find((x) => x.id === "p-lunas")!;
    p.status = "gagal";
    assert.equal((await postWebhook({ data: { productId: "mayar-lunas" } })).status, 200);
    p.status = "refunded";
    assert.equal((await postWebhook({ data: { productId: "mayar-lunas" } })).status, 200);
    p.status = "gagal";
    p.dibuat_pada = new Date(Date.now() - 30 * 3600 * 1000).toISOString();
    assert.equal((await postWebhook({ data: { productId: "mayar-lunas" } })).status, 200);
    assert.deepEqual(anomaliDicatat(), ["p-lunas:lunas_setelah_gagal", "p-lunas:lunas_setelah_refund", "p-lunas:lunas_setelah_kedaluwarsa"]);
    assert.equal(p.status, "gagal");
    assert.equal(db.enrollments.length, 0);
  });

  it("Paket Latihan: webhook paid datang SETELAH tagihan ditutup (gagal/kedaluwarsa) -> uang tidak hilang diam-diam: anomali dicatat, tanpa akses, status tetap", async () => {
    const p = db.payments.find((x) => x.id === "p-lunas")!;
    p.item_type = "paket_latihan";
    p.status = "gagal"; // hasil latihan_gagalkan_tagihan (lazy) atau recheck

    // Ditutup lazy sebelum 24 jam / oleh recheck: lunas_setelah_gagal.
    rpcCalls.length = 0;
    p.dibuat_pada = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
    assert.equal((await postWebhook({ data: { productId: "mayar-lunas" } })).status, 200);
    // Ditutup lazy karena lewat 24 jam: lunas_setelah_kedaluwarsa.
    p.dibuat_pada = new Date(Date.now() - 30 * 3600 * 1000).toISOString();
    assert.equal((await postWebhook({ data: { productId: "mayar-lunas" } })).status, 200);

    assert.deepEqual(anomaliDicatat(), ["p-lunas:lunas_setelah_gagal", "p-lunas:lunas_setelah_kedaluwarsa"]);
    assert.equal(p.status, "gagal", "status TIDAK boleh berubah lewat webhook terlambat; Admin yang memutuskan");
    assert.equal(
      rpcCalls.some((c) => c.nama === "latihan_fulfill_pembayaran"),
      false,
      "tidak ada akses yang diberikan dari pembayaran yang sudah ditutup",
    );
  });

  it("anomali: nominal Mayar tidak cocok -> nominal_beda dicatat dan TIDAK dilunasi; pembayaran normal tidak mencatat anomali", async () => {
    rpcCalls.length = 0;
    assert.equal((await postWebhook({ data: { productId: "mayar-kurang" } })).status, 200);
    assert.deepEqual(anomaliDicatat(), ["p-kurang:nominal_beda"]);
    assert.equal(db.payments.find((x) => x.id === "p-kurang")!.status, "menunggu");
    rpcCalls.length = 0;
    assert.equal((await postWebhook({ data: { productId: "mayar-lunas" } })).status, 200);
    assert.deepEqual(anomaliDicatat(), []);
  });

  it("beli ulang: galat 42501 pada enrollment_aktifkan_ulang untuk pendaftaran BARU -> webhook 200, pendaftaran dibuat, anomali dicatat", async () => {
    rpcCalls.length = 0;
    ulangGalat = "42501";
    try {
      assert.equal((await postWebhook({ data: { productId: "mayar-lunas" } })).status, 200);
    } finally {
      ulangGalat = null;
    }
    assert.equal(db.enrollments.length, 1);
    assert.equal(db.sesi_kelas.length, 3);
    assert.deepEqual(anomaliDicatat(), ["p-lunas:fulfillment_gagal"]);
  });

  it("beli ulang: galat pada enrollment_aktifkan_ulang untuk BEKAS REFUND -> 500 (diulang webhook), tidak ada pendaftaran diubah; sukses setelah galat hilang", async () => {
    db.enrollments.push({ id: "e-lama", user_id: SISWA, kelas_id: KELAS, status_pembayaran: "lunas", alasan_keluar: "refund" });
    ulangGalat = "42501";
    try {
      assert.equal((await postWebhook({ data: { productId: "mayar-lunas" } })).status, 500);
    } finally {
      ulangGalat = null;
    }
    assert.equal(db.enrollments.length, 1);
    assert.equal(db.enrollments[0].alasan_keluar, "refund");
    assert.equal(db.notifikasi.length, 0);
    assert.equal((await postWebhook({ data: { productId: "mayar-lunas" } })).status, 200);
  });

  it("anomali tutup otomatis: payment yang dilunasi memanggil tutup_anomali_otomatis('nominal_beda'); nominal salah dan payment gagal tidak", async () => {
    rpcCalls.length = 0;
    assert.equal((await postWebhook({ data: { productId: "mayar-lunas" } })).status, 200);
    const tutup = () => rpcCalls.filter((c) => c.nama === "tutup_anomali_otomatis").map((c) => `${c.args.p_payment_id}:${c.args.p_jenis}`);
    assert.deepEqual(tutup(), ["p-lunas:nominal_beda"]);
    rpcCalls.length = 0;
    assert.equal((await postWebhook({ data: { productId: "mayar-kurang" } })).status, 200);
    db.payments.find((x) => x.id === "p-belum")!.status = "gagal";
    assert.equal((await postWebhook({ data: { productId: "mayar-belum" } })).status, 200);
    assert.deepEqual(tutup(), []);
  });

  it("anomali: pencatatan anomali yang gagal TIDAK menggagalkan webhook", async () => {
    anomaliGagal = true;
    try {
      db.payments.find((x) => x.id === "p-lunas")!.status = "gagal";
      assert.equal((await postWebhook({ data: { productId: "mayar-lunas" } })).status, 200);
    } finally {
      anomaliGagal = false;
    }
  });

  it("payment yang sudah 'gagal' tidak dihidupkan lagi oleh webhook", async () => {
    db.payments.find((p) => p.id === "p-lunas")!.status = "gagal";
    assert.equal((await postWebhook({ data: { productId: "mayar-lunas" } })).status, 200);
    assert.equal(db.payments.find((p) => p.id === "p-lunas")!.status, "gagal");
    assert.equal(db.enrollments.length, 0);
  });
});

describe("POST /api/payment/create (Mayar)", () => {
  async function postCreate() {
    const { NextRequest } = await import("next/server");
    const token = sessionLib.createSessionToken({ userId: SISWA, role: "student" });
    return createRoute.POST(
      new NextRequest("http://localhost/api/payment/create", {
        method: "POST",
        headers: { cookie: `${sessionLib.SESSION_COOKIE_NAME}=${token}`, "content-type": "application/json" },
        body: JSON.stringify({ kelasId: KELAS }),
      }),
    );
  }

  async function withFlag<T>(value: string | undefined, fn: () => Promise<T>): Promise<T> {
    const semula = process.env.NEXT_PUBLIC_CHECKOUT_INTERNAL_READY;
    if (value === undefined) delete process.env.NEXT_PUBLIC_CHECKOUT_INTERNAL_READY;
    else process.env.NEXT_PUBLIC_CHECKOUT_INTERNAL_READY = value;
    try {
      return await fn();
    } finally {
      if (semula === undefined) delete process.env.NEXT_PUBLIC_CHECKOUT_INTERNAL_READY;
      else process.env.NEXT_PUBLIC_CHECKOUT_INTERNAL_READY = semula;
    }
  }

  it('flag bukan "true" -> 403, tidak ada payment & tidak ada panggilan ke Mayar', async () => {
    const jumlahAwal = db.payments.length;
    for (const nilai of [undefined, "True", "1"]) {
      assert.equal((await withFlag(nilai, postCreate)).status, 403);
    }
    assert.equal(db.payments.length, jumlahAwal);
    assert.deepEqual(mayarCalls, []);
  });

  it("flag \"true\" -> payment request Mayar dibuat, gateway_reference + 'menunggu' tersimpan di INSERT yang sama", async () => {
    const res = await withFlag("true", postCreate);
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.match(json.paymentUrl, /^https:\/\/contoh\.myr\.id\/invoices\//);
    const baru = db.payments.find((p) => p.order_id === json.orderId)!;
    assert.equal(baru.status, "menunggu");
    assert.equal(baru.jumlah, 90000);
    assert.ok(mayarPayments[baru.gateway_reference as string], "gateway_reference = id payment request Mayar");
    assert.deepEqual(mayarCalls, ["POST https://api.mayar.io/hl/v2/payments/create"]);
  });

  it("Mayar menolak create -> 502 ramah, log server memuat status HTTP + pesan Mayar, TANPA API key/email/Bearer", async () => {
    const fetchAsli = globalThis.fetch;
    const consoleErrorAsli = console.error;
    const log: string[] = [];
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ statusCode: 400, messages: "amount tidak valid" }), {
        status: 400,
        headers: { "content-type": "application/json" },
      })) as typeof fetch;
    console.error = (...args: unknown[]) => log.push(args.map(String).join(" "));
    let res: Response;
    try {
      res = await withFlag("true", postCreate);
    } finally {
      globalThis.fetch = fetchAsli;
      console.error = consoleErrorAsli;
    }
    assert.equal(res.status, 502);
    assert.match((await res.json()).error, /Gagal membuat transaksi pembayaran ke gateway/);
    const teksLog = log.join("\n");
    assert.match(teksLog, /\[payment\/create\] mayar createPayment failed/);
    assert.match(teksLog, /HTTP 400/);
    assert.match(teksLog, /amount tidak valid/);
    assert.ok(!teksLog.includes("kunci-tiruan"), "API key bocor ke log");
    assert.ok(!teksLog.includes("siswa@example.com"), "email bocor ke log");
    assert.ok(!/bearer/i.test(teksLog), "header Authorization bocor ke log");
  });
});

describe("harga aktif = harga asli setelah diskon_persen kelas (tagihan sama dengan harga tampil)", () => {
  const PROMO_10: Row = {
    id: "promo-10",
    kode: "HEMAT10",
    tipe_diskon: "persen",
    nilai_diskon: 10,
    tanggal_mulai: null,
    tanggal_selesai: null,
    kuota_pemakaian: null,
    jumlah_terpakai: 0,
    status: "aktif",
    berlaku_semua_kelas: true,
  };

  function aturKelas(harga: number, diskonPersen: number | undefined) {
    const kelas = db.kelas[0];
    kelas.harga = harga;
    if (diskonPersen === undefined) delete kelas.diskon_persen;
    else kelas.diskon_persen = diskonPersen;
  }

  async function sesi() {
    const { NextRequest } = await import("next/server");
    const token = sessionLib.createSessionToken({ userId: SISWA, role: "student" });
    return { NextRequest, cookie: `${sessionLib.SESSION_COOKIE_NAME}=${token}` };
  }

  async function buat(body: Record<string, unknown> = {}) {
    const { NextRequest, cookie } = await sesi();
    const semula = process.env.NEXT_PUBLIC_CHECKOUT_INTERNAL_READY;
    process.env.NEXT_PUBLIC_CHECKOUT_INTERNAL_READY = "true";
    try {
      const res = await createRoute.POST(
        new NextRequest("http://localhost/api/payment/create", {
          method: "POST",
          headers: { cookie, "content-type": "application/json" },
          body: JSON.stringify({ kelasId: KELAS, ...body }),
        }),
      );
      const json = await res.json();
      const payment = db.payments.find((p) => p.order_id === json.orderId) ?? null;
      return { res, json, payment };
    } finally {
      if (semula === undefined) delete process.env.NEXT_PUBLIC_CHECKOUT_INTERNAL_READY;
      else process.env.NEXT_PUBLIC_CHECKOUT_INTERNAL_READY = semula;
    }
  }

  function jumlahDiMayar(payment: Row | null): number {
    return mayarPayments[payment!.gateway_reference as string].amount;
  }

  it("50000 diskon 20% -> invoice Mayar, payments.jumlah, dan jumlah_sebelum_diskon = 40000", async () => {
    aturKelas(50000, 20);
    const { res, payment } = await buat();
    assert.equal(res.status, 200);
    assert.equal(jumlahDiMayar(payment), 40000);
    assert.equal(payment!.jumlah, 40000);
    assert.equal(payment!.jumlah_sebelum_diskon, 40000);
  });

  it("dengan kode promo: dihitung dari harga aktif (10% dari 40000 = 4000 -> 36000), bukan dari 50000", async () => {
    aturKelas(50000, 20);
    db.kode_promo = [{ ...PROMO_10 }];
    const { res, payment } = await buat({ kodePromo: "hemat10" });
    assert.equal(res.status, 200);
    assert.equal(payment!.jumlah_sebelum_diskon, 40000);
    assert.equal(payment!.jumlah, 36000);
    assert.equal(jumlahDiMayar(payment), 36000);
    assert.equal(payment!.kode_promo_id, "promo-10");
  });

  it("tanpa diskon (0 atau kolom kosong) -> tagihan = harga penuh 50000", async () => {
    for (const diskon of [0, undefined]) {
      aturKelas(50000, diskon);
      const { res, payment } = await buat();
      assert.equal(res.status, 200);
      assert.equal(payment!.jumlah, 50000);
      assert.equal(payment!.jumlah_sebelum_diskon, 50000);
      assert.equal(jumlahDiMayar(payment), 50000);
      db.payments = db.payments.filter((p) => p !== payment);
    }
  });

  it("kelas gratis (harga 0) tetap jalan dan tetap 0, walau diskon terisi", async () => {
    aturKelas(0, 50);
    const { res, payment } = await buat();
    assert.equal(res.status, 200);
    assert.equal(payment!.jumlah, 0);
    assert.equal(payment!.jumlah_sebelum_diskon, 0);
  });

  it("diskon 100% -> 0, bukan negatif; diskon kotor (>100 / negatif / bukan angka) tidak pernah melampaui harga asli", async () => {
    const checkout = await import("@/lib/payment/getKelasForCheckout");
    for (const [diskon, harapan] of [[100, 0], [150, 0], [-5, 50000], [Number.NaN, 50000]] as const) {
      aturKelas(50000, diskon);
      assert.equal((await checkout.getKelasForCheckout(KELAS))!.hargaAktif, harapan, `diskon ${diskon}`);
    }
  });

  it("klien tidak bisa menimpa jumlah: harga/jumlah/total/hargaAktif/diskonPersen di body diabaikan", async () => {
    aturKelas(50000, 20);
    const { res, payment } = await buat({ harga: 1, jumlah: 1, total: 1, hargaAktif: 1, diskonPersen: 99, jumlah_sebelum_diskon: 1 });
    assert.equal(res.status, 200);
    assert.equal(payment!.jumlah, 40000);
    assert.equal(payment!.jumlah_sebelum_diskon, 40000);
    assert.equal(jumlahDiMayar(payment), 40000);
  });

  it("validate-promo: subtotal = harga aktif dan diskon dihitung darinya (checkout = yang ditagih)", async () => {
    aturKelas(50000, 20);
    db.kode_promo = [{ ...PROMO_10 }];
    const { NextRequest, cookie } = await sesi();
    const route = await import("@/app/api/payment/validate-promo/route");
    const res = await route.POST(
      new NextRequest("http://localhost/api/payment/validate-promo", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ kelasId: KELAS, kode: "HEMAT10", subtotal: 1 }),
      }),
    );
    const json = await res.json();
    assert.equal(res.status, 200);
    assert.equal(json.subtotal, 40000);
    assert.equal(json.diskon, 4000);
    assert.equal(json.total, 36000);
  });

  it("webhook hanya membandingkan dengan payments.jumlah: nominal 40000 -> lunas; 50000 (harga asli) -> TIDAK lunas", async () => {
    aturKelas(50000, 20);
    const { payment: benar } = await buat();
    const ref = benar!.gateway_reference as string;
    mayarPayments[ref] = { status: "paid", amount: 40000, trx: { id: "trx-benar", status: "paid", amount: 40000 } };
    assert.equal((await postWebhook({ data: { productId: ref } })).status, 200);
    assert.equal(benar!.status, "berhasil");

    // Siswa sudah lunas (create kedua akan 409) -> kosongkan, lalu ubah harga kelas:
    // webhook tidak boleh menghitung ulang dari kelas, hanya membandingkan dengan payments.jumlah.
    db.enrollments = [];
    db.kelas[0].diskon_persen = 0;
    db.kelas[0].harga = 99999;
    const { payment: salah } = await buat();
    const ref2 = salah!.gateway_reference as string;
    assert.equal(salah!.jumlah, 99999);
    mayarPayments[ref2] = { status: "paid", amount: 99999, trx: { id: "trx-salah", status: "paid", amount: 50000 } };
    assert.equal((await postWebhook({ data: { productId: ref2 } })).status, 200);
    assert.equal(salah!.status, "menunggu");
  });

  it("webhook tidak membaca harga kelas (tanpa kelas.harga / diskon_persen / hargaAktif)", () => {
    for (const file of ["app/api/payment/webhook/mayar/route.ts", "lib/payment/syncPayment.ts", "lib/payment/fulfillPayment.ts"]) {
      const isi = readFileSync(file, "utf8");
      assert.ok(!/hargaAktif|diskon_persen|kelas\.harga|\.select\([^)]*\bharga\b/.test(isi), `${file} menghitung/membaca harga kelas`);
    }
  });

  it("jalur payment hanya memakai hargaAktif, tidak ada kelas.harga mentah untuk menagih", () => {
    // create & validate-promo menagih lewat hitungCheckout (lib/payment/hitungCheckout.ts), bukan kelas.harga.
    for (const file of ["app/api/payment/create/route.ts", "app/api/payment/validate-promo/route.ts"]) {
      const isi = readFileSync(file, "utf8");
      assert.ok(isi.includes("hitungCheckout("), `${file} tidak memakai hitungCheckout`);
      assert.ok(!/kelas\.harga\b/.test(isi), `${file} masih memakai kelas.harga`);
    }
    const hitung = readFileSync("lib/payment/hitungCheckout.ts", "utf8");
    assert.ok(hitung.includes("kelas.hargaAktif"));
    // kelas.harga mentah hanya sebagai masukan rumus (hargaNormal), tidak pernah sebagai nominal tagihan.
    const mentah = hitung.match(/kelas\.harga\b(?!Aktif)/g) ?? [];
    const sahMentah = hitung.match(/hargaNormal: kelas\.harga,/g) ?? [];
    assert.equal(mentah.length, sahMentah.length);
  });

  it('teks urgensi "Buruan daftar sebelum promo berakhir!" sudah tidak ada di kode', () => {
    const isi = readFileSync("components/ui/KelasCardVisual.tsx", "utf8");
    assert.ok(!/Buruan daftar/i.test(isi));
    assert.ok(!/sebelum promo berakhir/i.test(isi));
  });
});

describe("POST /api/admin/payment/recheck", () => {
  async function postRecheck(role: "admin" | "student", body?: unknown) {
    const { NextRequest } = await import("next/server");
    const route = await import("@/app/api/admin/payment/recheck/route");
    const token = sessionLib.createSessionToken({ userId: "u-1", role });
    return route.POST(
      new NextRequest("http://localhost/api/admin/payment/recheck", {
        method: "POST",
        headers: { cookie: `${sessionLib.SESSION_COOKIE_NAME}=${token}`, "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
  }

  it("bukan Admin -> 403 tanpa menyentuh apa pun", async () => {
    const before = snapshot();
    assert.equal((await postRecheck("student")).status, 403);
    assert.equal(snapshot(), before);
    assert.deepEqual(mayarCalls, []);
  });

  it("batch: paid -> lunas, unpaid < 24 jam tetap menunggu, unpaid > 24 jam -> gagal, nominal salah tetap menunggu", async () => {
    db.payments.push({
      ...db.payments.find((p) => p.id === "p-belum")!,
      id: "p-lama",
      order_id: "DMT-p-lama",
      gateway_reference: "mayar-lama",
      dibuat_pada: new Date(Date.now() - 25 * 3600_000).toISOString(),
    });
    mayarPayments["mayar-lama"] = { status: "unpaid", amount: 90000 };

    const res = await postRecheck("admin");
    assert.equal(res.status, 200);
    const status = (id: string) => db.payments.find((p) => p.id === id)!.status;
    assert.equal(status("p-lunas"), "berhasil");
    assert.equal(status("p-belum"), "menunggu");
    assert.equal(status("p-lama"), "gagal");
    assert.equal(status("p-kurang"), "menunggu");
    assert.equal(db.enrollments.length, 1);
  });

  it("closed di Mayar -> gagal walau baru dibuat; satu orderId", async () => {
    mayarPayments["mayar-belum"].status = "closed";
    const res = await postRecheck("admin", { orderId: "DMT-p-belum" });
    assert.equal(res.status, 200);
    assert.equal(db.payments.find((p) => p.id === "p-belum")!.status, "gagal");
    assert.equal(db.payments.find((p) => p.id === "p-lunas")!.status, "menunggu");
  });
});
