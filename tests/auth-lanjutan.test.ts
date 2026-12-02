/**
 * Hotfix auth lanjutan — (A) tautan email/undangan tidak pernah dari header
 * klien & forgot-password tidak membocorkan keberadaan email; (B) undangan
 * Admin terikat email, sekali pakai, token disimpan sebagai hash.
 * Supabase & Resend TIRUAN; tidak ada jaringan.
 */
import "./helpers/envSupabaseUji";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, it } from "node:test";
import { NextRequest } from "next/server";
import { buatFakeSupabase, type Db } from "./_fakeSupabase";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { basisUrlTautan } from "@/lib/shared/basisUrlTautan";

const KANONIK = "https://dimentoring.id";
const TERDAFTAR = "siswa@contoh.id";
const DIUNDANG = "calon.admin@contoh.id";
const HEADER_PALSU = {
  host: "jahat.example",
  "x-forwarded-host": "jahat.example",
  "x-forwarded-proto": "http",
  origin: "http://jahat.example",
  forwarded: "host=jahat.example",
};
const ENV_DIUBAH = ["VERCEL_ENV", "VERCEL_URL", "APP_BASE_URL", "RESEND_API_KEY"] as const;

let lupa: typeof import("@/app/api/auth/forgot-password/route").POST;
let buat: typeof import("@/app/api/admin/buat-undangan/route").POST;
let daftar: typeof import("@/app/api/auth/daftar-admin/route").POST;
let validasi: typeof import("@/lib/admin/adminInvitations").validateAdminInvitationToken;
let db: Db;
let fake: ReturnType<typeof buatFakeSupabase>;
let surel: { to: string[]; html: string; text: string }[];
let resendGagal: boolean;

const fetchAsli = globalThis.fetch;
const envAsli = Object.fromEntries(ENV_DIUBAH.map((k) => [k, process.env[k]]));

