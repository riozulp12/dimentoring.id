/**
 * Pengaman pendaftaran: Turnstile di daftar email, verifikasi email (di balik
 * saklar VERIFIKASI_EMAIL_AKTIF), dan penolakan latihan untuk email yang belum
 * terbukti. Supabase, Resend, dan Turnstile TIRUAN — tidak ada jaringan.
 */
import "./helpers/envSupabaseUji";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, it } from "node:test";
import { NextRequest } from "next/server";
import { buatFakeSupabase, type Db, type Row } from "./_fakeSupabase";
import { createSessionToken, SESSION_COOKIE_NAME, verifySessionToken, type SessionRole } from "@/lib/auth/session";
import { hashPassword } from "@/lib/auth/password";
import { RETURN_TO_COOKIE_NAME } from "@/lib/auth/returnToCookie";
import { opsiTurnstile } from "@/lib/shared/turnstile";
import { JEDA_KIRIM_ULANG_DETIK, tafsirKirimUlang } from "@/lib/shared/verifikasiEmail";
import { buatAlurLatihan, tafsirMulai } from "@/lib/shared/latihan/klien";
import { buatEmailVerifikasi } from "@/lib/email/templateEmail";

const SUBTES = "00000000-0000-4000-8000-000000000001";
const SANDI = "rahasia-sekali";

type Rute = Record<
  "register" | "login" | "verifikasi" | "kirimUlang" | "google" | "reset" | "mulai" | "klaim",
  { POST: (r: NextRequest) => Promise<Response> }
>;
let rute: Rute;
let halaman: typeof import("@/lib/latihan/halaman");
let db: Db;
let fake: ReturnType<typeof buatFakeSupabase>;
let laju: Map<string, number>;
let surat: { to: string[]; subject: string; html: string; text: string }[];
let siteverify: URLSearchParams[];
let balasanTurnstile: boolean | "putus";
let resendGagal: boolean;
let nomor = 0;
let sandiHash: string;

const fetchAsli = globalThis.fetch;
const tiruanFetch = (async (url: string | URL | Request, init?: RequestInit) => {
  const alamat = String(url instanceof Request ? url.url : url);
  if (alamat.startsWith("https://challenges.cloudflare.com/turnstile/v0/siteverify")) {
    if (balasanTurnstile === "putus") throw new Error("jaringan putus");
    siteverify.push(new URLSearchParams(String(init?.body)));
    return Response.json({ success: balasanTurnstile });
  }
  if (alamat.startsWith("https://api.resend.com/")) {
    if (resendGagal) return Response.json({ name: "application_error", message: "gagal" }, { status: 500 });
    surat.push(JSON.parse(String(init?.body)));
    return Response.json({ id: "kirim-1" });
  }
  throw new Error(`fetch tak terduga: ${alamat}`);
}) as typeof fetch;

const ENV = ["VERIFIKASI_EMAIL_AKTIF", "RESEND_API_KEY", "TURNSTILE_SECRET_KEY", "NEXT_PUBLIC_TURNSTILE_SITE_KEY", "APP_BASE_URL"];
const nyalakanVerifikasi = () => {
  process.env.VERIFIKASI_EMAIL_AKTIF = "true";
  process.env.RESEND_API_KEY = "re_uji";
};
const nyalakanTurnstile = () => {
  process.env.TURNSTILE_SECRET_KEY = "rahasia-turnstile";
  process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "kunci-situs";
};

before(async () => {
  const { supabaseServer } = await import("@/lib/supabase/server");
  (await import("./helpers/sesiUji")).izinkanSesiUji(supabaseServer);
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
      // gen_random_uuid() untuk users.
      q.insert = (v: Row | Row[]) => asli(t === "users" ? { id: `u-baru-${++nomor}`, ...(v as Row) } : v);
      return q;
    },
    rpc: (n: string, a: Record<string, unknown>) => fake.rpc(n, a),
  });
  rute = {
    register: await import("@/app/api/auth/register/route"),
    login: await import("@/app/api/auth/login/route"),
    verifikasi: await import("@/app/api/auth/verifikasi/route"),
    kirimUlang: await import("@/app/api/auth/verifikasi/kirim-ulang/route"),
    google: await import("@/app/api/auth/google-callback/route"),
    reset: await import("@/app/api/auth/reset-password/route"),
    mulai: await import("@/app/api/latihan/mulai/route"),
    klaim: await import("@/app/api/latihan/klaim/route"),
  };
  halaman = await import("@/lib/latihan/halaman");
  sandiHash = await hashPassword(SANDI);
  globalThis.fetch = tiruanFetch;
});

