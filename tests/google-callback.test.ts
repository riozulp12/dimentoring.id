/**
 * Hotfix — POST /api/auth/google-callback hanya mempercayai token sesi Supabase
 * yang diverifikasi server (identitas Google), tidak pernah email dari body.
 * Supabase TIRUAN; tidak ada jaringan.
 */
import "./helpers/envSupabaseUji";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, beforeEach, describe, it } from "node:test";
import { NextRequest } from "next/server";
import { buatFakeSupabase, type Db } from "./_fakeSupabase";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth/session";
import { signInWithGoogleIdToken } from "@/lib/auth/signInWithGoogleIdToken";

const ADMIN = "admin@contoh.id";
const PENYERANG = "penyerang@contoh.id";

type Akun = { user: Record<string, unknown> } | "ditolak" | "putus";

/** JWT tiruan: hanya klaim amr yang dibaca; keabsahannya ditentukan getUser tiruan. */
const jwt = (nama: string, amr: unknown = [{ method: "oauth", timestamp: 1 }]) =>
  `kepala.${Buffer.from(JSON.stringify({ amr })).toString("base64url")}.${nama}`;

const akunGoogle = (email: string, lain: Record<string, unknown> = {}, identitas: Record<string, unknown> = {}): Akun => ({
  user: {
    email,
    email_confirmed_at: "2026-12-01T00:00:00Z",
    user_metadata: { full_name: "Nama Metadata" },
    identities: [{ provider: "google", identity_data: { email, email_verified: true, full_name: "Nama Google", ...identitas } }],
    ...lain,
  },
});

let POST: typeof import("@/app/api/auth/google-callback/route").POST;
let db: Db;
let fake: ReturnType<typeof buatFakeSupabase>;
let token: Map<string, Akun>;
let diperiksa: string[];

before(async () => {
  const { supabaseServer } = await import("@/lib/supabase/server");
  (await import("./helpers/sesiUji")).izinkanSesiUji(supabaseServer);
  Object.defineProperty(supabaseServer, "auth", {
    configurable: true,
    value: {
      getUser: async (t: string) => {
        diperiksa.push(t);
        const a = token.get(t) ?? "ditolak";
        if (a === "putus") throw new Error("jaringan putus");
        if (a === "ditolak") return { data: { user: null }, error: { message: "invalid JWT: token is expired", status: 403 } };
        return { data: { user: a.user }, error: null };
      },
    },
  });
  Object.assign(supabaseServer as unknown as Record<string, unknown>, { from: (t: string) => fake.from(t) });
  ({ POST } = await import("@/app/api/auth/google-callback/route"));
});

beforeEach(() => {
  db = {
    users: [{ id: "u-admin", email: ADMIN, profiling_selesai: true }],
    user_roles: [{ user_id: "u-admin", role_type: "admin", status: "active" }],
    gamifikasi_profiles: [],
  };
  fake = buatFakeSupabase(db);
  token = new Map();
  diperiksa = [];
});

async function kirim(isi: unknown, otorisasi?: string) {
  const headers = new Headers({ "content-type": "application/json" });
  if (otorisasi !== undefined) headers.set("authorization", otorisasi);
  const res = await POST(new NextRequest("http://localhost/api/auth/google-callback", { method: "POST", headers, body: JSON.stringify(isi) }));
  const sesi = res.cookies.get(SESSION_COOKIE_NAME)?.value;
  return { status: res.status, body: await res.json(), sesi: verifySessionToken(sesi), adaCookie: !!sesi };
}

const ditolak = async (isi: unknown, otorisasi?: string) => {
  const r = await kirim(isi, otorisasi);
  assert.equal(r.status, 401);
  assert.equal(r.adaCookie, false);
  assert.equal(r.body.success, false);
  assert.deepEqual(fake.log, [], "tidak ada tulisan ke database");
  return r;
};

