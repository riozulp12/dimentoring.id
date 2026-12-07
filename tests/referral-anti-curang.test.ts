/**
 * Anti akun ganda referral, tinjauan Admin, dan penarikan poin saat refund.
 * Bagian aplikasi memakai Supabase TIRUAN; bagian SQL berjalan di PGlite (PGLITE_DIR).
 *
 * Jalankan: PGLITE_DIR=<folder> npm test
 */
import "./helpers/envSupabaseUji";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, it } from "node:test";
import { NextRequest } from "next/server";
import { buatFakeSupabase, type Db } from "./_fakeSupabase";
import { ADA_PGLITE, buatDbSkema, jalankanPatch, type Pg } from "./helpers/pgliteSkema";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth/session";

const BERKAS = "db/add_referral_anti_curang";
const PERANGKAT_A = "11111111-1111-4111-8111-111111111111";
const PERANGKAT_B = "22222222-2222-4222-8222-222222222222";

let db: Db;
let fake: ReturnType<typeof buatFakeSupabase>;
let tautan: typeof import("@/app/r/[kode]/route").GET;
let register: typeof import("@/app/api/auth/register/route").POST;
let tinjau: typeof import("@/app/api/admin/referral-tinjauan/route").PATCH;

before(async () => {
  const { supabaseServer } = await import("@/lib/supabase/server");
  (await import("./helpers/sesiUji")).izinkanSesiUji(supabaseServer);
  Object.assign(supabaseServer as unknown as Record<string, unknown>, {
    from: (t: string) => fake.from(t),
    rpc: (n: string, a: Record<string, unknown>) => fake.rpc(n, a),
  });
  tautan = (await import("@/app/r/[kode]/route")).GET;
  register = (await import("@/app/api/auth/register/route")).POST;
  tinjau = (await import("@/app/api/admin/referral-tinjauan/route")).PATCH;
});

beforeEach(() => {
  db = {
    users: [{ id: "u-ajak", email: "ajak@contoh.id", kode_referral: "RIO09XYZ", referral_click_count: 0 }],
    user_roles: [],
    gamifikasi_profiles: [],
    referrals: [],
    notifikasi: [],
    user_devices: [],
    user_login_ips: [],
  };
  fake = buatFakeSupabase(db);
  fake.rpcHandlers.latihan_batas_laju = () => ({ data: true, error: null });
  // Fungsi SQL aslinya diuji di bagian "patch SQL".
  fake.rpcHandlers.kabari_poin_referral = (a) => {
    db.notifikasi.push({ user_id: a.p_user_id, pesan: a.p_pesan });
    return { data: null, error: null };
  };
});

const kunjungi = (cookie?: string) =>
  tautan(new NextRequest("http://localhost/r/RIO09XYZ", { headers: cookie ? { cookie } : {} }), {
    params: Promise.resolve({ kode: "RIO09XYZ" }),
  });

async function daftar(email: string, perangkat: string, ip = "10.0.0.9") {
  return register(
    new NextRequest("http://localhost/api/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: `dm_dev=${perangkat}`, "x-real-ip": ip },
      body: JSON.stringify({ namaLengkap: "Budi Baru", email, password: "sandi-panjang-123", kodeReferral: "RIO09XYZ" }),
    }),
  );
}

