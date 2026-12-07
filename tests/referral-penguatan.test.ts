/**
 * Penguatan referral: kode lewat jalur Google, pencocokan longgar, pesan kode
 * tidak dikenali, serta penukaran dan konversi lewat RPC atomik.
 * Perilaku SQL-nya diuji di tests/referral-sql.test.ts. Supabase TIRUAN.
 *
 * Jalankan: npm test
 */
import "./helpers/envSupabaseUji";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { before, beforeEach, describe, it } from "node:test";
import { NextRequest } from "next/server";
import { buatFakeSupabase, type Db } from "./_fakeSupabase";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { signInWithGoogleIdToken } from "@/lib/auth/signInWithGoogleIdToken";
import { COOKIE_REFERRAL, PESAN_KODE_TIDAK_DIKENALI } from "@/lib/shared/referral";

const baca = (p: string) => readFileSync(p, "utf8");
const jwt = `a.${Buffer.from(JSON.stringify({ amr: [{ method: "oauth" }] })).toString("base64url")}.c`;
const EMAIL_BARU = "baru@contoh.id";
const EMAIL_LAMA = "lama@contoh.id";

let emailToken = EMAIL_BARU;
let db: Db;
let fake: ReturnType<typeof buatFakeSupabase>;
let google: typeof import("@/app/api/auth/google-callback/route").POST;
let tautan: typeof import("@/app/r/[kode]/route").GET;
let cek: typeof import("@/app/api/referral/cek/route").GET;
let tukar: typeof import("@/app/api/reward/tukar/route").POST;
let konversi: typeof import("@/lib/referral/convertReferralOnPayment").convertReferralOnPayment;
let register: typeof import("@/app/api/auth/register/route").POST;
let keputusan: typeof import("@/app/api/kelola-konten/redemption/[redemptionId]/route").PATCH;
let BATAS_LAJU_CEK_REFERRAL: number;

before(async () => {
  const { supabaseServer } = await import("@/lib/supabase/server");
  (await import("./helpers/sesiUji")).izinkanSesiUji(supabaseServer);
  Object.defineProperty(supabaseServer, "auth", {
    configurable: true,
    value: {
      getUser: async () => ({
        data: {
          user: {
            email: emailToken,
            email_confirmed_at: "2026-12-01T00:00:00Z",
            user_metadata: {},
            identities: [{ provider: "google", identity_data: { email: emailToken, email_verified: true, full_name: "Budi Baru" } }],
          },
        },
        error: null,
      }),
    },
  });
  Object.assign(supabaseServer as unknown as Record<string, unknown>, {
    from: (t: string) => fake.from(t),
    rpc: (n: string, a: Record<string, unknown>) => fake.rpc(n, a),
  });
  google = (await import("@/app/api/auth/google-callback/route")).POST;
  tautan = (await import("@/app/r/[kode]/route")).GET;
  cek = (await import("@/app/api/referral/cek/route")).GET;
  tukar = (await import("@/app/api/reward/tukar/route")).POST;
  konversi = (await import("@/lib/referral/convertReferralOnPayment")).convertReferralOnPayment;
  register = (await import("@/app/api/auth/register/route")).POST;
  keputusan = (await import("@/app/api/kelola-konten/redemption/[redemptionId]/route")).PATCH;
  BATAS_LAJU_CEK_REFERRAL = (await import("@/lib/latihan/http")).BATAS_LAJU_CEK_REFERRAL;
});

beforeEach(() => {
  emailToken = EMAIL_BARU;
  db = {
    users: [
      { id: "u-ajak", email: "ajak@contoh.id", kode_referral: "RIO09XYZ", referral_click_count: 0 },
      { id: "u-lama", email: EMAIL_LAMA, profiling_selesai: true, kode_referral: "LAM11AAA" },
    ],
    user_roles: [{ user_id: "u-lama", role_type: "student", status: "active" }],
    gamifikasi_profiles: [],
    referrals: [],
    lead_rate_limit: [],
  };
  fake = buatFakeSupabase(db);
  const hitungan = new Map<string, number>();
  fake.rpcHandlers.latihan_batas_laju = (a) => {
    const n = (hitungan.get(a.p_kunci as string) ?? 0) + 1;
    hitungan.set(a.p_kunci as string, n);
    return { data: n <= (a.p_batas as number), error: null };
  };
});

async function daftarEmail(isi: Record<string, unknown>, cookie?: string) {
  const headers = new Headers({ "content-type": "application/json" });
  if (cookie) headers.set("cookie", `${COOKIE_REFERRAL}=${cookie}`);
  const res = await register(
    new NextRequest("http://localhost/api/auth/register", {
      method: "POST",
      headers,
      body: JSON.stringify({ namaLengkap: "Budi Baru", email: EMAIL_BARU, password: "sandi-panjang-123", ...isi }),
    }),
  );
  return { status: res.status, body: await res.json(), cookie: res.cookies.get(COOKIE_REFERRAL) };
}

