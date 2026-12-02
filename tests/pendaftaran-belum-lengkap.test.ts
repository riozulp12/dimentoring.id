/**
 * Tab "Belum Lengkap" (Admin): akun di users tanpa satu pun baris user_roles.
 * Supabase TIRUAN — anti-join PostgREST ditiru dengan kolom `user_roles` pada
 * baris users; sintaks aslinya hanya bisa dibuktikan terhadap database asli.
 */
import "./helpers/envSupabaseUji";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { before, beforeEach, describe, it } from "node:test";
import { NextRequest } from "next/server";
import { buatFakeSupabase, type Db, type Row } from "./_fakeSupabase";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { nomorWa, tautanWa, waktuLalu, waktuWib, type PendaftarTertahan } from "@/lib/shared/pendaftaranBelumLengkap";

const KOSONG = "Tidak ada pendaftaran yang tertahan. Semua pendaftar sudah punya peran.";

let GET: typeof import("@/app/api/admin/pendaftaran-belum-lengkap/route").GET;
let db: Db;
let fake: ReturnType<typeof buatFakeSupabase>;
let kueri: { tabel: string; kolom: string }[];

before(async () => {
  const { supabaseServer } = await import("@/lib/supabase/server");
  (await import("./helpers/sesiUji")).izinkanSesiUji(supabaseServer);
  Object.assign(supabaseServer as unknown as Record<string, unknown>, {
    from: (tabel: string) => {
      const q = fake.from(tabel);
      const asli = q.select.bind(q);
      q.select = (kolom?: string, opsi?: { count?: string }) => {
        kueri.push({ tabel, kolom: kolom ?? "*" });
        return asli(kolom, opsi);
      };
      return q;
    },
  });
  ({ GET } = await import("@/app/api/admin/pendaftaran-belum-lengkap/route"));
});

let urutan = 0;
const akun = (email: string, lain: Row = {}): Row => ({
  id: `u-${++urutan}`,
  nama: "Nama " + email.split("@")[0],
  email,
  no_wa: null,
  password_hash: "RAHASIA-HASH",
  kode_referral: "KODE-RAHASIA",
  utm_source: null,
  permintaan_hapus_akun: false,
  created_at: new Date(Date.now() - urutan * 60_000).toISOString(),
  ...lain,
});

beforeEach(() => {
  urutan = 0;
  db = { users: [] };
  fake = buatFakeSupabase(db);
  kueri = [];
});

async function panggil(role: "admin" | "student" | "mentor" | "unassigned" | null = "admin") {
  const headers: Record<string, string> = role ? { cookie: `${SESSION_COOKIE_NAME}=${createSessionToken({ userId: "u-sesi", role })}` } : {};
  const res = await GET(new NextRequest("http://localhost/api/admin/pendaftaran-belum-lengkap", { headers }));
  return { status: res.status, body: await res.json(), cache: res.headers.get("cache-control") };
}
const emails = (items: PendaftarTertahan[]) => items.map((i) => i.email);