after(() => {
  globalThis.fetch = fetchAsli;
});

/** Akun email lama: terdaftar sebelum ada verifikasi (status 'verified', tanpa bukti). */
const akunLama = (id: string, email: string, lain: Row = {}): Row => ({
  id,
  email,
  nama: "Siswa Lama",
  password_hash: sandiHash,
  status_verifikasi_akun: "verified",
  profiling_selesai: true,
  ...lain,
});

beforeEach(() => {
  for (const n of ENV) delete process.env[n];
  process.env.LATIHAN_SISWA_AKTIF = "true";
  db = {
    users: [akunLama("u-lama", "lama@contoh.id"), { ...akunLama("u-google", "google@contoh.id"), password_hash: null }],
    user_roles: ["u-lama", "u-google"].map((user_id) => ({ user_id, role_type: "student", status: "active" })),
    verification_tokens: [],
    password_reset_tokens: [],
    gamifikasi_profiles: [],
    referrals: [],
    subtes: [{ id: SUBTES, nama: "Penalaran Umum", kategori: "tps" }],
    soal_bank: [],
    latihan_sesi: [],
    latihan_jawaban: [],
  };
  fake = buatFakeSupabase(db);
  laju = new Map();
  fake.rpcHandlers.latihan_batas_laju = (a) => {
    const n = (laju.get(a.p_kunci as string) ?? 0) + 1;
    laju.set(a.p_kunci as string, n);
    return { data: n <= (a.p_batas as number), error: null };
  };
  fake.rpcHandlers.latihan_mulai = (a) => ({
    data:
      (a.p_batas_total as number) === 0
        ? { status: "kuota_habis", terpakai: db.latihan_sesi.filter((s) => s.pemilik_id === a.p_pemilik_id).length }
        : { status: "dimulai", sesi_id: SUBTES, terpakai: 1 },
    error: null,
  });
  surat = [];
  siteverify = [];
  balasanTurnstile = true;
  resendGagal = false;
});

// ---- Pembantu -----------------------------------------------------------------

interface Opsi {
  sesi?: { userId: string; role: SessionRole };
  kepala?: Record<string, string>;
}

async function panggil(nama: keyof Rute, isi: unknown, opsi: Opsi = {}) {
  const headers = new Headers({
    "content-type": "application/json",
    origin: "http://localhost",
    "sec-fetch-site": "same-origin",
    "x-forwarded-for": "10.0.0.1",
    ...opsi.kepala,
  });
  if (opsi.sesi) headers.set("cookie", `${SESSION_COOKIE_NAME}=${createSessionToken(opsi.sesi)}`);
  const res = await rute[nama].POST(
    new NextRequest("http://localhost/api/uji", { method: "POST", headers, body: JSON.stringify(isi) }),
  );
  const teks = await res.text();
  const kuki = (n: string) => (res as import("next/server").NextResponse).cookies?.get(n)?.value;
  return {
    status: res.status,
    body: JSON.parse(teks) as Record<string, any>, // eslint-disable-line @typescript-eslint/no-explicit-any
    sesi: verifySessionToken(kuki(SESSION_COOKIE_NAME)),
    kembaliKe: kuki(RETURN_TO_COOKIE_NAME),
  };
}

const daftar = (lain: Record<string, unknown> = {}) =>
  panggil("register", { namaLengkap: "Siswa Baru", email: "baru@contoh.id", password: SANDI, ...lain });
const masuk = (email: string) => panggil("login", { email, password: SANDI });
const pengguna = (email: string) => db.users.find((u) => u.email === email) as Row;
const tautan = () => new URL(/https?:\/\/[^\s"<>]+\/verifikasi\?[^\s"<>]+/.exec(surat.at(-1)!.text)![0]);
const sha = (t: string) => createHash("sha256").update(t).digest("hex");
const googleUntuk = (email: string) =>
  panggil("google", { email }, {
    kepala: {
      authorization: `Bearer a.${Buffer.from('{"amr":[{"method":"oauth"}]}').toString("base64url")}.${Buffer.from(email).toString("base64url")}`,
    },
  });

