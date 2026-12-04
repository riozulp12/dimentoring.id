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
});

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

  it("tanpa field kode (mis. dari /login): kode titipan tautan /r/ dipakai, lalu cookie dihapus", async () => {
    const r = await masukGoogle({}, "RIO09XYZ");
    assert.equal(db.referrals.length, 1);
    assert.equal(r.cookie?.value, "");
  });

  it("field yang sengaja dikosongkan di /daftar mengalahkan cookie", async () => {
    await masukGoogle({ kodeReferral: "" }, "RIO09XYZ");
    assert.equal(db.referrals.length, 0);
  });

  it("akun lama login ulang tidak membuat referral", async () => {
    emailToken = EMAIL_LAMA;
    const r = await masukGoogle({ kodeReferral: "RIO09XYZ" }, "RIO09XYZ");
    assert.equal(r.status, 200);
    assert.equal(db.referrals.length, 0);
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
      const r = await signInWithGoogleIdToken({ supabase, idToken: "id", kodeReferral: "abc" });
      assert.equal(isi.kodeReferral, "abc");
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

  it("daftar email memakai pencatat yang sama; /daftar memeriksa, mengirim ke Google, dan menampilkan warnings", () => {
    assert.match(baca("app/api/auth/register/route.ts"), /await catatReferral\(userId, body\.kodeReferral\)/);
    const daftar = baca("app/(auth)/daftar/page.tsx");
    assert.match(daftar, /\/api\/referral\/cek/);
    assert.match(daftar, /signInWithGoogleIdToken\(\{[^}]*kodeReferral,/);
    assert.match(daftar, /PESAN_KODE_TIDAK_DIKENALI/);
    assert.match(daftar, /json\.warnings/);
    assert.match(daftar, /result\.warnings/);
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