const perujuk = () => db.referrals.map((x) => x.referrer_id);

async function masukGoogle(isi: Record<string, unknown>, cookie?: string) {
  const headers = new Headers({ "content-type": "application/json", authorization: `Bearer ${jwt}` });
  if (cookie) headers.set("cookie", `${COOKIE_REFERRAL}=${cookie}`);
  const res = await google(
    new NextRequest("http://localhost/api/auth/google-callback", { method: "POST", headers, body: JSON.stringify(isi) }),
  );
  return { status: res.status, body: await res.json(), cookie: res.cookies.get(COOKIE_REFERRAL) };
}

describe("kode referral lewat jalur Google", () => {
  it("kode isian (huruf kecil, berspasi) tercatat untuk akun baru", async () => {
    const r = await masukGoogle({ kodeReferral: "  rio09xyz " });
    assert.equal(r.status, 200);
    assert.equal(r.body.warnings, undefined);
    assert.deepEqual(
      db.referrals.map((x) => [x.referrer_id, x.kode_referral, x.status]),
      [["u-ajak", "RIO09XYZ", "terdaftar"]],
    );
  });

  it("dari /daftar tanpa isian: kode titipan tautan /r/ dipakai, lalu cookie dihapus", async () => {
    for (const isi of [{ dariDaftar: true }, { dariDaftar: true, kodeReferral: "  " }]) {
      db.users = db.users.filter((u) => u.email !== EMAIL_BARU);
      db.referrals = [];
      const r = await masukGoogle(isi, "RIO09XYZ");
      assert.deepEqual(perujuk(), ["u-ajak"]);
      assert.equal(r.cookie?.value, "");
    }
  });

  it("akun baru di luar jalur daftar (/login) tidak terrujuk cookie lama; cookie tetap dibuang", async () => {
    const r = await masukGoogle({}, "RIO09XYZ");
    assert.equal(r.status, 200);
    assert.deepEqual(perujuk(), []);
    assert.equal(r.cookie?.value, "");
  });

  it("akun lama login ulang tidak membuat referral", async () => {
    emailToken = EMAIL_LAMA;
    const r = await masukGoogle({ kodeReferral: "RIO09XYZ" }, "RIO09XYZ");
    assert.equal(r.status, 200);
    assert.equal(db.referrals.length, 0);
    assert.equal(r.cookie, undefined); // titipan tidak disentuh
  });

  it("akun baru lalu penentuan sesi gagal: cookie tetap dihapus di respons galat", async () => {
    // Akun baru selalu lolos resolveSessionForUser saat ini; dipaksa gagal lewat cache modul.
    const muat = createRequire(__filename);
    const sesi = muat.resolve("../lib/auth/resolveSession");
    const rute = muat.resolve("../app/api/auth/google-callback/route");
    muat(sesi);
    const modulSesi = muat.cache[sesi] as NodeJS.Module;
    const [eksporAsli, ruteAsli, googleAsli] = [modulSesi.exports, muat.cache[rute], google];
    modulSesi.exports = { ...eksporAsli, resolveSessionForUser: async () => ({ ok: false, error: "galat", status: 500 }) };
    delete muat.cache[rute];
    try {
      google = muat(rute).POST;
      const r = await masukGoogle({ dariDaftar: true }, "RIO09XYZ");
      assert.equal(r.status, 500);
      assert.deepEqual(perujuk(), ["u-ajak"]);
      assert.equal(r.cookie?.value, "");
    } finally {
      modulSesi.exports = eksporAsli;
      muat.cache[rute] = ruteAsli;
      google = googleAsli;
    }
  });

  it("kode tidak dikenali: akun tetap dibuat, pesannya dikirim", async () => {
    const r = await masukGoogle({ kodeReferral: "TIDAKADA" });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.warnings, [PESAN_KODE_TIDAK_DIKENALI]);
    assert.equal(db.referrals.length, 0);
    assert.equal(db.users.length, 3);
  });

  it("klien mengirim kode dan meneruskan warnings", async () => {
    const asli = globalThis.fetch;
    let isi: Record<string, unknown> = {};
    globalThis.fetch = (async (_u: string, init: RequestInit) => {
      isi = JSON.parse(String(init.body));
      return new Response(JSON.stringify({ success: true, redirectTo: "/lengkapi-profil", warnings: ["w"] }));
    }) as typeof fetch;
    try {
      const supabase = {
        auth: {
          signInWithIdToken: async () => ({ data: { session: { access_token: "t", user: { email: EMAIL_BARU } } }, error: null }),
          signOut: async () => ({ error: null }),
        },
      } as unknown as Parameters<typeof signInWithGoogleIdToken>[0]["supabase"];
      const r = await signInWithGoogleIdToken({ supabase, idToken: "id", kodeReferral: "abc", dariDaftar: true });
      assert.deepEqual([isi.kodeReferral, isi.dariDaftar], ["abc", true]);
      assert.deepEqual(r.warnings, ["w"]);
    } finally {
      globalThis.fetch = asli;
    }
  });
});

