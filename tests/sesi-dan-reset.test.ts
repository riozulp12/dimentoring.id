/**
 * Hotfix sesi + reset password — (A) token sesi berkedaluwarsa; (B) sesi lama
 * batal setelah password berubah; (C) token reset disimpan sebagai hash dan
 * sekali pakai; (D) tautan dari konfigurasi server & batas laju forgot-password.
 * Supabase & Resend TIRUAN; tidak ada jaringan.
 */
import "./helpers/envSupabaseUji";
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { after, afterEach, before, beforeEach, describe, it, mock } from "node:test";
import { NextRequest, type NextResponse } from "next/server";
import { buatFakeSupabase, type Db, type Row } from "./_fakeSupabase";
import { tungguKerjaLatar } from "@/lib/shared/setelahRespons";
import { createSessionToken, SESSION_COOKIE_NAME, SESSION_MAX_AGE_SECONDS, verifySessionToken } from "@/lib/auth/session";
import { hashPassword, verifyPassword } from "@/lib/auth/password";

const KANONIK = "https://dimentoring.id";
const SANDI = "sandi-lama-123";
const BARU = "sandi-baru-456";
const SISWA = "siswa@contoh.id";
const UMUR_MS = SESSION_MAX_AGE_SECONDS * 1000;
const ENV_DIUBAH = ["VERCEL_ENV", "VERCEL_URL", "APP_BASE_URL", "RESEND_API_KEY", "VERIFIKASI_EMAIL_AKTIF"] as const;

type Metode = (r: NextRequest) => Promise<Response>;
let sesiLib: typeof import("@/lib/auth/sesiAktif");
let rute: Record<"lupa" | "reset" | "ganti" | "google" | "buat" | "login" | "register" | "kirimUlang" | "belumLengkap" | "bayar" | "profil" | "unduh", Metode>;
let db: Db;
let fake: ReturnType<typeof buatFakeSupabase>;
let laju: Map<string, number>;
let surat: { to: string[]; text: string }[];
let sandiHash: string;
let nomor = 0;

const fetchAsli = globalThis.fetch;
const envAsli = Object.fromEntries(ENV_DIUBAH.map((k) => [k, process.env[k]]));