describe("google-callback menolak identitas kiriman browser", () => {
  it("tanpa token: email siapa pun ditolak, token tidak ada artinya diperiksa", async () => {
    for (const otorisasi of [undefined, "", "Bearer ", "Basic abc", jwt("tanpa-bearer")]) {
      await ditolak({ email: ADMIN, nama: "x" }, otorisasi);
    }
    await ditolak({ email: "akun-baru@contoh.id" });
    assert.deepEqual(diperiksa, []);
  });

  it("token palsu atau kedaluwarsa ditolak", async () => {
    await ditolak({ email: ADMIN }, `Bearer ${jwt("palsu")}`);
  });

  it("email palsu: token sah milik orang lain tidak membuka akun yang disebut di body", async () => {
    token.set(jwt("p"), akunGoogle(PENYERANG));
    await ditolak({ email: ADMIN }, `Bearer ${jwt("p")}`);
  });

  it("wajib identitas Google", async () => {
    for (const identities of [[], undefined, [{ provider: "email", identity_data: { email: ADMIN, email_verified: true } }]]) {
      token.set(jwt("e"), akunGoogle(ADMIN, { identities }));
      await ditolak({ email: ADMIN }, `Bearer ${jwt("e")}`);
    }
  });

  it("sesi yang dibuat dengan password/OTP ditolak walau akunnya punya identitas Google", async () => {
    for (const amr of [[{ method: "password" }], ["otp"], [{ method: "oauth" }, { method: "magiclink" }], [], undefined]) {
      const t = jwt("s", amr === undefined ? null : amr);
      token.set(t, akunGoogle(ADMIN));
      await ditolak({ email: ADMIN }, `Bearer ${t}`);
    }
  });

  it("email akun yang diubah (tidak sama dengan email identitas Google) ditolak", async () => {
    token.set(jwt("u"), akunGoogle(PENYERANG, { email: ADMIN }));
    await ditolak({ email: ADMIN }, `Bearer ${jwt("u")}`);
  });

  it("email yang belum terverifikasi ditolak", async () => {
    for (const akun of [akunGoogle(ADMIN, { email_confirmed_at: null }), akunGoogle(ADMIN, {}, { email_verified: false })]) {
      token.set(jwt("v"), akun);
      await ditolak({ email: ADMIN }, `Bearer ${jwt("v")}`);
    }
  });

  it("pemeriksaan token gagal (jaringan) = ditolak, tidak diloloskan", async () => {
    token.set(jwt("j"), "putus");
    const r = await kirim({ email: ADMIN }, `Bearer ${jwt("j")}`);
    assert.deepEqual([r.status, r.adaCookie], [502, false]);
  });
});

describe("google-callback dengan token sah", () => {
  it("akun lama masuk; email boleh beda huruf besar atau tidak dikirim", async () => {
    token.set(jwt("a"), akunGoogle(ADMIN));
    for (const isi of [{ email: ADMIN }, { email: "  Admin@Contoh.id " }, {}]) {
      const r = await kirim(isi, `Bearer ${jwt("a")}`);
      assert.equal(r.status, 200);
      assert.deepEqual([r.sesi?.userId, r.sesi?.role], ["u-admin", "admin"]);
    }
  });

  it("akun baru memakai email dan nama dari token, bukan dari body", async () => {
    token.set(jwt("b"), akunGoogle("baru@contoh.id"));
    const r = await kirim({ email: "baru@contoh.id", nama: "Nama Kiriman" }, `Bearer ${jwt("b")}`);
    assert.equal(r.status, 200);
    const [baris] = fake.tulisan("insert", "users")[0].rows;
    assert.deepEqual([baris.email, baris.nama], ["baru@contoh.id", "Nama Google"]);
  });
});

describe("browser mengirim token", () => {
  it("signInWithGoogleIdToken menyertakan token sesi Supabase", async () => {
    const asli = globalThis.fetch;
    let kiriman: RequestInit = {};
    globalThis.fetch = (async (_url: string, init: RequestInit) => {
      kiriman = init;
      return new Response(JSON.stringify({ success: true, redirectTo: "/dashboard/siswa", role: "student" }));
    }) as typeof fetch;
    try {
      const supabase = {
        auth: {
          signInWithIdToken: async () => ({
            data: { session: { access_token: "token-sesi", user: { email: ADMIN, user_metadata: {} } } },
            error: null,
          }),
          signOut: async () => ({ error: null }),
        },
      } as unknown as Parameters<typeof signInWithGoogleIdToken>[0]["supabase"];
      assert.equal((await signInWithGoogleIdToken({ supabase, idToken: "id" })).success, true);
      assert.equal(new Headers(kiriman.headers).get("authorization"), "Bearer token-sesi");
    } finally {
      globalThis.fetch = asli;
    }
  });

  it("halaman /auth/callback juga menyertakannya", () => {
    assert.match(readFileSync("app/auth/callback/page.tsx", "utf8"), /Authorization: `Bearer \$\{data\.session\.access_token\}`/);
  });
});