// ---- A. Turnstile -------------------------------------------------------------

describe("Turnstile di rute daftar", () => {
  it("tanpa env: daftar seperti sekarang, tanpa token dan tanpa memanggil Cloudflare", async () => {
    const r = await daftar();
    assert.equal(r.status, 201);
    assert.equal(r.sesi?.role, "unassigned");
    assert.equal(pengguna("baru@contoh.id").status_verifikasi_akun, "verified");
    assert.deepEqual([siteverify, surat], [[], []]);
  });

  it("hanya salah satu kunci terpasang = tidak ditegakkan (pendaftaran tidak putus)", async () => {
    for (const n of ["TURNSTILE_SECRET_KEY", "NEXT_PUBLIC_TURNSTILE_SITE_KEY"]) {
      process.env[n] = "x";
      assert.equal((await daftar({ email: `${n.toLowerCase()}@contoh.id` })).status, 201, n);
      delete process.env[n];
    }
    assert.deepEqual(siteverify, []);
  });

  it("aktif: token wajib, diperiksa sekali, sebelum menulis apa pun", async () => {
    nyalakanTurnstile();
    for (const captchaToken of [undefined, "", 5, "x".repeat(3000)]) {
      const r = await daftar({ captchaToken });
      assert.deepEqual([r.status, r.body.kode], [400, "captcha"], String(captchaToken).slice(0, 8));
    }
    assert.deepEqual([siteverify.length, fake.log.length], [0, 0]);

    balasanTurnstile = false;
    assert.equal((await daftar({ captchaToken: "token-buruk" })).body.kode, "captcha");
    balasanTurnstile = "putus";
    assert.equal((await daftar({ captchaToken: "token" })).status, 503);
    assert.equal(fake.log.length, 0);

    balasanTurnstile = true;
    siteverify = [];
    assert.equal((await daftar({ captchaToken: "token-baik" })).status, 201);
    assert.equal(siteverify.length, 1);
    assert.deepEqual(
      [siteverify[0].get("secret"), siteverify[0].get("response"), siteverify[0].get("remoteip")],
      ["rahasia-turnstile", "token-baik", "10.0.0.1"],
    );
  });
});

describe("Turnstile di browser", () => {
  const uji = () => {
    const catatan: unknown[] = [];
    let ulang = 0;
    const o = opsiTurnstile("kunci", {
      onToken: (t) => catatan.push(["token", t]),
      onMasalah: (p) => catatan.push(["masalah", p]),
      ulang: () => ulang++,
    });
    return { o, catatan, ulang: () => ulang };
  };

  it("token diteruskan; kedaluwarsa atau galat mengosongkan token, mereset, dan berpesan ramah", () => {
    const { o, catatan, ulang } = uji();
    assert.deepEqual([o.sitekey, o.size], ["kunci", "flexible"]);
    o.callback("tkn");
    assert.deepEqual(catatan.at(-1), ["token", "tkn"]);
    for (const jalan of [o["expired-callback"], o["timeout-callback"], o["error-callback"]]) {
      catatan.length = 0;
      jalan();
      assert.deepEqual(catatan[0], ["token", null]);
      assert.match(String((catatan[1] as string[])[1]), /ya\.$/);
    }
    assert.equal(ulang(), 3);
  });

  it("wadah lebih sempit dari 300px (HP kecil) memakai ukuran ringkas supaya tidak melimpah", () => {
    const diam = { onToken: () => {}, onMasalah: () => {}, ulang: () => {} };
    for (const [lebar, ukuran] of [[263, "compact"], [299, "compact"], [300, "flexible"], [420, "flexible"]] as const) {
      assert.equal(opsiTurnstile("k", diam, lebar).size, ukuran, String(lebar));
    }
  });

  it("galat berulang tidak mereset tanpa henti", () => {
    const { o, catatan, ulang } = uji();
    for (let i = 0; i < 10; i++) o["error-callback"]();
    assert.equal(ulang(), 3);
    assert.match(JSON.stringify(catatan.at(-1)), /Muat ulang halaman/);
  });
});

// ---- B. Verifikasi email ------------------------------------------------------