before(async () => {
  const { supabaseServer } = await import("@/lib/supabase/server");
  Object.defineProperty(supabaseServer, "auth", {
    configurable: true,
    value: {
      getUser: async (t: string) => {
        const email = Buffer.from(t.split(".")[2], "base64url").toString();
        return {
          data: {
            user: {
              email,
              email_confirmed_at: "2026-12-01T00:00:00Z",
              identities: [{ provider: "google", identity_data: { email, email_verified: true } }],
            },
          },
          error: null,
        };
      },
    },
  });
  Object.assign(supabaseServer as unknown as Record<string, unknown>, {
    from: (t: string) => {
      const q = fake.from(t);
      const asli = q.insert.bind(q);
      q.insert = (v: Row | Row[]) => asli(t === "users" ? { id: `u-baru-${++nomor}`, ...(v as Row) } : v);
      return q;
    },
    rpc: (n: string, a: Record<string, unknown>) => fake.rpc(n, a),
  });
  sesiLib = await import("@/lib/auth/sesiAktif");
  rute = {
    lupa: (await import("@/app/api/auth/forgot-password/route")).POST,
    reset: (await import("@/app/api/auth/reset-password/route")).POST,
    ganti: (await import("@/app/api/pengaturan/ganti-password/route")).PATCH,
    google: (await import("@/app/api/auth/google-callback/route")).POST,
    buat: (await import("@/app/api/pengaturan/buat-password/route")).POST,
    login: (await import("@/app/api/auth/login/route")).POST,
    register: (await import("@/app/api/auth/register/route")).POST,
    kirimUlang: (await import("@/app/api/auth/verifikasi/kirim-ulang/route")).POST,
    belumLengkap: (await import("@/app/api/admin/pendaftaran-belum-lengkap/route")).GET,
    bayar: (await import("@/app/api/payment/create/route")).POST,
    profil: (await import("@/app/api/profil/update/route")).PATCH,
    unduh: (await import("@/app/api/pengaturan/unduh-data/route")).GET,
  };
  sandiHash = await hashPassword(SANDI);
  globalThis.fetch = (async (_url: unknown, init: RequestInit) => {
    surat.push(JSON.parse(String(init.body)));
    return Response.json({ id: "email-uji" });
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
    users: [{ id: "u-siswa", nama: "Siswa", email: SISWA, password_hash: sandiHash, profiling_selesai: true, status_verifikasi_akun: "verified" }],
    user_roles: [{ user_id: "u-siswa", role_type: "student", status: "active" }],
    password_reset_tokens: [],
    verification_tokens: [],
    gamifikasi_profiles: [],
    referrals: [],
  };
  fake = buatFakeSupabase(db);
  laju = new Map();
  fake.rpcHandlers.latihan_batas_laju = (a) => {
    const n = (laju.get(a.p_kunci as string) ?? 0) + 1;
    laju.set(a.p_kunci as string, n);
    return { data: n <= (a.p_batas as number), error: null };
  };
  surat = [];
  sesiLib.lupakanSesi();
});

afterEach(() => mock.timers.reset());

// ---- Pembantu -----------------------------------------------------------------

const user = () => db.users[0];
const sesiSiswa = () => createSessionToken({ userId: "u-siswa", role: "student" });
const sha = (t: string) => createHash("sha256").update(t).digest("hex");
const sebentar = () => new Promise((r) => setTimeout(r, 5));

async function panggil(
  nama: keyof typeof rute,
  isi: unknown,
  opsi: { token?: string; kepala?: Record<string, string>; tanpaTunggu?: boolean } = {},
) {
  const headers = new Headers({
    "content-type": "application/json",
    origin: "https://jahat.example",
    host: "jahat.example",
    "x-forwarded-host": "jahat.example",
    "sec-fetch-site": "same-origin",
    "x-forwarded-for": "10.0.0.1",
    ...opsi.kepala,
  });
  if (opsi.token) headers.set("cookie", `${SESSION_COOKIE_NAME}=${opsi.token}`);
  const metode = nama === "unduh" || nama === "belumLengkap" ? "GET" : "POST";
  const res = await rute[nama](
    new NextRequest("https://jahat.example/api/uji", {
      method: metode,
      headers,
      ...(metode === "GET" ? {} : { body: JSON.stringify(isi) }),
    }),
  );
  const diterima = res.clone();
  if (!opsi.tanpaTunggu) await tungguKerjaLatar(); // pekerjaan setelah respons (forgot-password)
  return {
    status: res.status,
    kepala: Object.fromEntries(diterima.headers.entries()),
    body: (await res.json()) as Record<string, unknown>,
    kukiSesi: (res as NextResponse).cookies?.get(SESSION_COOKIE_NAME)?.value,
  };
}

const lupa = (email = SISWA, ip = "10.0.0.1") => panggil("lupa", { email }, { kepala: { "x-forwarded-for": ip } });
const tokenDariSurat = () => /reset-password\?token=([0-9a-f]+)/.exec(surat.at(-1)!.text)![1];
const reset = (token: string, password = BARU) => panggil("reset", { token, password });
const ganti = (token: string) =>
  panggil("ganti", { passwordSaatIni: SANDI, passwordBaru: BARU, konfirmasiPasswordBaru: BARU }, { token });

// ---- A ------------------------------------------------------------------------

describe("A: masa berlaku sesi", () => {
  it("masa berlaku tidak lebih dari 30 hari", () => {
    assert.ok(SESSION_MAX_AGE_SECONDS <= 30 * 24 * 3600);
  });

  it("token valid diterima dan memuat iat serta exp", () => {
    const sebelum = Date.now();
    const sesi = verifySessionToken(sesiSiswa())!;
    assert.equal(sesi.userId, "u-siswa");
    assert.equal(sesi.role, "student");
    assert.ok(sesi.iat >= sebelum && sesi.iat <= Date.now());
    assert.equal(sesi.exp - sesi.iat, UMUR_MS);
  });

  it("token kedaluwarsa ditolak", () => {
    mock.timers.enable({ apis: ["Date"], now: 1_000_000_000_000 });
    const token = sesiSiswa();
    mock.timers.setTime(1_000_000_000_000 + UMUR_MS - 1);
    assert.ok(verifySessionToken(token));
    mock.timers.setTime(1_000_000_000_000 + UMUR_MS);
    assert.equal(verifySessionToken(token), null);
  });

  it("token lama tanpa exp ditolak walau tanda tangannya sah", () => {
    const data = Buffer.from(JSON.stringify({ userId: "u-siswa", role: "admin" })).toString("base64url");
    const tanda = createHmac("sha256", process.env.SESSION_SECRET!).update(data).digest("base64url");
    assert.equal(verifySessionToken(`${data}.${tanda}`), null);
  });
});

// ---- B ------------------------------------------------------------------------

describe("B: pembatalan sesi", () => {
  it("sesi sebelum sesi_valid_sejak ditolak, sesi sesudahnya diterima", async () => {
    const lama = sesiSiswa();
    await sebentar();
    user().sesi_valid_sejak = new Date().toISOString();
    const baru = sesiSiswa();
    assert.equal(await sesiLib.bacaSesi(lama), null);
    assert.equal((await sesiLib.bacaSesi(baru))?.userId, "u-siswa");
  });

  it("kolom belum ada: tidak galat, hanya pemeriksaan exp", async () => {
    fake.kolomHilang.add("users.sesi_valid_sejak");
    assert.equal((await sesiLib.bacaSesi(sesiSiswa()))?.userId, "u-siswa");
    assert.equal(await sesiLib.bacaSesi("rusak.token"), null);
  });

  it("galat database lain tanpa cache: ditolak", async () => {
    fake.gagal.add("users:select");
    assert.equal(await sesiLib.bacaSesi(sesiSiswa()), null);
  });

  it("cache 60 detik per akun; sesudah itu dibaca ulang, dan galat memakai nilai terakhir", async () => {
    mock.timers.enable({ apis: ["Date"], now: 1_000_000_000_000 });
    const token = sesiSiswa();
    assert.ok(await sesiLib.bacaSesi(token));
    user().sesi_valid_sejak = new Date(1_000_000_000_001).toISOString();
    mock.timers.setTime(1_000_000_000_000 + 59_000);
    assert.ok(await sesiLib.bacaSesi(token), "masih dari cache");
    mock.timers.setTime(1_000_000_000_000 + 61_000);
    assert.equal(await sesiLib.bacaSesi(token), null);
    fake.gagal.add("users:select");
    mock.timers.setTime(1_000_000_000_000 + 130_000);
    assert.equal(await sesiLib.bacaSesi(token), null);
  });

  it("rute admin, pembayaran, profil, dan unduh data menolak sesi yang dibatalkan", async () => {
    db.users.push({ id: "u-admin", sesi_valid_sejak: new Date(Date.now() + 60_000).toISOString() });
    user().sesi_valid_sejak = new Date(Date.now() + 60_000).toISOString();
    const admin = createSessionToken({ userId: "u-admin", role: "admin" });
    assert.equal((await panggil("belumLengkap", null, { token: admin })).status, 401);
    assert.equal((await panggil("bayar", {}, { token: sesiSiswa() })).status, 401);
    assert.equal((await panggil("profil", {}, { token: sesiSiswa() })).status, 401);
    assert.equal((await panggil("unduh", null, { token: sesiSiswa() })).status, 401);
  });

  it("semua pembaca sesi di server lewat bacaSesi", () => {
    const pelanggar = ["app", "lib"].flatMap((akar) =>
      (readdirSync(akar, { recursive: true }) as string[])
        .map((f) => `${akar}/${f.replaceAll("\\", "/")}`)
        .filter((f) => /\.tsx?$/.test(f) && f !== "lib/auth/session.ts" && f !== "lib/auth/sesiAktif.ts")
        .filter((f) => readFileSync(f, "utf8").includes("verifySessionToken")),
    );
    assert.deepEqual(pelanggar, []);
    assert.ok(!readFileSync("proxy.ts", "utf8").includes("sesiAktif"), "proxy tidak menambah kueri");
  });

  it("ganti password: sesi lain batal, pemakai sekarang mendapat sesi baru yang sah", async () => {
    const lain = sesiSiswa();
    const ini = sesiSiswa();
    await sebentar();
    assert.ok(await sesiLib.bacaSesi(lain));
    const res = await ganti(ini);
    assert.equal(res.status, 200);
    assert.ok(user().sesi_valid_sejak);
    assert.equal(await sesiLib.bacaSesi(lain), null);
    assert.equal(await sesiLib.bacaSesi(ini), null);
    assert.equal((await sesiLib.bacaSesi(res.kukiSesi))?.role, "student");
  });

  it("ganti password tetap berhasil bila kolom belum ada", async () => {
    fake.kolomHilang.add("users.sesi_valid_sejak");
    assert.equal((await ganti(sesiSiswa())).status, 200);
    assert.ok(await verifyPassword(BARU, user().password_hash as string));
  });

  it("masuk Google yang membuang password akun belum terverifikasi juga membatalkan sesi pendaftar", async () => {
    process.env.VERIFIKASI_EMAIL_AKTIF = "true";
    user().status_verifikasi_akun = "unverified";
    db.verification_tokens = [{ user_id: "u-siswa", channel: "email", token: "daftar:x", used_at: null }];
    const pendaftar = sesiSiswa();
    await sebentar();
    const bagian = (teks: string) => Buffer.from(teks).toString("base64url");
    const bearer = `Bearer a.${bagian('{"amr":[{"method":"oauth"}]}')}.${bagian(SISWA)}`;
    const res = await panggil("google", { email: SISWA }, { kepala: { authorization: bearer } });
    assert.equal(res.status, 200);
    assert.equal(user().password_hash, null);
    assert.equal(await sesiLib.bacaSesi(pendaftar), null);
    assert.ok(await sesiLib.bacaSesi(res.kukiSesi));
  });
});

// ---- C ------------------------------------------------------------------------

describe("C: token reset password", () => {
  it("disimpan sebagai hash; token asli hanya ada di tautan email", async () => {
    await lupa();
    const token = tokenDariSurat();
    assert.equal(db.password_reset_tokens[0].token_hash, sha(token));
    assert.ok(!JSON.stringify(db.password_reset_tokens).includes(token));
  });

  it("dua permintaan bersamaan: hanya satu berhasil", async () => {
    await lupa();
    const token = tokenDariSurat();
    const hasil = await Promise.all([reset(token), reset(token, "sandi-lain-789")]);
    assert.deepEqual(hasil.map((h) => h.status).sort(), [200, 400]);
    assert.equal(fake.tulisan("update", "users").length, 1);
  });

  it("token dipakai dua kali ditolak", async () => {
    await lupa();
    const token = tokenDariSurat();
    assert.equal((await reset(token)).status, 200);
    assert.equal((await reset(token)).status, 400);
  });

  it("permintaan reset baru mematikan token lama", async () => {
    await lupa();
    const lama = tokenDariSurat();
    await lupa();
    const baru = tokenDariSurat();
    assert.equal((await reset(lama)).status, 400);
    assert.equal((await reset(baru)).status, 200);
  });

  it("token kedaluwarsa ditolak", async () => {
    await lupa();
    db.password_reset_tokens[0].expired_at = new Date(Date.now() - 1000).toISOString();
    assert.equal((await reset(tokenDariSurat())).status, 400);
    assert.ok(await verifyPassword(SANDI, user().password_hash as string));
  });

  it("reset berhasil membatalkan sesi lama; sesi baru sah", async () => {
    const lama = sesiSiswa();
    assert.ok(await sesiLib.bacaSesi(lama));
    await sebentar();
    await lupa();
    assert.equal((await reset(tokenDariSurat())).status, 200);
    assert.equal(await sesiLib.bacaSesi(lama), null);
    assert.ok(await sesiLib.bacaSesi(sesiSiswa()));
  });

  it("reset tetap berhasil bila kolom sesi_valid_sejak belum ada", async () => {
    fake.kolomHilang.add("users.sesi_valid_sejak");
    await lupa();
    assert.equal((await reset(tokenDariSurat())).status, 200);
    assert.ok(await verifyPassword(BARU, user().password_hash as string));
  });

  it("kolom token_hash belum ada: ditolak, bukan lolos", async () => {
    db.password_reset_tokens = [{ id: "t", user_id: "u-siswa", token: "abc", expired_at: new Date(Date.now() + 60_000).toISOString(), used_at: null }];
    fake.kolomHilang.add("password_reset_tokens.token_hash");
    assert.notEqual((await reset("abc")).status, 200);
    assert.equal((await lupa()).status, 200);
    assert.equal(surat.length, 0);
  });
});

// ---- D ------------------------------------------------------------------------

describe("D: tautan & batas laju", () => {
  it("tautan verifikasi (daftar & kirim ulang) mengabaikan host permintaan", async () => {
    process.env.VERIFIKASI_EMAIL_AKTIF = "true";
    const daftar = await panggil("register", { namaLengkap: "Baru", email: "baru@contoh.id", password: SANDI });
    assert.equal(daftar.status, 201);
    laju.clear();
    const ulang = await panggil("kirimUlang", { email: "baru@contoh.id" }, { kepala: { origin: "https://jahat.example", host: "jahat.example" } });
    assert.equal(ulang.status, 200);
    assert.equal(surat.length, 2);
    for (const s of surat) {
      assert.ok(s.text.includes(`${KANONIK}/verifikasi?`), s.text);
      assert.ok(!s.text.includes("jahat.example"));
    }
  });

  it("per email: 3 per jam; sesudahnya 429 yang sama, tanpa email dan tanpa token baru", async () => {
    await lupa(SISWA, "10.1.0.1");
    await lupa(SISWA, "10.1.0.2");
    await lupa(SISWA, "10.1.0.3");
    const catat = mock.method(console, "warn", () => {});
    const tahan = await lupa(SISWA, "10.1.0.4");
    assert.equal(tahan.status, 429);
    assert.equal(tahan.body.error, "Terlalu banyak permintaan. Coba lagi dalam satu jam.");
    assert.equal(surat.length, 3);
    assert.equal(db.password_reset_tokens.length, 3);
    assert.equal(catat.mock.callCount(), 1);
    assert.ok(!String(catat.mock.calls[0].arguments.join(" ")).includes(SISWA));
    catat.mock.restore();
    assert.ok([...laju.keys()].every((k) => !k.includes(SISWA) && !k.includes("10.1.0")));
  });

  it("per IP: 20 per jam; sesudahnya 429, IP lain tidak terpengaruh", async () => {
    const catat = mock.method(console, "warn", () => {});
    for (let i = 0; i < 20; i++) assert.equal((await lupa(`orang${i}@contoh.id`)).status, 200);
    const tahan = await lupa(SISWA);
    assert.equal(tahan.status, 429);
    assert.equal(surat.length, 0);
    assert.equal((await lupa(SISWA, "10.9.9.9")).status, 200);
    assert.equal(surat.length, 1);
    catat.mock.restore();
  });

  it("pencatat batas laju galat: balasan galat yang sama untuk email apa pun", async () => {
    fake.rpcHandlers.latihan_batas_laju = () => ({ data: null, error: { message: "putus" } });
    const a = await lupa(SISWA);
    const b = await lupa("tidak-ada@contoh.id");
    assert.equal(a.status, 500);
    assert.deepEqual([a.status, a.body], [b.status, b.body]);
    assert.equal(surat.length, 0);
  });
});

// ---- E ------------------------------------------------------------------------

describe("E: ganti password di Pengaturan", () => {
  const kirimGanti = (isi: { lama?: string; baru?: string; konfirmasi?: string }, token = sesiSiswa(), kepala?: Record<string, string>) =>
    panggil(
      "ganti",
      { passwordSaatIni: isi.lama ?? SANDI, passwordBaru: isi.baru ?? BARU, konfirmasiPasswordBaru: isi.konfirmasi ?? isi.baru ?? BARU },
      { token, kepala },
    );

  it("password lama salah ditolak tanpa mengubah apa pun; yang benar diterima", async () => {
    const salah = await kirimGanti({ lama: "bukan-sandinya" });
    assert.equal(salah.status, 401);
    assert.equal(user().password_hash, sandiHash);
    assert.equal(user().sesi_valid_sejak, undefined);
    assert.equal(surat.length, 0);
    const benar = await kirimGanti({});
    assert.equal(benar.status, 200);
    assert.ok(await verifyPassword(BARU, user().password_hash as string));
  });

  it("password baru lemah, tidak cocok, atau sama dengan yang lama ditolak", async () => {
    assert.equal((await kirimGanti({ baru: "pendek" })).status, 400);
    assert.equal((await kirimGanti({ konfirmasi: "beda-sandi-789" })).status, 400);
    const sama = await kirimGanti({ baru: SANDI });
    assert.equal(sama.status, 400);
    assert.equal(user().password_hash, sandiHash);
    assert.equal(surat.length, 0);
  });

  it("sesi lama ditolak sesudah berhasil; sesi baru perangkat ini sah", async () => {
    const lama = sesiSiswa();
    const ini = sesiSiswa();
    await sebentar();
    const res = await kirimGanti({}, ini);
    assert.equal(res.status, 200);
    assert.equal(await sesiLib.bacaSesi(lama), null);
    assert.equal(await sesiLib.bacaSesi(ini), null);
    assert.ok(await sesiLib.bacaSesi(res.kukiSesi));
  });

  it("batas laju per akun: percobaan ke-6 dalam sejam ditahan, walau passwordnya benar", async () => {
    const catat = mock.method(console, "warn", () => {});
    for (let i = 0; i < 5; i++) assert.equal((await kirimGanti({ lama: "salah-terus" })).status, 401);
    const tahan = await kirimGanti({});
    assert.equal(tahan.status, 429);
    assert.equal(user().password_hash, sandiHash);
    assert.equal(catat.mock.callCount(), 1);
    catat.mock.restore();
    assert.ok([...laju.keys()].every((k) => !k.includes("10.0.0.1")));
  });

  it("batas laju per IP: akun berbeda dari IP yang sama tetap dibatasi", async () => {
    const catat = mock.method(console, "warn", () => {});
    const errorAsli = mock.method(console, "error", () => {});
    db.users.push(...[0, 1, 2, 3, 4, 9].map((i) => ({ id: `u-lain-${i}`, nama: "Lain", email: `lain${i}@contoh.id`, password_hash: sandiHash })));
    for (let i = 0; i < 5; i++) await kirimGanti({}, createSessionToken({ userId: `u-lain-${i}`, role: "student" }));
    const tahan = await kirimGanti({}, createSessionToken({ userId: "u-lain-9", role: "student" }));
    assert.equal(tahan.status, 429);
    const ipLain = await kirimGanti({}, sesiSiswa(), { "x-forwarded-for": "10.7.7.7" });
    assert.equal(ipLain.status, 200);
    catat.mock.restore();
    errorAsli.mock.restore();
  });

  it("pencatat batas laju galat: ditolak, bukan diloloskan", async () => {
    fake.rpcHandlers.latihan_batas_laju = () => ({ data: null, error: { message: "putus" } });
    const catat = mock.method(console, "error", () => {});
    assert.equal((await kirimGanti({})).status, 500);
    catat.mock.restore();
    assert.equal(user().password_hash, sandiHash);
  });

  it("email pemberitahuan dikirim ke pemilik akun, tanpa tautan sensitif", async () => {
    assert.equal((await kirimGanti({})).status, 200);
    assert.equal(surat.length, 1);
    const email = surat[0] as unknown as { to: string[]; subject: string; text: string; html: string };
    assert.deepEqual(email.to, [SISWA]);
    assert.equal(email.subject, "Passwordmu baru saja diganti");
    assert.ok(email.text.includes("https://wa.me/6282225982026"));
    for (const isi of [email.text, email.html]) {
      assert.ok(!isi.includes("token") && !isi.includes("reset-password") && !isi.includes(BARU) && !isi.includes(SANDI));
    }
  });

  it("kegagalan kirim email tidak menggagalkan penggantian", async () => {
    const fetchSebelumnya = globalThis.fetch;
    const catat = mock.method(console, "error", () => {});
    globalThis.fetch = (async () => {
      throw new Error("jaringan putus");
    }) as typeof fetch;
    try {
      const res = await kirimGanti({});
      assert.equal(res.status, 200);
      assert.ok(await verifyPassword(BARU, user().password_hash as string));
      assert.ok(await sesiLib.bacaSesi(res.kukiSesi));
      assert.ok(catat.mock.callCount() >= 1);
    } finally {
      globalThis.fetch = fetchSebelumnya;
      catat.mock.restore();
    }
  });

  it("akun tanpa password (Google): alur tidak berubah, ditolak dengan pesan jelas", async () => {
    user().password_hash = null;
    const res = await kirimGanti({});
    assert.equal(res.status, 400);
    assert.equal(user().password_hash, null);
    assert.equal(surat.length, 0);
  });
});

// ---- F ------------------------------------------------------------------------

function render(modul: string, props: unknown): string {
  const kode = `
    const React = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const mod = await import(${JSON.stringify(modul)});
    process.stdout.write(renderToStaticMarkup(React.createElement(typeof mod.default === "function" ? mod.default : mod.default.default, JSON.parse(process.argv[1]))));
  `;
  const e: NodeJS.ProcessEnv = { ...process.env, NODE_OPTIONS: "" };
  return execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", kode, JSON.stringify(props)], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: e,
  }).replace(/<!-- -->/g, "");
}