before(async () => {
  const { supabaseServer } = await import("@/lib/supabase/server");
  Object.assign(supabaseServer as unknown as Record<string, unknown>, {
    from: (t: string) => fake.from(t),
    rpc: (n: string, a: Record<string, unknown>) => fake.rpc(n, a),
  });
  ({ POST: lupa } = await import("@/app/api/auth/forgot-password/route"));
  // Pencarian akun, token, dan email berjalan SETELAH respons (setelahRespons); tunggu dulu sebelum memeriksa surel.
  const lupaAsli = lupa;
  const { tungguKerjaLatar } = await import("@/lib/shared/setelahRespons");
  lupa = async (r) => {
    const res = await lupaAsli(r);
    await tungguKerjaLatar();
    return res;
  };
  ({ POST: buat } = await import("@/app/api/admin/buat-undangan/route"));
  ({ POST: daftar } = await import("@/app/api/auth/daftar-admin/route"));
  ({ validateAdminInvitationToken: validasi } = await import("@/lib/admin/adminInvitations"));
  globalThis.fetch = (async (_url: unknown, init: RequestInit) => {
    if (resendGagal) return new Response(JSON.stringify({ name: "application_error", message: "putus" }), { status: 500 });
    surel.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ id: "email-uji" }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
});

after(() => {
  globalThis.fetch = fetchAsli;
  for (const k of ENV_DIUBAH) {
    if (envAsli[k] === undefined) delete process.env[k];
    else process.env[k] = envAsli[k];
  }
});

beforeEach(() => {
  for (const k of ENV_DIUBAH) delete process.env[k];
  process.env.VERCEL_ENV = "production";
  process.env.RESEND_API_KEY = "re_uji";
  db = {
    // Sesi yang akunnya tidak ada ditolak (bacaSesi), jadi pemegang sesi uji harus punya baris.
    users: [{ id: "u-siswa", nama: "Siswa", email: TERDAFTAR }, { id: "u-admin" }, { id: "u" }],
    user_roles: [],
    password_reset_tokens: [],
    admin_invitations: [],
  };
  fake = buatFakeSupabase(db);
  // Batas laju forgot-password diuji di sesi-dan-reset.test.ts; di sini selalu lolos.
  fake.rpcHandlers.latihan_batas_laju = () => ({ data: true, error: null });
  surel = [];
  resendGagal = false;
});

function permintaan(path: string, isi: unknown, headers: Record<string, string> = {}, asal = "http://jahat.example") {
  return new NextRequest(`${asal}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(isi),
  });
}

const balasan = async (res: Response) => ({ status: res.status, body: await res.json() });

describe("A: basis URL tautan hanya dari konfigurasi server", () => {
  it("Production wajib domain kanonik; VERCEL_URL dan APP_BASE_URL di luar daftar diabaikan", () => {
    for (const APP_BASE_URL of [undefined, "", "https://jahat.example", "http://dimentoring.id", "http://localhost:3000", "bukan url"]) {
      assert.equal(basisUrlTautan({ VERCEL_ENV: "production", VERCEL_URL: "proyek-abc.vercel.app", APP_BASE_URL }), KANONIK);
    }
    assert.equal(basisUrlTautan({ VERCEL_ENV: "production", APP_BASE_URL: "https://www.dimentoring.id/x" }), "https://www.dimentoring.id");
  });

  it("Preview memakai host deployment dari platform", () => {
    const env = { VERCEL_ENV: "preview", VERCEL_URL: "proyek-abc-tim.vercel.app" };
    assert.equal(basisUrlTautan(env), "https://proyek-abc-tim.vercel.app");
    assert.equal(basisUrlTautan({ ...env, APP_BASE_URL: KANONIK }), "https://proyek-abc-tim.vercel.app");
    for (const VERCEL_URL of [undefined, "", "jahat.example", "x.vercel.app/jahat", "x.vercel.app@jahat.example"]) {
      assert.equal(basisUrlTautan({ VERCEL_ENV: "preview", VERCEL_URL }), KANONIK);
    }
  });

  it("lokal: localhost dari konfigurasi; build produksi di luar Vercel tetap kanonik", () => {
    assert.equal(basisUrlTautan({ NODE_ENV: "development" }), "http://localhost:3000");
    assert.equal(basisUrlTautan({ NODE_ENV: "development", PORT: "3005" }), "http://localhost:3005");
    assert.equal(basisUrlTautan({ NODE_ENV: "development", APP_BASE_URL: "http://127.0.0.1:3001" }), "http://127.0.0.1:3001");
    assert.equal(basisUrlTautan({ NODE_ENV: "production", VERCEL_URL: "x.vercel.app" }), KANONIK);
    assert.equal(basisUrlTautan({ NODE_ENV: "development", APP_BASE_URL: "https://jahat.example" }), "http://localhost:3000");
  });
});

describe("A: forgot-password", () => {
  const tautan = () => /https?:\/\/[^\s"<>]*reset-password\?token=[0-9a-f]+/.exec(surel[0].text)?.[0] ?? "";

  it("Host/X-Forwarded-Host palsu tetap menghasilkan tautan domain kanonik", async () => {
    const r = await lupa(permintaan("/api/auth/forgot-password", { email: TERDAFTAR }, HEADER_PALSU));
    assert.equal(r.status, 200);
    assert.equal(surel.length, 1);
    assert.ok(tautan().startsWith(`${KANONIK}/reset-password?token=`), tautan());
    assert.doesNotMatch(surel[0].html + surel[0].text, /jahat\.example/);
  });

  it("Preview: tautan memakai host deployment, bukan header", async () => {
    process.env.VERCEL_ENV = "preview";
    process.env.VERCEL_URL = "proyek-abc.vercel.app";
    await lupa(permintaan("/api/auth/forgot-password", { email: TERDAFTAR }, HEADER_PALSU));
    assert.ok(tautan().startsWith("https://proyek-abc.vercel.app/reset-password?token="), tautan());
  });

  it("respons sama untuk email terdaftar, tidak terdaftar, dan saat pengiriman/penyimpanan gagal", async () => {
    const kirim = async (email: string) => balasan(await lupa(permintaan("/api/auth/forgot-password", { email })));
    const asing = await kirim("tidak.ada@contoh.id");
    assert.equal(asing.status, 200);
    assert.deepEqual(await kirim(TERDAFTAR), asing);
    resendGagal = true;
    assert.deepEqual(await kirim(TERDAFTAR), asing);
    resendGagal = false;
    fake.gagal.add("password_reset_tokens:insert");
    assert.deepEqual(await kirim(TERDAFTAR), asing);
  });

  it("layanan email belum dikonfigurasi: galat yang sama untuk keduanya, tanpa menulis apa pun", async () => {
    delete process.env.RESEND_API_KEY;
    const a = await balasan(await lupa(permintaan("/api/auth/forgot-password", { email: TERDAFTAR })));
    const b = await balasan(await lupa(permintaan("/api/auth/forgot-password", { email: "tidak.ada@contoh.id" })));
    assert.equal(a.status, 502);
    assert.deepEqual(a, b);
    assert.deepEqual(fake.log, []);
  });
});

describe("A: tautan lain tidak dari header", () => {
  it("halaman referral & honor memakai basis URL server", () => {
    for (const f of ["app/(protected)/(siswa)/referral/page.tsx", "app/(protected)/(mentor)/honor/page.tsx"]) {
      const isi = readFileSync(f, "utf8");
      assert.match(isi, /basisUrlTautan\(\)/, f);
      assert.doesNotMatch(isi, /headers\(\)|get\("host"\)/, f);
    }
  });
});

const sesiAdmin = () => ({ cookie: `${SESSION_COOKIE_NAME}=${createSessionToken({ userId: "u-admin", role: "admin" })}` });
const buatUndangan = async (isi: unknown, headers: Record<string, string> = sesiAdmin()) =>
  balasan(await buat(permintaan("/api/admin/buat-undangan", isi, { ...HEADER_PALSU, ...headers })));

const hash = (t: string) => createHash("sha256").update(t).digest("hex");
function undangan(lain: Record<string, unknown> = {}) {
  db.admin_invitations.push({
    id: "und-1",
    invited_by_id: "u-admin",
    email_target: DIUNDANG,
    token_hash: hash("rahasia"),
    expired_at: new Date(Date.now() + 3_600_000).toISOString(),
    used_at: null,
    used_by_id: null,
    ...lain,
  });
  return db.admin_invitations.at(-1)!;
}
const isian = (lain: Record<string, unknown> = {}) => ({
  token: "rahasia",
  namaLengkap: "Admin Baru",
  email: DIUNDANG,
  whatsapp: "081234567890",
  password: "sandi-panjang-1",
  ...lain,
});
const daftarkan = async (isi: unknown) => balasan(await daftar(permintaan("/api/auth/daftar-admin", isi)));
const akunBaru = () => fake.tulisan("insert", "users").length;

describe("B: membuat undangan", () => {
  it("menyimpan email target ternormalisasi dan hash token; token asli hanya di respons; tautan kanonik", async () => {
    const r = await buatUndangan({ label: "x", email: "  Calon.Admin@Contoh.id " });
    assert.equal(r.status, 201);
    const token = new URL(r.body.link).searchParams.get("token")!;
    assert.ok(r.body.link.startsWith(`${KANONIK}/daftar-admin?token=`), r.body.link);
    const [baris] = fake.tulisan("insert", "admin_invitations")[0].rows;
    assert.equal(baris.email_target, DIUNDANG);
    assert.equal(baris.token_hash, hash(token));
    assert.equal(baris.token, undefined);
    assert.ok(!JSON.stringify(baris).includes(token));
  });

  it("tanpa email target ditolak", async () => {
    for (const email of [undefined, "", "bukan-email", 5]) {
      assert.equal((await buatUndangan({ email })).status, 400);
    }
    assert.deepEqual(fake.log, []);
  });

  it("selain Admin ditolak", async () => {
    assert.equal((await buatUndangan({ email: DIUNDANG }, {})).status, 401);
    for (const role of ["student", "mentor"] as const) {
      const cookie = `${SESSION_COOKIE_NAME}=${createSessionToken({ userId: "u", role })}`;
      assert.equal((await buatUndangan({ email: DIUNDANG }, { cookie })).status, 403);
    }
    assert.deepEqual(fake.log, []);
  });

  it("kolom belum ada (database menolak): gagal tanpa tautan", async () => {
    fake.gagal.add("admin_invitations");
    const r = await buatUndangan({ email: DIUNDANG });
    assert.equal(r.status, 500);
    assert.equal(r.body.link, undefined);
  });
});

describe("B: memakai undangan", () => {
  const ditolak = async (isi: unknown) => {
    const r = await daftarkan(isi);
    assert.equal(r.status, 410);
    assert.equal(akunBaru(), 0);
    assert.ok(!JSON.stringify(r.body).includes(DIUNDANG), "email undangan tidak bocor");
    return r;
  };

  it("email berbeda ditolak dengan pesan umum, undangan tetap bisa dipakai", async () => {
    const u = undangan();
    const beda = await ditolak(isian({ email: "orang.lain@contoh.id" }));
    assert.equal(u.used_at, null);
    assert.deepEqual(await ditolak(isian({ token: "salah" })), beda);
    assert.equal((await daftarkan(isian())).status, 201);
  });

  it("email sama (beda huruf besar & spasi) diterima: akun admin aktif, undangan tertandai", async () => {
    const u = undangan();
    assert.equal((await daftarkan(isian({ email: " CALON.Admin@Contoh.ID " }))).status, 201);
    const [peran] = fake.tulisan("insert", "user_roles")[0].rows;
    assert.deepEqual([peran.role_type, peran.status, peran.direview_oleh_id], ["admin", "active", "u-admin"]);
    assert.ok(u.used_at);
    assert.ok("used_by_id" in u);
  });

  it("sekali pakai", async () => {
    undangan();
    assert.equal((await daftarkan(isian())).status, 201);
    const r = await daftarkan(isian({ whatsapp: "081299999999" }));
    assert.equal(r.status, 410);
    assert.equal(akunBaru(), 1);
  });

  it("dua permintaan bersamaan: tepat satu yang berhasil", async () => {
    undangan();
    const hasil = await Promise.all([daftarkan(isian()), daftarkan(isian({ whatsapp: "081299999999" }))]);
    assert.deepEqual(hasil.map((r) => r.status).sort(), [201, 410]);
    assert.equal(akunBaru(), 1);
  });

  it("kedaluwarsa, sudah dipakai, tanpa email target, dan token lama tanpa hash ditolak", async () => {
    for (const lain of [
      { expired_at: new Date(Date.now() - 1000).toISOString() },
      { used_at: new Date().toISOString() },
      { email_target: null },
      { token_hash: null, token: "rahasia" },
    ]) {
      db.admin_invitations.length = 0;
      undangan(lain);
      await ditolak(isian());
      assert.equal(await validasi("rahasia"), null);
    }
  });

  it("kedaluwarsa di antara pemeriksaan awal dan klaim tetap ditolak (klaim bersyarat)", () => {
    const isi = readFileSync("lib/admin/adminInvitations.ts", "utf8");
    for (const syarat of [/\.eq\("token_hash"/, /\.eq\("email_target"/, /\.is\("used_at", null\)/, /\.gt\("expired_at"/]) {
      assert.match(isi.slice(isi.indexOf("function klaimUndanganAdmin")), syarat);
    }
  });

  it("gagal membuat akun: klaim dilepas sehingga bisa dicoba lagi", async () => {
    const u = undangan();
    fake.gagal.add("user_roles:insert");
    assert.equal((await daftarkan(isian())).status, 500);
    assert.equal(u.used_at, null);
    assert.equal(db.users.length, 3); // 3 akun awal (siswa, admin, "u"); tidak ada akun baru
    fake.gagal.clear();
    assert.equal((await daftarkan(isian())).status, 201);
  });

  it("isian tidak valid tidak menghabiskan undangan", async () => {
    const u = undangan();
    assert.equal((await daftarkan(isian({ password: "pendek" }))).status, 400);
    assert.equal(u.used_at, null);
  });

  it("kolom belum ada (database menolak): tidak lolos", async () => {
    undangan();
    for (const kunci of ["admin_invitations", "admin_invitations:update"]) {
      fake.gagal.clear();
      fake.gagal.add(kunci);
      assert.notEqual((await daftarkan(isian())).status, 201);
      assert.equal(akunBaru(), 0);
    }
  });

  it("form Admin meminta email target dan memberi tahu tautan hanya tampil sekali", () => {
    const isi = readFileSync("components/admin/UndangAdminClient.tsx", "utf8");
    assert.match(isi, /email: emailTarget/);
    assert.match(isi, /inputMode="email"/);
    assert.match(isi, /hanya ditampilkan sekali/);
  });
});