describe("daftar dengan verifikasi email", () => {
  it("saklar mati walau RESEND_API_KEY ada = persis seperti sekarang", async () => {
    process.env.RESEND_API_KEY = "re_uji";
    const r = await daftar();
    assert.equal(r.sesi?.role, "unassigned");
    assert.equal(r.body.perluVerifikasi, undefined);
    assert.deepEqual(surat, []);
  });

  it("saklar nyala tanpa RESEND_API_KEY = seperti sekarang", async () => {
    process.env.VERIFIKASI_EMAIL_AKTIF = "true";
    assert.equal((await daftar()).sesi?.role, "unassigned");
  });

  it("aktif: tanpa sesi; token sekali pakai 24 jam disimpan sebagai hash; tautan hanya membawa path internal", async () => {
    nyalakanVerifikasi();
    const r = await daftar({ returnTo: "/latihan" });
    assert.equal(r.status, 201);
    assert.deepEqual([r.body.perluVerifikasi, r.body.email, r.body.emailTerkirim], [true, "baru@contoh.id", true]);
    assert.deepEqual([r.sesi, r.kembaliKe], [null, undefined]);
    assert.equal(pengguna("baru@contoh.id").status_verifikasi_akun, "unverified");

    const url = tautan();
    const mentah = url.searchParams.get("token")!;
    assert.match(mentah, /^[0-9a-f]{64}$/);
    assert.equal(url.searchParams.get("lanjut"), "/latihan");
    const [baris] = db.verification_tokens;
    assert.equal(baris.token, `daftar:${sha(mentah)}`);
    assert.ok(!JSON.stringify(db.verification_tokens).includes(mentah));
    const sisa = Date.parse(baris.expired_at as string) - Date.now();
    assert.ok(sisa > 23.9 * 3600_000 && sisa <= 24 * 3600_000);
    assert.deepEqual(surat[0].to, ["baru@contoh.id"]);

    await daftar({ email: "lain@contoh.id", returnTo: "//jahat.contoh" });
    assert.equal(tautan().searchParams.get("lanjut"), null);
  });

  it("email gagal terkirim: akun tetap ada dan layar diberi tahu", async () => {
    nyalakanVerifikasi();
    resendGagal = true;
    const r = await daftar();
    assert.deepEqual([r.status, r.body.emailTerkirim], [201, false]);
    assert.ok(pengguna("baru@contoh.id"));
  });

  it("token gagal disimpan: akun dibatalkan, bukan jadi akun yang tak bisa diverifikasi", async () => {
    nyalakanVerifikasi();
    fake.gagal.add("verification_tokens:insert");
    assert.equal((await daftar()).status, 500);
    assert.equal(pengguna("baru@contoh.id"), undefined);
  });
});

describe("login", () => {
  it("akun baru belum diverifikasi: pesan khusus tanpa sesi; salah password tetap galat umum", async () => {
    nyalakanVerifikasi();
    await daftar();
    const r = await masuk("baru@contoh.id");
    assert.deepEqual([r.status, r.body.reason, r.body.error, r.sesi], [403, "email_belum_terverifikasi", "Emailmu belum diverifikasi.", null]);
    const salah = await panggil("login", { email: "baru@contoh.id", password: "bukan-ini-ya" });
    assert.deepEqual([salah.status, salah.body.reason], [401, undefined]);
  });

  it("akun email lama tidak pernah terkunci, termasuk yang berstatus unverified dari dulu", async () => {
    nyalakanVerifikasi();
    assert.equal((await masuk("lama@contoh.id")).status, 200);
    pengguna("lama@contoh.id").status_verifikasi_akun = "unverified";
    db.verification_tokens.push({ user_id: "u-lama", token: "token-lawas", channel: "email", used_at: null });
    assert.equal((await masuk("lama@contoh.id")).sesi?.userId, "u-lama");
  });

  it("saklar dimatikan lagi: akun yang menunggu verifikasi bisa masuk", async () => {
    nyalakanVerifikasi();
    await daftar();
    delete process.env.VERIFIKASI_EMAIL_AKTIF;
    assert.equal((await masuk("baru@contoh.id")).status, 200);
  });
});