const propsPengaturan = (punyaPassword: boolean) => ({
  role: "student",
  notifEmail: true,
  notifWa: false,
  optOutLeaderboard: false,
  consentLeaderboardLokasi: false,
  permintaanHapusAkun: false,
  tanggalPermintaanHapus: null,
  punyaPassword,
});

describe("F: buat password untuk akun Google", () => {
  const akunGoogle = () => {
    user().password_hash = null;
  };
  const minta = (token = sesiSiswa(), isi: unknown = {}, kepala?: Record<string, string>) =>
    panggil("buat", isi, { token, kepala });

  it("kartu tampil untuk akun tanpa password; akun ber-password tetap melihat form lama", () => {
    const tanpa = render("@/components/pengaturan/PengaturanClient", propsPengaturan(false));
    assert.ok(tanpa.includes("Buat password"));
    assert.ok(tanpa.includes("Dengan password kamu bisa masuk lewat email, selain lewat Google."));
    assert.ok(tanpa.includes("Kirim tautan ke emailku"));
    assert.ok(!tanpa.includes("Password Saat Ini"));
    assert.ok(tanpa.includes('aria-labelledby="buat-password-judul"'));
    const punya = render("@/components/pengaturan/PengaturanClient", propsPengaturan(true));
    assert.ok(punya.includes("Password Saat Ini"));
    assert.ok(!punya.includes("Kirim tautan ke emailku"));
  });

  it("data Pengaturan hanya memberi ya/tidak, bukan hash", async () => {
    const { getPengaturanData } = await import("@/lib/pengaturan/getPengaturanData");
    assert.equal((await getPengaturanData("u-siswa"))?.punyaPassword, true);
    akunGoogle();
    const data = await getPengaturanData("u-siswa");
    assert.equal(data?.punyaPassword, false);
    user().password_hash = sandiHash;
    assert.ok(!JSON.stringify(await getPengaturanData("u-siswa")).includes(sandiHash));
  });

  it("hanya pengguna login; email dari akun, bukan dari body; tanpa membocorkan email di respons", async () => {
    akunGoogle();
    const anon = await panggil("buat", {});
    assert.equal(anon.status, 401);
    assert.equal(surat.length, 0);
    const res = await minta(sesiSiswa(), { email: "korban@contoh.id", to: "korban@contoh.id" });
    assert.equal(res.status, 200);
    assert.equal(surat.length, 1);
    assert.deepEqual((surat[0] as unknown as { to: string[] }).to, [SISWA]);
    assert.ok(!JSON.stringify(res.body).includes("@"));
    assert.equal(db.password_reset_tokens.length, 1);
  });

  it("email berisi tautan reset yang ada (basis dari konfigurasi) dengan teks 'buat password'", async () => {
    akunGoogle();
    await minta();
    const email = surat[0] as unknown as { subject: string; text: string };
    assert.equal(email.subject, "Buat password untuk akun Dimentoring-mu");
    assert.ok(email.text.includes(`${KANONIK}/reset-password?token=`));
    assert.ok(!email.text.includes("jahat.example"));
    assert.ok(db.password_reset_tokens[0].token_hash === sha(tokenDariSurat()));
  });

  it("akun yang sudah punya password dijawab 400 ramah, tanpa token dan email", async () => {
    const res = await minta();
    assert.equal(res.status, 400);
    assert.match(String(res.body.error), /sudah punya password/);
    assert.equal(surat.length, 0);
    assert.equal(db.password_reset_tokens.length, 0);
  });

  it("gagal kirim email: dijawab galat supaya pengguna tahu, tanpa menebak apa pun", async () => {
    akunGoogle();
    const fetchSebelumnya = globalThis.fetch;
    const catat = mock.method(console, "error", () => {});
    globalThis.fetch = (async () => {
      throw new Error("jaringan putus");
    }) as typeof fetch;
    try {
      assert.equal((await minta()).status, 502);
    } finally {
      globalThis.fetch = fetchSebelumnya;
      catat.mock.restore();
    }
  });

  it("batas laju: 3 per jam per akun", async () => {
    akunGoogle();
    const catat = mock.method(console, "warn", () => {});
    for (let i = 0; i < 3; i++) assert.equal((await minta()).status, 200);
    assert.equal((await minta()).status, 429);
    assert.equal(surat.length, 3);
    catat.mock.restore();
  });

  it("batas laju: 5 per jam per IP walau akunnya berbeda", async () => {
    const catat = mock.method(console, "warn", () => {});
    const galat = mock.method(console, "error", () => {});
    db.users.push(...[0, 1, 2, 3, 4, 9].map((i) => ({ id: `u-lain-${i}`, nama: "Lain", email: `lain${i}@contoh.id`, password_hash: null })));
    for (let i = 0; i < 5; i++) await minta(createSessionToken({ userId: `u-lain-${i}`, role: "student" }));
    assert.equal((await minta(createSessionToken({ userId: "u-lain-9", role: "student" }))).status, 429);
    catat.mock.restore();
    galat.mock.restore();
  });

  it("tautan dipakai: password terisi, sesi lama batal, masuk lewat email berhasil", async () => {
    akunGoogle();
    const lama = sesiSiswa();
    await sebentar();
    assert.equal((await minta(lama)).status, 200);
    assert.equal((await panggil("login", { email: SISWA, password: BARU })).status, 401);
    const hasil = await reset(tokenDariSurat());
    assert.equal(hasil.status, 200);
    assert.ok(await verifyPassword(BARU, user().password_hash as string));
    assert.equal(await sesiLib.bacaSesi(lama), null);
    const masuk = await panggil("login", { email: SISWA, password: BARU });
    assert.equal(masuk.status, 200);
    assert.ok(await sesiLib.bacaSesi(masuk.kukiSesi));
  });

  it("halaman reset: teks 'Buat password' hanya untuk akun tanpa password", async () => {
    const { akunTanpaPassword } = await import("@/lib/auth/passwordResetToken");
    assert.equal(await akunTanpaPassword("u-siswa"), false);
    akunGoogle();
    assert.equal(await akunTanpaPassword("u-siswa"), true);
    const baru = render("@/app/(auth)/reset-password/ResetPasswordClient", { token: "t", initialError: null, buatBaru: true });
    assert.ok(baru.includes("Buat Password") && baru.includes("Simpan Password") && !baru.includes("Simpan Password Baru"));
    assert.ok(baru.includes("selain lewat Google"));
    const biasa = render("@/app/(auth)/reset-password/ResetPasswordClient", { token: "t", initialError: null });
    assert.ok(biasa.includes("Simpan Password Baru"));
  });

  it("masuk Google tidak mengubah password akun yang sudah punya password", async () => {
    for (const verifikasi of [undefined, "true"]) {
      if (verifikasi) process.env.VERIFIKASI_EMAIL_AKTIF = verifikasi;
      const bagian = (teks: string) => Buffer.from(teks).toString("base64url");
      const bearer = `Bearer a.${bagian('{"amr":[{"method":"oauth"}]}')}.${bagian(SISWA)}`;
      const res = await panggil("google", { email: SISWA }, { kepala: { authorization: bearer } });
      assert.equal(res.status, 200);
      assert.equal(user().password_hash, sandiHash);
    }
  });

  it("login email: akun Google tanpa password dan email tak terdaftar mendapat jawaban yang sama, dengan petunjuk Google", async () => {
    akunGoogle();
    const google = await panggil("login", { email: SISWA, password: "apa-saja-123" });
    const tidakAda = await panggil("login", { email: "tidak-ada@contoh.id", password: "apa-saja-123" });
    assert.equal(google.status, 401);
    assert.deepEqual([google.status, google.body], [tidakAda.status, tidakAda.body]);
    assert.match(String(google.body.error), /daftar lewat Google/);
  });
});