describe("jalur data admin", () => {
  it("akun tanpa peran muncul (terbaru di atas); akun dengan peran apa pun tidak", async () => {
    db.users.push(
      akun("lama@contoh.id", { created_at: "2026-11-01T00:00:00.000Z" }),
      akun("siswa@contoh.id", { user_roles: [{ role_type: "student" }] }),
      akun("mentor@contoh.id", { user_roles: [{ role_type: "mentor", status: "pending" }] }),
      akun("admin@contoh.id", { user_roles: [{ role_type: "admin" }] }),
      akun("baru@contoh.id"),
    );
    const r = await panggil();
    assert.equal(r.status, 200);
    assert.deepEqual(emails(r.body.items), ["baru@contoh.id", "lama@contoh.id"]);
    assert.equal(r.body.jumlah, 2);
    assert.equal(r.cache, "no-store");
  });

  it("akun uji ditandai dan tidak dihitung di lencana; permintaan hapus tetap muncul", async () => {
    db.users.push(akun("a@Example.com"), akun("b@contoh.id", { permintaan_hapus_akun: true }));
    const r = await panggil();
    assert.deepEqual(r.body.items.map((i: PendaftarTertahan) => [i.email, i.akunUji, i.mintaHapus]), [
      ["a@Example.com", true, false],
      ["b@contoh.id", false, true],
    ]);
    assert.equal(r.body.jumlah, 1);
  });

  it("maksimal 200 akun asli; akun uji tidak merebut jatah; lencana menghitung semuanya", async () => {
    for (let i = 0; i < 30; i++) db.users.push(akun(`uji${i}@example.com`));
    for (let i = 0; i < 205; i++) db.users.push(akun(`orang${i}@contoh.id`));
    const r = await panggil();
    assert.equal(r.body.items.filter((i: PendaftarTertahan) => !i.akunUji).length, 200);
    assert.equal(r.body.jumlah, 205);
  });

  it("selain Admin ditolak di server tanpa menyentuh database", async () => {
    db.users.push(akun("x@contoh.id"));
    for (const [role, status] of [[null, 401], ["student", 403], ["mentor", 403], ["unassigned", 403]] as const) {
      const r = await panggil(role);
      assert.equal(r.status, status, String(role));
      assert.equal(r.body.items, undefined);
    }
    assert.deepEqual(kueri, []);
  });

  it("muatan hanya berisi kolom yang ditampilkan", async () => {
    db.users.push(akun("x@contoh.id", { no_wa: "081234567890", utm_source: "tiktok" }));
    const r = await panggil();
    assert.deepEqual(Object.keys(r.body.items[0]).sort(), [
      "akunUji", "dibuatTeks", "email", "lalu", "mintaHapus", "nama", "sumber", "tautanWa",
    ]);
    assert.doesNotMatch(JSON.stringify(r.body), /RAHASIA|password|u-1/);
    assert.equal(r.body.items[0].sumber, "tiktok");
    for (const k of kueri) {
      assert.equal(k.tabel, "users");
      assert.doesNotMatch(k.kolom, /password|\*/);
      assert.match(k.kolom, /user_roles!user_roles_user_id_fkey\(\)/);
    }
  });

  it("galat database: pesan ramah tanpa rincian", async () => {
    fake.gagal.add("users");
    const r = await panggil();
    assert.equal(r.status, 500);
    assert.equal(r.body.success, false);
    assert.doesNotMatch(r.body.error, /tiruan/);
  });
});

describe("nomor WhatsApp & waktu", () => {
  it("dinormalisasi ke 62…", () => {
    for (const n of ["081234567890", "+62 812-3456-7890", "6281234567890", "81234567890", "62081234567890"]) {
      assert.equal(nomorWa(n), "6281234567890", n);
    }
    for (const n of [null, "", "abc", "12345", "0211234567"]) assert.equal(nomorWa(n), null, String(n));
  });

  it("pesan ramah ter-encode, tanpa data lain; tanpa nama tetap wajar", () => {
    const t = tautanWa("081234567890", "Ani & Budi #1")!;
    assert.ok(t.startsWith("https://wa.me/6281234567890?text="));
    assert.doesNotMatch(t.split("?text=")[1], /[ &#]/);
    assert.equal(
      new URL(t).searchParams.get("text"),
      "Halo Ani & Budi #1, kami lihat pendaftaran kamu di Dimentoring belum selesai. Ada yang bisa kami bantu?",
    );
    assert.match(new URL(tautanWa("081234567890", null)!).searchParams.get("text")!, /^Halo, kami lihat/);
    assert.equal(tautanWa(null, "Ani"), null);
  });

  it("waktu WIB dan jarak waktu", () => {
    assert.equal(waktuWib("2026-11-30T17:05:00Z"), "1 Des 2026, 00.05 WIB");
    const kini = new Date("2026-12-01T12:00:00Z");
    assert.equal(waktuLalu("2026-12-01T11:30:00Z", kini), "kurang dari 1 jam lalu");
    assert.equal(waktuLalu("2026-12-01T07:00:00Z", kini), "5 jam lalu");
    assert.equal(waktuLalu("2026-11-29T11:00:00Z", kini), "2 hari lalu");
  });
});

/** react-dom/server menolak kondisi "react-server" runner tes: render di proses terpisah. */
function render(berkas: string, props: unknown): string {
  const kode = `
    (await import("node:module")).default._extensions[".css"] = () => {};
    const React = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const R = await import("next/dist/shared/lib/app-router-context.shared-runtime.js");
    const konteks = (R.default ?? R).AppRouterContext;
    const mod = await import(process.argv[1]);
    const K = typeof mod.default === "function" ? mod.default : mod.default.default;
    process.stdout.write(renderToStaticMarkup(
      React.createElement(konteks.Provider, { value: {} }, React.createElement(K, JSON.parse(process.argv[2])))));
  `;
  return execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", kode, berkas, JSON.stringify(props)], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: { ...process.env, NODE_OPTIONS: "" },
  });
}

