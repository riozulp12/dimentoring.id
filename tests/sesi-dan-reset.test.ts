/**
 * Hotfix sesi + reset password — (A) token sesi berkedaluwarsa; (B) sesi lama
 * batal setelah password berubah; (C) token reset disimpan sebagai hash dan
 * sekali pakai; (D) tautan dari konfigurasi server & batas laju forgot-password.
 * Supabase & Resend TIRUAN; tidak ada jaringan.
 */
import "./helpers/envSupabaseUji";
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { after, afterEach, before, beforeEach, describe, it, mock } from "node:test";
import { NextRequest, type NextResponse } from "next/server";
import { buatFakeSupabase, type Db, type Row } from "./_fakeSupabase";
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
let rute: Record<"lupa" | "reset" | "ganti" | "google" | "register" | "kirimUlang" | "belumLengkap" | "bayar" | "profil" | "unduh", Metode>;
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

async function panggil(nama: keyof typeof rute, isi: unknown, opsi: { token?: string; kepala?: Record<string, string> } = {}) {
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
  return {
    status: res.status,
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

  it("per email: 3 per jam, sesudahnya balasan tetap sukses generik tanpa email", async () => {
    const sukses = await lupa(SISWA, "10.1.0.1");
    await lupa(SISWA, "10.1.0.2");
    await lupa(SISWA, "10.1.0.3");
    const catat = mock.method(console, "warn", () => {});
    const tahan = await lupa(SISWA, "10.1.0.4");
    assert.equal(tahan.status, 200);
    assert.deepEqual(tahan.body, sukses.body);
    assert.equal(surat.length, 3);
    assert.equal(db.password_reset_tokens.length, 3);
    assert.equal(catat.mock.callCount(), 1);
    assert.ok(!String(catat.mock.calls[0].arguments.join(" ")).includes(SISWA));
    catat.mock.restore();
    assert.ok([...laju.keys()].every((k) => !k.includes(SISWA) && !k.includes("10.1.0")));
  });

  it("per IP: 5 per jam", async () => {
    const catat = mock.method(console, "warn", () => {});
    for (let i = 0; i < 5; i++) await lupa(`orang${i}@contoh.id`);
    const tahan = await lupa(SISWA);
    assert.equal(tahan.status, 200);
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