// ---- G ------------------------------------------------------------------------

describe("G: penguatan auth", () => {
  const aktifToken = () => db.password_reset_tokens.filter((t) => !t.used_at).length;

  it("A: token reset yang dikeluarkan sebelum ganti password di Pengaturan ditolak sesudahnya", async () => {
    assert.equal((await lupa()).status, 200);
    await sebentar();
    const token = tokenDariSurat();
    assert.equal(aktifToken(), 1);
    assert.equal((await ganti(sesiSiswa())).status, 200);
    assert.equal(aktifToken(), 0);
    const hasil = await reset(token, "sandi-lain-789");
    assert.equal(hasil.status, 400);
    assert.ok(await verifyPassword(BARU, user().password_hash as string));
  });

  it("A: buat password (akun Google) dan reset juga mematikan token aktif lain", async () => {
    db.password_reset_tokens = [
      { id: "t1", user_id: "u-siswa", token_hash: sha("lama"), used_at: null, expired_at: new Date(Date.now() + 60_000).toISOString() },
      { id: "t2", user_id: "u-lain", token_hash: sha("orang-lain"), used_at: null, expired_at: new Date(Date.now() + 60_000).toISOString() },
    ];
    const { error } = await sesiLib.ubahAkunDanCabutSesi("u-siswa", { password_hash: sandiHash });
    assert.equal(error, null);
    assert.ok(db.password_reset_tokens[0].used_at);
    assert.equal(db.password_reset_tokens[1].used_at, null, "token akun lain tidak disentuh");
  });

  it("A: token gagal dimatikan -> password tidak diubah dan pemanggil dapat galatnya", async () => {
    fake.gagal.add("password_reset_tokens:update");
    const catat = mock.method(console, "error", () => {});
    const { error } = await sesiLib.ubahAkunDanCabutSesi("u-siswa", { password_hash: "hash-baru" });
    catat.mock.restore();
    assert.ok(error);
    assert.equal(user().password_hash, sandiHash);
  });

  it("B: sesi akun yang barisnya tidak ada ditolak (juga bila kolom belum ada); akun ada diterima", async () => {
    const hantu = createSessionToken({ userId: "u-hantu", role: "student" });
    assert.equal(await sesiLib.bacaSesi(hantu), null);
    fake.kolomHilang.add("users.sesi_valid_sejak");
    sesiLib.lupakanSesi();
    assert.equal(await sesiLib.bacaSesi(hantu), null);
    assert.equal((await sesiLib.bacaSesi(sesiSiswa()))?.userId, "u-siswa");
  });

  it("B: akun yang dihapus sesudah sesinya di-cache tetap ditolak begitu cache habis", async () => {
    mock.timers.enable({ apis: ["Date"] });
    const token = sesiSiswa();
    assert.ok(await sesiLib.bacaSesi(token));
    db.users.length = 0;
    mock.timers.tick(61_000);
    assert.equal(await sesiLib.bacaSesi(token), null);
  });

  it("B: galat database tanpa cache tetap ditolak", async () => {
    fake.gagal.add("users:select");
    const catat = mock.method(console, "error", () => {});
    assert.equal(await sesiLib.bacaSesi(sesiSiswa()), null);
    catat.mock.restore();
  });
});