const item = (lain: Partial<PendaftarTertahan> = {}): PendaftarTertahan => ({
  nama: "Ani",
  email: "ani@contoh.id",
  dibuatTeks: "1 Des 2026, 00.05 WIB",
  lalu: "5 jam lalu",
  sumber: null,
  tautanWa: null,
  mintaHapus: false,
  akunUji: false,
  ...lain,
});
const daftar = (props: Record<string, unknown>) =>
  render("./components/admin/DaftarBelumLengkap.tsx", { memuat: false, tampilUji: false, ...props });

describe("tampilan", () => {
  it("dengan nomor: tombol WhatsApp; tanpa nomor: keterangan + salin email; tanpa nama; lencana hapus; sumber", () => {
    const html = daftar({
      data: {
        ok: true,
        jumlah: 2,
        items: [
          item({ tautanWa: "https://wa.me/6281234567890?text=Halo", sumber: "tiktok" }),
          item({ nama: null, email: "tanpa@contoh.id", mintaHapus: true }),
        ],
      },
    });
    const [pertama, kedua] = html.split("<li").slice(1);
    assert.match(pertama, /href="https:\/\/wa\.me\/6281234567890\?text=Halo"/);
    assert.match(pertama, /rel="noopener noreferrer"/);
    assert.match(pertama, /Hubungi via WhatsApp/);
    assert.match(pertama, /1 Des 2026, 00\.05 WIB/);
    assert.match(pertama, /5 jam lalu/);
    assert.match(pertama, /tiktok/);
    assert.doesNotMatch(pertama, /Salin email|Minta hapus akun/);
    assert.match(kedua, /Tanpa nama/);
    assert.match(kedua, /Tanpa nomor WA/);
    assert.match(kedua, /Salin email/);
    assert.match(kedua, /Minta hapus akun/);
    assert.doesNotMatch(kedua, /wa\.me/);
    assert.doesNotMatch(html, /<table/);
  });

  it("akun uji tersembunyi bawaan dan muncul saat saklar nyala", () => {
    const data = { ok: true, jumlah: 1, items: [item(), item({ email: "uji@example.com", akunUji: true })] };
    const mati = daftar({ data });
    assert.doesNotMatch(mati, /uji@example\.com/);
    assert.match(mati, /Tampilkan akun uji/);
    assert.doesNotMatch(mati, /checked=""/);
    const nyala = daftar({ data, tampilUji: true });
    assert.match(nyala, /uji@example\.com/);
    assert.match(nyala, /checked=""/);
  });

  it("kosong (termasuk bila isinya hanya akun uji yang tersembunyi)", () => {
    assert.ok(daftar({ data: { ok: true, jumlah: 0, items: [] } }).includes(KOSONG));
    const hanyaUji = daftar({ data: { ok: true, jumlah: 0, items: [item({ akunUji: true })] } });
    assert.ok(hanyaUji.includes(KOSONG));
    assert.match(hanyaUji, /Tampilkan akun uji/);
  });

  it("galat: pesan ramah + tombol coba lagi, bukan keadaan kosong", () => {
    const html = daftar({ data: { ok: false } });
    assert.match(html, /role="alert"/);
    assert.match(html, /Coba lagi/);
    assert.ok(!html.includes(KOSONG));
  });

  it("tab 'Belum Lengkap' di Manajemen Siswa membawa lencana jumlah", () => {
    const klien = (belumLengkap: unknown) => render("./components/admin/ManajemenSiswaClient.tsx", { initialSiswa: [], belumLengkap });
    assert.match(klien({ ok: true, jumlah: 7, items: [] }), /Belum Lengkap<span[^>]*>7<\/span>/);
    assert.match(klien({ ok: false }), /Belum Lengkap<\/button>/);
  });
});