describe("pencocokan kode", () => {
  const buka = (kode: string) => tautan(new NextRequest(`http://localhost/r/${kode}`), { params: Promise.resolve({ kode }) });
  const periksa = async (kode: string) =>
    (await cek(new NextRequest(`http://localhost/api/referral/cek?kode=${encodeURIComponent(kode)}`))).json();

  it("/r/ huruf kecil dikenali, diteruskan dalam bentuk baku, dan dititipkan ke cookie httpOnly", async () => {
    const res = await buka("rio09xyz");
    assert.match(res.headers.get("location") ?? "", /\/daftar\?ref=RIO09XYZ$/);
    const c = res.cookies.get(COOKIE_REFERRAL);
    assert.equal(c?.value, "RIO09XYZ");
    assert.equal(c?.httpOnly, true);
  });

  it("/r/ kode tak dikenal: tanpa ref dan tanpa titipan", async () => {
    const res = await buka("NGAWUR");
    assert.match(res.headers.get("location") ?? "", /\/daftar$/);
    assert.equal(res.cookies.get(COOKIE_REFERRAL), undefined);
  });

  it("pemeriksaan sebelum daftar: dikenali walau kecil/berspasi; karakter liar tidak jadi pola", async () => {
    assert.deepEqual(await periksa(" rio09XYZ "), { dikenal: true });
    for (const k of ["NGAWUR", "%", "RIO09XY_", ""]) assert.deepEqual(await periksa(k), { dikenal: false }, k);
  });

  it("pemeriksaan kode dibatasi per IP: 429 setelah batas, IP tidak disimpan mentah", async () => {
    const dari = (ip: string) =>
      cek(new NextRequest("http://localhost/api/referral/cek?kode=RIO09XYZ", { headers: { "x-forwarded-for": ip } }));
    for (let i = 0; i < BATAS_LAJU_CEK_REFERRAL; i += 1) assert.equal((await dari("203.0.113.7")).status, 200);
    const tolak = await dari("203.0.113.7");
    assert.equal(tolak.status, 429);
    assert.match((await tolak.json()).error, /Terlalu banyak percobaan/);
    assert.equal((await dari("203.0.113.8")).status, 200);
    assert.ok(!JSON.stringify(fake.rpcLog).includes("203.0.113."));
  });

  it("/daftar hanya mengirim kode yang terisi, menandai jalur daftar, memeriksa, dan menampilkan warnings", () => {
    const daftar = baca("app/(auth)/daftar/page.tsx");
    assert.match(daftar, /\/api\/referral\/cek/);
    assert.equal(daftar.match(/kodeReferral: kodeReferral\.trim\(\) \|\| undefined/g)?.length, 2);
    assert.match(daftar, /dariDaftar: true/);
    assert.doesNotMatch(baca("app/(auth)/login/page.tsx"), /dariDaftar/);
    assert.match(daftar, /PESAN_KODE_TIDAK_DIKENALI/);
    assert.match(daftar, /json\.warnings/);
    assert.match(daftar, /result\.warnings/);
  });
});

describe("kode referral lewat daftar email", () => {
  it("tanpa isian: cookie dipakai, lalu dihapus; isian kosong juga memakai cookie", async () => {
    for (const isi of [{}, { kodeReferral: "" }]) {
      db.users = db.users.filter((u) => u.email !== EMAIL_BARU);
      db.referrals = [];
      const r = await daftarEmail(isi, "RIO09XYZ");
      assert.equal(r.status, 201);
      assert.deepEqual(perujuk(), ["u-ajak"]);
      assert.equal(r.cookie?.value, "");
    }
  });

  it("isian pengguna mengalahkan cookie", async () => {
    await daftarEmail({ kodeReferral: "lam11aaa" }, "RIO09XYZ");
    assert.deepEqual(perujuk(), ["u-lama"]);
  });

  it("verifikasi email aktif: cookie tetap dihapus setelah akun dibuat", async () => {
    process.env.VERIFIKASI_EMAIL_AKTIF = "true";
    process.env.RESEND_API_KEY = "re_uji";
    db.verification_tokens = [];
    const asli = globalThis.fetch;
    globalThis.fetch = (async () => new Response("{}")) as typeof fetch; // tidak ada email sungguhan
    try {
      const r = await daftarEmail({}, "RIO09XYZ");
      assert.equal(r.body.perluVerifikasi, true);
      assert.equal(r.cookie?.value, "");
    } finally {
      globalThis.fetch = asli;
      delete process.env.VERIFIKASI_EMAIL_AKTIF;
      delete process.env.RESEND_API_KEY;
    }
  });
});