describe("konfirmasi tautan", () => {
  const siapkan = async (lanjut?: string) => {
    nyalakanVerifikasi();
    await daftar({ returnTo: lanjut });
    return tautan().searchParams.get("token")!;
  };

  it("akun baru: terverifikasi, diberi sesi, ke pelengkapan profil dengan tujuan dititipkan; sekali pakai", async () => {
    const token = await siapkan();
    const r = await panggil("verifikasi", { token, lanjut: "/latihan" });
    assert.equal(r.status, 200);
    assert.deepEqual([r.sesi?.role, r.body.redirectTo, r.kembaliKe], ["unassigned", "/lengkapi-profil", "/latihan"]);
    assert.equal(pengguna("baru@contoh.id").status_verifikasi_akun, "verified");
    assert.ok(db.verification_tokens[0].used_at);
    assert.equal((await masuk("baru@contoh.id")).status, 200);

    const lagi = await panggil("verifikasi", { token });
    assert.deepEqual([lagi.status, lagi.sesi], [410, null]);
  });

  it("token kedaluwarsa, salah, atau berbentuk aneh ditolak tanpa mengubah akun", async () => {
    const token = await siapkan();
    for (const t of ["f".repeat(64), "pendek", `daftar:${sha(token)}`, undefined]) {
      assert.equal((await panggil("verifikasi", { token: t })).status, 410, String(t));
    }
    db.verification_tokens[0].expired_at = new Date(Date.now() - 1000).toISOString();
    assert.equal((await panggil("verifikasi", { token })).status, 410);
    assert.equal(pengguna("baru@contoh.id").status_verifikasi_akun, "unverified");
  });

  it("tujuan luar situs diabaikan", async () => {
    const token = await siapkan();
    const r = await panggil("verifikasi", { token, lanjut: "https://jahat.contoh" });
    assert.deepEqual([r.body.redirectTo, r.kembaliKe || undefined], ["/lengkapi-profil", undefined]);
  });

  it("akun lama: tautan tidak memberi sesi baru; yang sedang masuk langsung ke tujuan", async () => {
    nyalakanVerifikasi();
    const sesi = { userId: "u-lama", role: "student" as const };
    await panggil("kirimUlang", { lanjut: "/latihan" }, { sesi });
    const token = tautan().searchParams.get("token")!;
    const r = await panggil("verifikasi", { token, lanjut: "/latihan" });
    assert.deepEqual([r.status, r.sesi, r.body.redirectTo], [200, null, "/login?returnTo=%2Flatihan"]);

    laju.clear();
    db.verification_tokens.length = 0;
    await panggil("kirimUlang", {}, { sesi });
    const masukSaja = await panggil("verifikasi", { token: tautan().searchParams.get("token"), lanjut: "/latihan" }, { sesi });
    assert.equal(masukSaja.body.redirectTo, "/latihan");
  });

  it("saklar mati = 404; permintaan lintas situs ditolak", async () => {
    const token = await siapkan();
    const lintas = await panggil("verifikasi", { token }, { kepala: { "sec-fetch-site": "cross-site", origin: "https://jahat.contoh" } });
    assert.equal(lintas.status, 403);
    delete process.env.VERIFIKASI_EMAIL_AKTIF;
    assert.equal((await panggil("verifikasi", { token })).status, 404);
    assert.equal((await panggil("kirimUlang", { email: "baru@contoh.id" })).status, 404);
  });
});