describe("G2: batas laju & waktu respons forgot-password", () => {
  const lupaDari = (email: string, kepala: Record<string, string>) => panggil("lupa", { email }, { kepala });
  const aktifToken = () => db.password_reset_tokens.filter((t) => !t.used_at).length;

  it("C: IP diambil dari header platform, bukan x-forwarded-for yang bisa dipalsukan klien", async () => {
    const { ambilIp } = await import("@/lib/shared/rateLimit");
    const h = (o: Record<string, string>) => ({ headers: new Headers(o) });
    assert.equal(ambilIp(h({ "x-forwarded-for": "6.6.6.6, 1.1.1.1", "x-real-ip": "1.1.1.1" })), "1.1.1.1");
    assert.equal(ambilIp(h({ "x-forwarded-for": "6.6.6.6", "x-vercel-forwarded-for": "2.2.2.2", "x-real-ip": "1.1.1.1" })), "2.2.2.2");
    assert.equal(ambilIp(h({ "x-forwarded-for": "6.6.6.6, 1.1.1.1" })), "6.6.6.6");
    assert.equal(ambilIp(h({})), null);
  });

  it("C: memalsukan x-forwarded-for tidak menghindari batas IP (header platform sama)", async () => {
    const catat = mock.method(console, "warn", () => {});
    for (let i = 0; i < 20; i++) {
      const res = await lupaDari(`orang${i}@contoh.id`, { "x-real-ip": "7.7.7.7", "x-forwarded-for": `9.9.9.${i}` });
      assert.equal(res.status, 200);
    }
    assert.equal((await lupaDari("baru@contoh.id", { "x-real-ip": "7.7.7.7", "x-forwarded-for": "9.9.9.200" })).status, 429);
    catat.mock.restore();
  });

  it("C: pengguna di IP bersama tidak terkunci di bawah batas", async () => {
    for (let i = 0; i < 15; i++) await lupaDari(`siswa${i}@contoh.id`, { "x-real-ip": "7.7.7.7" });
    const res = await lupaDari(SISWA, { "x-real-ip": "7.7.7.7" });
    assert.equal(res.status, 200);
    assert.equal(surat.at(-1)?.to[0], SISWA);
  });

  it("C: email tidak terdaftar ikut tertahan dengan pesan yang sama", async () => {
    const catat = mock.method(console, "warn", () => {});
    const hasil = [];
    for (const email of [SISWA, "tidak-ada@contoh.id"]) {
      for (let i = 0; i < 3; i++) await lupaDari(email, { "x-real-ip": `3.3.3.${i}` });
      hasil.push(await lupaDari(email, { "x-real-ip": "3.3.3.9" }));
    }
    catat.mock.restore();
    assert.deepEqual([hasil[0].status, hasil[0].body], [hasil[1].status, hasil[1].body]);
    assert.equal(hasil[0].status, 429);
    assert.equal(hasil[0].body.error, "Terlalu banyak permintaan. Coba lagi dalam satu jam.");
  });

  it("C: permintaan yang ditahan tidak mematikan tautan reset yang sudah terkirim", async () => {
    const catat = mock.method(console, "warn", () => {});
    await lupaDari(SISWA, { "x-real-ip": "4.4.4.1" });
    const token = tokenDariSurat();
    await lupaDari("lain@contoh.id", { "x-real-ip": "4.4.4.2" });
    await lupaDari("lain@contoh.id", { "x-real-ip": "4.4.4.2" });
    // Dua lagi untuk SISWA sampai batas 3; token terakhir yang berlaku.
    await lupaDari(SISWA, { "x-real-ip": "4.4.4.3" });
    await lupaDari(SISWA, { "x-real-ip": "4.4.4.4" });
    const tokenAktif = tokenDariSurat();
    assert.equal(aktifToken(), 1);
    assert.equal((await lupaDari(SISWA, { "x-real-ip": "4.4.4.5" })).status, 429);
    assert.equal(aktifToken(), 1);
    assert.notEqual(token, tokenAktif);
    catat.mock.restore();
    assert.equal((await reset(tokenAktif)).status, 200);
  });
});