describe("ID perangkat", () => {
  it("/r/[kode] membuat cookie dm_dev bila belum ada, dan tidak menimpa yang ada", async () => {
    const c = (await kunjungi()).cookies.get("dm_dev");
    assert.match(c?.value ?? "", /^[0-9a-f-]{36}$/);
    assert.deepEqual(
      [c?.httpOnly, c?.sameSite, c?.path, c?.maxAge],
      [true, "lax", "/", 365 * 24 * 60 * 60],
    );
    assert.equal((await kunjungi(`dm_dev=${PERANGKAT_A}`)).cookies.get("dm_dev"), undefined);
  });

  it("pengajak yang sedang login membuka tautannya sendiri: perangkatnya tercatat", async () => {
    const sesi = createSessionToken({ userId: "u-ajak", role: "student" });
    await kunjungi(`dm_dev=${PERANGKAT_A}; ${SESSION_COOKIE_NAME}=${sesi}`);
    assert.deepEqual(db.user_devices.map((d) => d.user_id), ["u-ajak"]);
  });

  it("daftar akun baru di perangkat pengajak: tidak_valid, pengajak saja diberi tahu; tidak ada nilai mentah", async () => {
    const sesi = createSessionToken({ userId: "u-ajak", role: "student" });
    await kunjungi(`dm_dev=${PERANGKAT_A}; ${SESSION_COOKIE_NAME}=${sesi}`);
    const res = await daftar("satu@contoh.id", PERANGKAT_A);
    assert.equal(res.status, 201);
    assert.equal((await res.json()).warnings, undefined);
    assert.equal(db.referrals[0].status, "tidak_valid");
    assert.match(String(db.referrals[0].alasan_tinjau), /perangkat/);
    assert.deepEqual(
      db.notifikasi.map((n) => [n.user_id, n.pesan]),
      [["u-ajak", "Pendaftaran dengan kodemu tidak dihitung karena memakai perangkat yang sama dengan akunmu."]],
    );
    const isi = JSON.stringify(db);
    assert.ok(!isi.includes(PERANGKAT_A) && !isi.includes("10.0.0.9"));
  });

  it("perangkat berbeda, jaringan sama: referral biasa; jejak pendaftar tersimpan sebagai hash", async () => {
    db.user_devices.push({ user_id: "u-ajak", device_hash: "hash-lain" });
    await daftar("dua@contoh.id", PERANGKAT_B);
    const r = db.referrals[0];
    assert.equal(r.status, "terdaftar");
    assert.match(String(r.referee_device_hash), /^[0-9a-f]{64}$/);
    assert.match(String(r.referee_ip_hash), /^[0-9a-f]{64}$/);
    assert.equal(db.notifikasi.length, 0);
    assert.equal(db.user_login_ips.length, 1);
    assert.equal(db.user_devices.filter((d) => d.device_hash === r.referee_device_hash).length, 1);
  });
});

describe("endpoint tinjauan Admin", () => {
  const panggil = (role: "admin" | "student", body: unknown) =>
    tinjau(
      new NextRequest("http://localhost/api/admin/referral-tinjauan", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          cookie: `${SESSION_COOKIE_NAME}=${createSessionToken({ userId: "u-adm", role })}`,
        },
        body: JSON.stringify(body),
      }),
    );
  const referralId = "33333333-3333-4333-8333-333333333333";

  it("hanya Admin; keputusan diteruskan ke RPC; yang sudah diputuskan ditolak 409", async () => {
    db.user_roles.push({ user_id: "u-adm", role_type: "admin", status: "active" });
    assert.equal((await panggil("student", { referralId, keputusan: "setujui" })).status, 403);
    assert.equal((await panggil("admin", { referralId, keputusan: "hapus" })).status, 400);
    assert.equal(fake.rpcLog.length, 0);

    fake.rpcHandlers.putuskan_tinjauan_referral = () => ({ data: { status: "ok" }, error: null });
    assert.equal((await panggil("admin", { referralId, keputusan: "tolak" })).status, 200);
    assert.deepEqual(fake.rpcLog.at(-1)?.args, { p_referral_id: referralId, p_keputusan: "tolak" });

    fake.rpcHandlers.putuskan_tinjauan_referral = () => ({ data: { status: "sudah_diputuskan" }, error: null });
    assert.equal((await panggil("admin", { referralId, keputusan: "setujui" })).status, 409);
  });
});

describe("unduh data tidak memuat jejak perangkat orang lain", () => {
  it("kolom referrals dipilih satu per satu", () => {
    const route = readFileSync("app/api/pengaturan/unduh-data/route.ts", "utf8");
    assert.doesNotMatch(route, /from\("referrals"\)\.select\("\*"\)/);
    assert.doesNotMatch(route, /device_hash|ip_hash|alasan_tinjau/);
  });
});