describe("kirim ulang", () => {
  it(`jeda ${JEDA_KIRIM_ULANG_DETIK} detik (juga sesudah daftar) dan batas harian, tanpa angka di pesan`, async () => {
    nyalakanVerifikasi();
    await daftar();
    const cepat = await panggil("kirimUlang", { email: "baru@contoh.id" });
    assert.deepEqual([cepat.status, cepat.body.kode, surat.length], [429, "jeda", 1]);
    assert.ok(fake.rpcLog.some((r) => String(r.args.p_kunci).startsWith("verifikasi-jeda:") && r.args.p_jendela_detik === 60));
    assert.ok([...laju.keys()].every((k) => !k.includes("baru@contoh.id") && !k.includes("10.0.0.1")));

    let terakhir = cepat;
    for (let i = 0; i < 8 && terakhir.body.kode !== "batas"; i++) {
      for (const k of [...laju.keys()]) if (k.startsWith("verifikasi-jeda:")) laju.delete(k);
      terakhir = await panggil("kirimUlang", { email: "baru@contoh.id" });
    }
    assert.equal(terakhir.body.kode, "batas");
    assert.doesNotMatch(terakhir.body.error, /\d/);
    assert.equal(surat.length, 6);
  });

  it("tautan lama mati saat yang baru dikirim, tanpa dianggap terpakai", async () => {
    nyalakanVerifikasi();
    await daftar();
    const lama = tautan().searchParams.get("token")!;
    laju.clear();
    await panggil("kirimUlang", { email: " Baru@Contoh.id " });
    assert.equal(db.verification_tokens[0].used_at ?? null, null);
    assert.equal((await panggil("verifikasi", { token: lama })).status, 410);
    assert.equal((await panggil("verifikasi", { token: tautan().searchParams.get("token") })).status, 200);
  });

  it("tanpa login: jawaban sama untuk email tak dikenal, akun lama, dan akun Google; tidak ada email", async () => {
    nyalakanVerifikasi();
    const jawaban = [];
    for (const email of ["entah@contoh.id", "lama@contoh.id", "google@contoh.id"]) {
      const r = await panggil("kirimUlang", { email });
      jawaban.push([r.status, r.body.message]);
    }
    assert.equal(new Set(jawaban.map((j) => JSON.stringify(j))).size, 1);
    assert.equal(surat.length, 0);
    assert.equal((await panggil("kirimUlang", {})).status, 401);
  });

  it("yang sudah masuk: dikirim ke email akunnya sendiri; yang sudah terbukti tidak dikirimi", async () => {
    nyalakanVerifikasi();
    const r = await panggil("kirimUlang", {}, { sesi: { userId: "u-lama", role: "student" } });
    assert.equal(r.status, 200);
    assert.deepEqual(surat[0].to, ["lama@contoh.id"]);
    assert.match(db.verification_tokens[0].token as string, /^ulang:[0-9a-f]{64}$/);
    const g = await panggil("kirimUlang", {}, { sesi: { userId: "u-google", role: "student" } });
    assert.deepEqual([g.body.sudah, surat.length], [true, 1]);
  });

  it("tafsir di layar: jeda berjalan sesudah terkirim atau terlalu cepat", () => {
    assert.deepEqual(tafsirKirimUlang(200, { success: true, message: "m" }), { ok: true, pesan: "m", jeda: true });
    assert.deepEqual(tafsirKirimUlang(429, { kode: "jeda", error: "e" }), { ok: false, pesan: "e", jeda: true });
    assert.equal(tafsirKirimUlang(502, { error: "e" }).jeda, false);
    assert.equal(tafsirKirimUlang(0, null).ok, false);
  });
});

describe("bukti kepemilikan lewat Google dan reset password", () => {
  it("akun yang menunggu verifikasi lalu masuk Google: terbukti, password pendaftar dibuang", async () => {
    nyalakanVerifikasi();
    await daftar();
    assert.equal((await googleUntuk("baru@contoh.id")).status, 200);
    const u = pengguna("baru@contoh.id");
    assert.deepEqual([u.password_hash, u.status_verifikasi_akun], [null, "verified"]);
    assert.equal((await masuk("baru@contoh.id")).status, 401);
  });

  it("akun lama masuk Google: terbukti, password dipertahankan", async () => {
    nyalakanVerifikasi();
    await googleUntuk("lama@contoh.id");
    assert.equal(pengguna("lama@contoh.id").password_hash, sandiHash);
    assert.ok(db.verification_tokens.some((t) => t.user_id === "u-lama" && t.used_at));
    assert.equal((await masuk("lama@contoh.id")).status, 200);
  });

  it("saklar mati: Google tidak mengubah apa pun pada akun lama", async () => {
    await googleUntuk("lama@contoh.id");
    assert.deepEqual(db.verification_tokens, []);
  });

  it("reset password dari email membuktikan kepemilikan", async () => {
    nyalakanVerifikasi();
    await daftar();
    const id = pengguna("baru@contoh.id").id;
    db.password_reset_tokens.push({ token_hash: sha("reset-1"), user_id: id, used_at: null, expired_at: new Date(Date.now() + 60_000).toISOString() });
    assert.equal((await panggil("reset", { token: "reset-1", password: "password-baru-1" })).status, 200);
    assert.equal(pengguna("baru@contoh.id").status_verifikasi_akun, "verified");
    assert.equal((await panggil("login", { email: "baru@contoh.id", password: "password-baru-1" })).status, 200);
  });
});