describe("keputusan penukaran lewat RPC", () => {
  const putus = (status: string) =>
    keputusan(
      new NextRequest("http://localhost/api/kelola-konten/redemption/rd-1", {
        method: "PATCH",
        headers: { cookie: `${SESSION_COOKIE_NAME}=${createSessionToken({ userId: "u-admin", role: "admin" })}` },
        body: JSON.stringify({ status }),
      }),
      { params: Promise.resolve({ redemptionId: "rd-1" }) },
    );

  it("memanggil putuskan_penukaran dan tidak menulis saldo/status sendiri", async () => {
    fake.rpcHandlers.putuskan_penukaran = () => ({ data: { status: "ok", user_id: "u-lama" }, error: null });
    db.gamifikasi_level_tier = [];
    assert.equal((await putus("gagal")).status, 200);
    assert.deepEqual(
      fake.rpcLog.filter((c) => c.nama === "putuskan_penukaran").map((c) => c.args),
      [{ p_redemption_id: "rd-1", p_status: "gagal" }],
    );
    assert.deepEqual(fake.tulisan(undefined, "reward_redemptions"), []);
    assert.deepEqual(fake.tulisan(undefined, "gamifikasi_profiles"), []);
  });

  it("sudah diproses = 409; galat RPC = 500", async () => {
    fake.rpcHandlers.putuskan_penukaran = () => ({ data: { status: "sudah_diproses" }, error: null });
    assert.equal((await putus("gagal")).status, 409);
    delete fake.rpcHandlers.putuskan_penukaran;
    assert.equal((await putus("gagal")).status, 500);
  });
});

describe("penukaran poin lewat RPC", () => {
  const kirim = async () => {
    const res = await tukar(
      new NextRequest("http://localhost/api/reward/tukar", {
        method: "POST",
        headers: { cookie: `${SESSION_COOKIE_NAME}=${createSessionToken({ userId: "u-lama", role: "student" })}` },
        body: JSON.stringify({ rewardCatalogId: "r-1" }),
      }),
    );
    return { status: res.status, body: await res.json() };
  };

  it("memanggil tukar_poin sekali dan tidak menulis saldo/stok sendiri", async () => {
    fake.rpcHandlers.tukar_poin = () => ({ data: { status: "ok", nama_reward: "Kaos" }, error: null });
    db.notifikasi = [];
    assert.equal((await kirim()).status, 200);
    assert.deepEqual(fake.rpcLog, [{ nama: "tukar_poin", args: { p_user_id: "u-lama", p_reward_id: "r-1" } }]);
    for (const t of ["gamifikasi_profiles", "reward_catalog", "reward_redemptions"]) {
      assert.deepEqual(fake.tulisan(undefined, t), [], t);
    }
  });

  it("status RPC dipetakan ke kode HTTP; galat RPC = 500 tanpa tulisan", async () => {
    for (const [status, http] of [["poin_kurang", 400], ["stok_habis", 409], ["reward_tidak_ada", 404]] as const) {
      fake.rpcHandlers.tukar_poin = () => ({ data: { status }, error: null });
      assert.equal((await kirim()).status, http, status);
    }
    delete fake.rpcHandlers.tukar_poin;
    assert.equal((await kirim()).status, 500);
  });
});

describe("konversi referral lewat RPC", () => {
  it("memanggil konversi_referral per pembayaran dan tidak menghitung poin di aplikasi", async () => {
    fake.rpcHandlers.konversi_referral = () => ({ data: { status: "tidak_ada" }, error: null });
    await konversi("p-1");
    assert.deepEqual(fake.rpcLog, [{ nama: "konversi_referral", args: { p_payment_id: "p-1" } }]);
    assert.deepEqual(fake.log, []);
  });

  it("galat RPC tidak dilempar (pembayaran tidak gagal gara-gara referral)", async () => {
    await konversi("p-1");
  });

  it("dipanggil juga pada pemrosesan ulang pembayaran, supaya konversi yang gagal bisa diulang", () => {
    const isi = baca("lib/payment/fulfillPayment.ts");
    assert.match(isi, /\n  await convertReferralOnPayment\(payment\.id\);/);
  });
});