describe("G3: waktu respons forgot-password", () => {
  const SIAPA = ["tidak-ada@contoh.id", SISWA];

  it("D: email terdaftar dan tidak terdaftar dibalas identik dan sama cepatnya; email dikirim setelah respons", async () => {
    const fetchSebelumnya = globalThis.fetch;
    globalThis.fetch = (async (_url: unknown, init: RequestInit) => {
      await new Promise((r) => setTimeout(r, 400)); // Resend lambat
      surat.push(JSON.parse(String(init.body)));
      return Response.json({ id: "email-uji" });
    }) as typeof fetch;
    try {
      const hasil = [];
      for (const email of SIAPA) {
        const mulai = Date.now();
        const res = await panggil("lupa", { email }, { tanpaTunggu: true, kepala: { "x-real-ip": `5.5.5.${hasil.length}` } });
        hasil.push({ res, ms: Date.now() - mulai });
      }
      for (const h of hasil) assert.ok(h.ms < 300, `respons menunggu pengiriman email (${h.ms} ms)`);
      assert.equal(surat.length, 0, "email belum boleh terkirim saat respons keluar");
      assert.deepEqual(
        [hasil[0].res.status, hasil[0].res.body, hasil[0].res.kepala],
        [hasil[1].res.status, hasil[1].res.body, hasil[1].res.kepala],
      );
      await tungguKerjaLatar();
      assert.equal(surat.length, 1);
      assert.deepEqual(surat[0].to, [SISWA]);
    } finally {
      globalThis.fetch = fetchSebelumnya;
    }
  });

  it("D: kegagalan di latar hanya dicatat; balasan tetap sukses", async () => {
    fake.gagal.add("password_reset_tokens:insert");
    const catat = mock.method(console, "error", () => {});
    const res = await panggil("lupa", { email: SISWA });
    assert.equal(res.status, 200);
    assert.equal(surat.length, 0);
    assert.ok(catat.mock.callCount() >= 1);
    catat.mock.restore();
  });

  it("D: rute memakai setelahRespons dan tidak mengerjakan apa pun sebelum membalas selain batas laju", () => {
    const rute = readFileSync("app/api/auth/forgot-password/route.ts", "utf8");
    assert.ok(rute.includes("setelahRespons("));
    assert.ok(rute.indexOf("tahanLajuLupaPassword") < rute.indexOf("setelahRespons("));
    assert.ok(!/await\s+(supabaseServer|createPasswordResetToken|kirimEmailResetPassword)/.test(rute.split("setelahRespons(")[0]));
  });
});