describe("latihan menuntut email yang terbukti", () => {
  const lama: Opsi = { sesi: { userId: "u-lama", role: "student" } };
  const google: Opsi = { sesi: { userId: "u-google", role: "student" } };
  const mulai = (o: Opsi) => panggil("mulai", { subtesId: SUBTES }, o);

  it("akun lama belum terbukti ditolak di mulai dan klaim, tanpa memakan jatah akun baru", async () => {
    nyalakanVerifikasi();
    for (const r of [await mulai(lama), await panggil("klaim", {}, lama)]) {
      assert.deepEqual([r.status, r.body.kode], [403, "email_belum_terverifikasi"]);
      assert.match(r.body.error, /Verifikasi emailmu/);
    }
    assert.ok([...laju.keys()].every((k) => !k.startsWith("latihan-akun-baru")));
    assert.ok(fake.rpcLog.every((r) => !(r.nama === "latihan_mulai" && r.args.p_batas_total !== 0)));
  });

  it("Google dan yang sudah mengklik tautan diterima; saklar mati menerima semua", async () => {
    nyalakanVerifikasi();
    assert.equal((await mulai(google)).status, 200);
    db.verification_tokens.push({ user_id: "u-lama", token: "ulang:x", channel: "email", used_at: "2026-12-01T00:00:00Z" });
    assert.equal((await mulai(lama)).status, 200);
    db.verification_tokens.length = 0;
    delete process.env.VERIFIKASI_EMAIL_AKTIF;
    assert.equal((await mulai(lama)).status, 200);
  });

  it("gagal memeriksa = ditolak", async () => {
    nyalakanVerifikasi();
    fake.gagal.add("verification_tokens");
    assert.equal((await mulai(lama)).status, 500);
  });

  it("halaman /latihan menandai perlu verifikasi dan tidak menyuruh klaim dulu", async () => {
    const muat = async () => {
      const r = new NextRequest("http://localhost/latihan", {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${createSessionToken({ userId: "u-lama", role: "student" })}` },
      });
      const d = await halaman.muatHalamanPilih(r.cookies, r.headers);
      assert.ok(d.status === "ok");
      return [d.perluVerifikasi, d.perluKlaim];
    };
    assert.deepEqual(await muat(), [false, false]);
    nyalakanVerifikasi();
    assert.deepEqual(await muat(), [true, false]);
  });

  it("browser menerjemahkan penolakan jadi ajakan verifikasi", async () => {
    const ditolak = { success: false, kode: "email_belum_terverifikasi", error: "Verifikasi emailmu dulu, ya." };
    const aksi = { aksi: "verifikasi", teks: ditolak.error };
    assert.deepEqual(tafsirMulai(403, ditolak), aksi);
    const alur = buatAlurLatihan({ ambil: async () => Response.json(ditolak, { status: 403 }), perluKlaim: true });
    assert.deepEqual(await alur.mulai("s"), aksi);
  });
});

describe("email verifikasi", () => {
  it("memuat tautan, masa berlaku, dan saran mengabaikan bila tidak mendaftar", () => {
    const e = buatEmailVerifikasi({ nama: "<b>Sari</b>", tautan: "https://dimentoring.id/verifikasi?token=abc" });
    assert.match(e.teks, /verifikasi\?token=abc/);
    assert.match(e.teks, /24 jam/);
    assert.match(e.teks, /abaikan/i);
    assert.doesNotMatch(e.html, /<b>Sari/);
  });
});

// ---- Layar --------------------------------------------------------------------

/** react-dom/server menolak kondisi "react-server": render di proses terpisah. */
function render(berkas: string, props: unknown = {}, env: Record<string, string> = {}): string {
  const kode = `
    (await import("node:module")).default._extensions[".css"] = () => {};
    const React = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const R = await import("next/dist/shared/lib/app-router-context.shared-runtime.js");
    const H = await import("next/dist/shared/lib/hooks-client-context.shared-runtime.js");
    const mod = await import(process.argv[1]);
    const K = typeof mod.default === "function" ? mod.default : mod.default.default;
    process.stdout.write(renderToStaticMarkup(
      React.createElement((R.default ?? R).AppRouterContext.Provider, { value: {} },
        React.createElement((H.default ?? H).SearchParamsContext.Provider, { value: new URLSearchParams() },
          React.createElement(K, JSON.parse(process.argv[2]))))));
  `;
  return execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", kode, berkas, JSON.stringify(props)], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: { ...process.env, NODE_OPTIONS: "", NEXT_PUBLIC_GOOGLE_CLIENT_ID: "uji", NEXT_PUBLIC_TURNSTILE_SITE_KEY: "", ...env },
  });
}

describe("layar", () => {
  const DAFTAR = "./app/(auth)/daftar/page.tsx";
  const tombolDaftar = (html: string) => /<button[^>]*type="submit"[^>]*>Daftar<\/button>/.exec(html)![0];

  it("daftar tanpa kunci situs: tanpa widget, tombol aktif", () => {
    const html = render(DAFTAR);
    assert.doesNotMatch(html, /data-turnstile/);
    assert.doesNotMatch(tombolDaftar(html), /disabled=""/);
  });

  it("daftar dengan kunci situs: wadah widget ada, tombol nonaktif sampai ada token", () => {
    const html = render(DAFTAR, {}, { NEXT_PUBLIC_TURNSTILE_SITE_KEY: "kunci-situs" });
    assert.match(html, /data-turnstile/);
    assert.match(tombolDaftar(html), /disabled=""/);
    assert.match(html, /aria-live="polite"/);
  });

  it("judul di samping maskot berupa teks, bukan gambar 'Nah terakhir'", () => {
    const html = render(DAFTAR);
    assert.match(html, />Yuk, mulai belajar!<\/p>/);
    assert.doesNotMatch(html, /daftar-nah-terakhir|Nah terakhir/);
  });

  it("Google paling atas, sebelum form email", () => {
    const html = render(DAFTAR);
    assert.ok(html.indexOf("Daftar dengan Google") < html.indexOf("<form"));
    assert.ok(html.indexOf("atau daftar pakai email") < html.indexOf('id="daftar-email"'));
  });

  it("skrip Turnstile hanya dimuat komponen yang dipakai halaman daftar", () => {
    const baca = (b: string) => readFileSync(b, "utf8");
    assert.match(baca("components/auth/Turnstile.tsx"), /challenges\.cloudflare\.com\/turnstile/);
    assert.match(baca("app/(auth)/daftar/page.tsx"), /captchaToken/);
    for (const b of ["app/layout.tsx", "app/(auth)/login/page.tsx"]) assert.doesNotMatch(baca(b), /Turnstile|challenges\.cloudflare/, b);
  });

  it("Cek emailmu: alamat, folder spam, kirim ulang berjeda, ganti email; tidak terkesan galat", () => {
    const html = render("./components/auth/CekEmail.tsx", { email: "sari@contoh.id", terkirim: true });
    assert.match(html, /Cek emailmu/);
    assert.match(html, /sari@contoh\.id/);
    assert.match(html, /spam/);
    assert.match(html, /<button[^>]*disabled=""[^>]*>Kirim ulang email \(60 dtk\)<\/button>/);
    assert.match(html, /Salah email\? Daftar ulang/);
    assert.doesNotMatch(html, /text-danger|role="alert"/);
    const gagal = render("./components/auth/CekEmail.tsx", { email: "sari@contoh.id", terkirim: false });
    assert.match(gagal, /belum terkirim/);
    assert.match(gagal, />Kirim ulang email<\/button>/);
  });

  it("banner latihan: ajakan verifikasi dengan tombol kirim", () => {
    const html = render("./components/latihan/BannerVerifikasi.tsx");
    assert.match(html, /Verifikasi emailmu/);
    assert.match(html, />Kirim email verifikasi<\/button>/);
  });

  it("login memakai pesan khusus dan halaman verifikasi hanya mengonfirmasi saat saklar nyala", () => {
    const baca = (b: string) => readFileSync(b, "utf8");
    assert.match(baca("app/(auth)/login/page.tsx"), /email_belum_terverifikasi[\s\S]*<BelumTerverifikasi/);
    assert.match(baca("app/(auth)/verifikasi/page.tsx"), /verifikasiEmailAktif\(\)/);
    const html = render("./app/(auth)/verifikasi/KonfirmasiEmail.tsx", { token: "a".repeat(64), lanjut: null });
    assert.match(html, />Verifikasi emailku<\/button>/);
  });

  it(".env.example memuat env baru tanpa nilai", () => {
    const isi = readFileSync(".env.example", "utf8");
    for (const n of ["NEXT_PUBLIC_TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY", "VERIFIKASI_EMAIL_AKTIF"]) {
      assert.match(isi, new RegExp(`^${n}=\\r?$`, "m"));
    }
  });
});