describe("patch SQL", { skip: ADA_PGLITE ? false : "PGLITE_DIR belum diisi" }, () => {
  let pg: Pg;
  const baris = async <T = Record<string, unknown>>(sql: string, p?: unknown[]) => (await pg.query<T>(sql, p)).rows;
  const satu = async <T = Record<string, unknown>>(sql: string, p?: unknown[]) => (await baris<T>(sql, p))[0];
  const id = async (sql: string, p?: unknown[]) => (await satu<{ id: string }>(sql, p)).id;
  const rpc = async (sql: string, p: unknown[]) => (await satu<{ h: Record<string, unknown> }>(`SELECT ${sql} AS h`, p)).h;
  let urut = 0;
  const pengguna = (nama?: string, hp?: string) =>
    id("INSERT INTO users (nama, email, no_wa) VALUES ($1, $2, $3) RETURNING id", [
      nama ?? `Orang ${++urut}`,
      `u${++urut}@contoh.id`,
      hp ?? null,
    ]);
  const saldo = async (u: string) =>
    (await satu<{ total_poin: number }>("SELECT total_poin FROM gamifikasi_profiles WHERE user_id = $1", [u]))?.total_poin ?? 0;
  const setSaldo = (u: string, n: number) => pg.query("UPDATE gamifikasi_profiles SET total_poin = $2 WHERE user_id = $1", [u, n]);
  const pesan = async (u: string) =>
    (await baris<{ pesan: string }>("SELECT pesan FROM notifikasi WHERE user_id = $1 ORDER BY created_at", [u])).map((n) => n.pesan);
  const rewards = (ref: string) =>
    baris<{ penerima: string; status: string; sisa: number }>(
      "SELECT penerima, status_pencairan::text AS status, poin_tak_tertarik AS sisa FROM referral_rewards WHERE referral_id = $1 ORDER BY penerima DESC",
      [ref],
    );
  let kelas: string;

  /** Referral siswa + pembayaran kelas Rp600.000 lunas (poin: pengajak 300, diajak 120). */
  async function siapkan(opsi: { pemberi?: string; nama?: [string, string]; hp?: [string, string]; ip?: string } = {}) {
    const pemberi = opsi.pemberi ?? (await pengguna(opsi.nama?.[0], opsi.hp?.[0]));
    const diajak = await pengguna(opsi.nama?.[1], opsi.hp?.[1]);
    const ref = await id(
      "INSERT INTO referrals (referrer_id, referee_id, kode_referral, referee_ip_hash) VALUES ($1, $2, 'X', $3) RETURNING id",
      [pemberi, diajak, opsi.ip ?? null],
    );
    const bayar = await id(
      "INSERT INTO payments (user_id, item_type, item_id, jumlah_sebelum_diskon, jumlah, status, tanggal_lunas) VALUES ($1, 'kelas', $2, 600000, 600000, 'berhasil', now()) RETURNING id",
      [diajak, kelas],
    );
    return { pemberi, diajak, ref, bayar };
  }
  const refund = async (bayar: string) => {
    await pg.query("UPDATE payments SET status = 'refunded' WHERE id = $1", [bayar]);
    return rpc("tarik_poin_refund($1)", [bayar]);
  };

  before(async () => {
    pg = await buatDbSkema();
    const dariSkema = await satu(
      "SELECT (SELECT count(*)::int FROM pg_proc WHERE proname IN ('kabari_poin_referral', 'konversi_referral', 'putuskan_tinjauan_referral', 'tarik_poin_refund')) AS f, (SELECT count(*)::int FROM information_schema.columns WHERE table_schema = 'public' AND column_name IN ('referee_device_hash', 'referee_ip_hash', 'ditandai_tinjau', 'alasan_tinjau', 'payment_id', 'poin_tak_tertarik', 'device_hash', 'ip_hash') AND table_name IN ('referrals', 'referral_rewards', 'user_devices', 'user_login_ips')) AS k, (SELECT count(*)::int FROM pg_constraint WHERE conname = 'gamifikasi_profiles_poin_tidak_minus') AS c",
    );
    assert.deepEqual([dariSkema.f, dariSkema.k, dariSkema.c], [4, 8, 1], "db/schema.sql tidak memuat hasil akhir patch");
    // schema.sql sudah memuat hasil akhir: batalkan dulu supaya patch diuji dari keadaan lama.
    await jalankanPatch(pg, `${BERKAS}_rollback.sql`);
    await jalankanPatch(pg, `${BERKAS}.sql`);
    await jalankanPatch(pg, `${BERKAS}.sql`); // idempoten
    await pg.exec(readFileSync(`${BERKAS}_verify.sql`, "utf8"));
    kelas = await id(
      "INSERT INTO kelas (nama, program_kategori, tingkat_kelas, harga, kapasitas) VALUES ('Kelas SNBT', (SELECT enum_first(NULL::kelas_program)), 'kelas_12', 600000, 10) RETURNING id",
    );
  });
  after(async () => pg?.close());

  it("data berbeda: poin langsung cair, tanpa tanda tinjauan", async () => {
    const s = await siapkan({ hp: ["6281100000001", "6281100000002"], ip: "ip-lain" });
    assert.equal((await rpc("konversi_referral($1)", [s.bayar])).status, "dikonversi");
    assert.deepEqual([await saldo(s.pemberi), await saldo(s.diajak)], [300, 120]);
    assert.equal((await satu("SELECT ditandai_tinjau AS t FROM referrals WHERE id = $1", [s.ref])).t, false);
    assert.equal((await satu("SELECT count(*)::int AS n FROM referral_rewards WHERE payment_id = $1", [s.bayar])).n, 2);
  });

  it("nama sama: ditahan; setujui memberi poin sekali saja", async () => {
    const s = await siapkan({ nama: ["Siti  Aminah ", "siti aminah"] });
    assert.equal((await rpc("konversi_referral($1)", [s.bayar])).status, "ditahan");
    assert.equal((await rpc("konversi_referral($1)", [s.bayar])).status, "tidak_ada");
    assert.deepEqual([await saldo(s.pemberi), await saldo(s.diajak)], [0, 0]);
    assert.deepEqual((await rewards(s.ref)).map((r) => r.status), ["ditahan", "ditahan"]);
    const r = await satu("SELECT ditandai_tinjau AS t, alasan_tinjau AS a FROM referrals WHERE id = $1", [s.ref]);
    assert.deepEqual([r.t, r.a], [true, "nama sama"]);

    assert.equal((await rpc("putuskan_tinjauan_referral($1, 'setujui')", [s.ref])).status, "ok");
    assert.equal((await rpc("putuskan_tinjauan_referral($1, 'setujui')", [s.ref])).status, "sudah_diputuskan");
    assert.equal((await rpc("putuskan_tinjauan_referral($1, 'tolak')", [s.ref])).status, "sudah_diputuskan");
    assert.deepEqual([await saldo(s.pemberi), await saldo(s.diajak)], [300, 120]);
    for (const u of [s.pemberi, s.diajak]) {
      assert.deepEqual(await pesan(u), [
        "Poin referral kamu sedang kami periksa. Biasanya selesai dalam beberapa hari.",
        "Poin referral kamu sudah aktif.",
      ]);
    }
  });

  it("nomor HP sama (beda penulisan): ditahan; tolak tidak memberi poin", async () => {
    const s = await siapkan({ hp: ["081234567890", "+62 812-3456-7890"] });
    assert.equal((await rpc("konversi_referral($1)", [s.bayar])).status, "ditahan");
    assert.equal((await rpc("putuskan_tinjauan_referral($1, 'tolak')", [s.ref])).status, "ok");
    assert.equal((await rpc("putuskan_tinjauan_referral($1, 'setujui')", [s.ref])).status, "sudah_diputuskan");
    assert.deepEqual([await saldo(s.pemberi), await saldo(s.diajak)], [0, 0]);
    assert.deepEqual(await rewards(s.ref), []);
    assert.equal((await satu("SELECT status::text AS s FROM referrals WHERE id = $1", [s.ref])).s, "tidak_valid");
    assert.equal((await pesan(s.diajak)).at(-1), "Poin referral ini tidak bisa kami berikan.");
  });

  it("awalan 0, +62, dan 620 dianggap nomor yang sama", async () => {
    for (const hp of [["08123456789", "+62 812-3456-789"], ["081277778888", "+62 0812 7777 8888"]] as [string, string][]) {
      const s = await siapkan({ hp });
      assert.equal((await rpc("konversi_referral($1)", [s.bayar])).status, "ditahan", hp[1]);
      assert.equal((await satu("SELECT alasan_tinjau AS a FROM referrals WHERE id = $1", [s.ref])).a, "nomor HP sama");
    }
  });

  it("jaringan sama saja: tidak digagalkan, hanya ditahan untuk ditinjau", async () => {
    const pemberi = await pengguna();
    await pg.query("INSERT INTO user_login_ips (user_id, ip_hash) VALUES ($1, 'ip-sama')", [pemberi]);
    const s = await siapkan({ pemberi, ip: "ip-sama" });
    assert.equal((await rpc("konversi_referral($1)", [s.bayar])).status, "ditahan");
    assert.equal((await satu("SELECT status::text AS s FROM referrals WHERE id = $1", [s.ref])).s, "terkonversi");
  });

  it("refund saat saldo cukup: kedua pihak berkurang tepat, sekali saja", async () => {
    const s = await siapkan();
    await rpc("konversi_referral($1)", [s.bayar]);
    await setSaldo(s.pemberi, 800);
    await pg.query("UPDATE gamifikasi_profiles SET level = 'Rising Star' WHERE user_id = $1", [s.pemberi]);
    assert.equal((await rpc("tarik_poin_refund($1)", [s.bayar])).status, "bukan_refund");
    assert.equal((await refund(s.bayar)).status, "ok");
    assert.equal((await rpc("tarik_poin_refund($1)", [s.bayar])).status, "tidak_ada");
    assert.deepEqual([await saldo(s.pemberi), await saldo(s.diajak)], [500, 0]);
    assert.deepEqual(await rewards(s.ref), [
      { penerima: "referrer", status: "ditarik", sisa: 0 },
      { penerima: "referee", status: "ditarik", sisa: 0 },
    ]);
    assert.deepEqual(await pesan(s.pemberi), [
      "Pembelian Kelas SNBT dikembalikan, jadi poin referral dari pembelian itu ikut ditarik.",
    ]);
  });

  it("poin sudah dipakai: saldo 0 bukan minus, selisih dicatat, level dihitung ulang", async () => {
    const s = await siapkan();
    await rpc("konversi_referral($1)", [s.bayar]);
    await setSaldo(s.pemberi, 100);
    await pg.query("UPDATE gamifikasi_profiles SET level = 'Rising Star' WHERE user_id = $1", [s.pemberi]);
    await refund(s.bayar);
    assert.equal(await saldo(s.pemberi), 0);
    assert.equal((await rewards(s.ref))[0].sisa, 200);
    assert.equal((await satu("SELECT level AS l FROM gamifikasi_profiles WHERE user_id = $1", [s.pemberi])).l, "Rookie Referrer");
    assert.deepEqual(await pesan(s.pemberi), [
      "Pembelian Kelas SNBT dikembalikan, jadi poin referral dari pembelian itu ikut ditarik. Sebagian poinnya sudah kamu pakai, jadi yang ditarik hanya sisa poin yang ada. Saldo poinmu sekarang 0.",
    ]);
  });

  it("dua refund serentak untuk pengajak yang sama: saldo >= 0 dan selisihnya pas", async () => {
    const pemberi = await pengguna();
    const a = await siapkan({ pemberi });
    const b = await siapkan({ pemberi });
    await rpc("konversi_referral($1)", [a.bayar]);
    await rpc("konversi_referral($1)", [b.bayar]);
    await setSaldo(pemberi, 400);
    await pg.query("UPDATE payments SET status = 'refunded' WHERE id IN ($1, $2)", [a.bayar, b.bayar]);
    await Promise.all([a, b].map((x) => rpc("tarik_poin_refund($1)", [x.bayar])));
    assert.equal(await saldo(pemberi), 0);
    assert.equal((await rewards(a.ref))[0].sisa + (await rewards(b.ref))[0].sisa, 200);
  });

  it("refund saat poin masih ditahan: dibatalkan tanpa mengurangi saldo, tidak bisa disetujui", async () => {
    const s = await siapkan({ nama: ["Andi", "Andi"] });
    await rpc("konversi_referral($1)", [s.bayar]);
    await pg.query("INSERT INTO gamifikasi_profiles (user_id, total_poin) VALUES ($1, 50)", [s.pemberi]);
    await pg.query("UPDATE payments SET status = 'refunded' WHERE id = $1", [s.bayar]);
    assert.equal((await rpc("putuskan_tinjauan_referral($1, 'setujui')", [s.ref])).status, "sudah_dikembalikan");
    await rpc("tarik_poin_refund($1)", [s.bayar]);
    assert.equal((await rpc("putuskan_tinjauan_referral($1, 'setujui')", [s.ref])).status, "sudah_diputuskan");
    assert.equal(await saldo(s.pemberi), 50);
    assert.deepEqual((await rewards(s.ref)).map((r) => [r.status, r.sisa]), [["ditarik", 0], ["ditarik", 0]]);
  });

  it("database menolak saldo minus; fungsi hanya untuk service_role; RLS aktif", async () => {
    const u = await pengguna();
    await assert.rejects(pg.query("INSERT INTO gamifikasi_profiles (user_id, total_poin) VALUES ($1, -1)", [u]));
    const hak = await baris(
      "SELECT has_function_privilege('anon', oid, 'EXECUTE') AS anon, has_function_privilege('service_role', oid, 'EXECUTE') AS svc FROM pg_proc WHERE proname IN ('tarik_poin_refund', 'putuskan_tinjauan_referral', 'konversi_referral', 'kabari_poin_referral')",
    );
    assert.deepEqual(hak, Array(4).fill({ anon: false, svc: true }));
    const rls = await baris("SELECT relrowsecurity AS r FROM pg_class WHERE relname IN ('user_devices', 'user_login_ips')");
    assert.deepEqual(rls, [{ r: true }, { r: true }]);
  });

  it("reward lama diberi payment_id saat patch dipasang; saldo minus lama membuat CHECK dilewati", async () => {
    const s = await siapkan();
    await rpc("konversi_referral($1)", [s.bayar]);
    await pg.query("UPDATE referral_rewards SET payment_id = NULL WHERE referral_id = $1", [s.ref]);
    await pg.exec("ALTER TABLE gamifikasi_profiles DROP CONSTRAINT gamifikasi_profiles_poin_tidak_minus");
    await setSaldo(s.diajak, -5);
    await jalankanPatch(pg, `${BERKAS}.sql`);
    assert.equal((await satu("SELECT count(*)::int AS n FROM referral_rewards WHERE payment_id = $1", [s.bayar])).n, 2);
    assert.equal((await satu("SELECT count(*)::int AS n FROM pg_constraint WHERE conname = 'gamifikasi_profiles_poin_tidak_minus'")).n, 0);
    await setSaldo(s.diajak, 0);
    await jalankanPatch(pg, `${BERKAS}.sql`);
  });

  it("rollback ditolak bila ada reward ditarik atau data perangkat", async () => {
    await assert.rejects(jalankanPatch(pg, `${BERKAS}_rollback.sql`), /Rollback ditolak/);
    await pg.exec("DELETE FROM referral_rewards");
    await pg.query("INSERT INTO user_devices (user_id, device_hash) VALUES ($1, 'h')", [await pengguna()]);
    await assert.rejects(jalankanPatch(pg, `${BERKAS}_rollback.sql`), /Rollback ditolak: .*user_devices/);
  });
});