describe("E: kolom token reset lama", () => {
  it("tidak ada kode yang membaca, menulis, atau mencari lewat kolom 'token' (hanya token_hash)", () => {
    const pemakai = ["app", "lib"].flatMap((akar) =>
      (readdirSync(akar, { recursive: true }) as string[])
        .map((f) => `${akar}/${f.replaceAll("\\", "/")}`)
        .filter((f) => /\.tsx?$/.test(f) && readFileSync(f, "utf8").includes('"password_reset_tokens"')),
    );
    assert.deepEqual(pemakai.sort(), ["lib/auth/passwordResetToken.ts", "lib/auth/sesiAktif.ts"]);
    for (const f of pemakai) {
      const isi = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
      // select/eq/is/gt/order pada tabel ini hanya boleh menyebut token_hash (dan kolom lain), tidak pernah `token`.
      const kolom = [...isi.matchAll(/\.(?:select|eq|is|gt|lt|order)\(\s*"([^"]*)"/g)].map((m) => m[1]);
      for (const k of kolom) assert.ok(!/(^|[\s,])token($|[\s,])/.test(k), `${f}: kolom lama dipakai: ${k}`);
      assert.ok(!/insert\(\{[^}]*\btoken\s*[:,}]/.test(isi) && !/update\(\{[^}]*\btoken\s*:/.test(isi), f);
    }
    assert.ok(readFileSync("lib/auth/passwordResetToken.ts", "utf8").includes('eq("token_hash"'));
  });

  it("SQL pembersihan: idempoten, hanya mengosongkan kolom token; ada rollback dan verify", () => {
    const sql = readFileSync("db/kosongkan_token_reset_lama.sql", "utf8");
    assert.match(sql, /UPDATE password_reset_tokens\s+SET token = NULL\s+WHERE token IS NOT NULL/);
    assert.ok(/^ROLLBACK;/m.test(sql) && /^BEGIN;/m.test(sql));
    assert.ok(!/DROP|DELETE|TRUNCATE/i.test(sql.replace(/--.*$/gm, "")));
    assert.ok(readFileSync("db/kosongkan_token_reset_lama_rollback.sql", "utf8").includes("BEGIN"));
    assert.ok(readFileSync("db/kosongkan_token_reset_lama_verify.sql", "utf8").includes("password_reset_tokens"));
  });
});
