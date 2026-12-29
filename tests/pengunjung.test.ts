/**
 * Pengunjung unik harian: sidik, sinyal klien, rute, tampilan admin, teks
 * privasi, dan patch SQL (PGlite).
 *
 * Jalankan: npm test
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { before, beforeEach, describe, it } from "node:test";
import { NextRequest } from "next/server";
import { hariDalamBulan, pilihBulan } from "@/lib/admin/bulanAnalytics";
import { HALAMAN_STAF, halamanStaf, kirimKunjungan } from "@/lib/analytics/kunjungan";
import { KEBIJAKAN_PRIVASI_VERSI } from "@/lib/shared/kebijakan";
import { ADA_PGLITE, buatDbSkema, jalankanPatch } from "./helpers/pgliteSkema";

const baca = (rel: string) => readFileSync(rel, "utf8");

describe("sidik harian", () => {
  it("deterministik dalam sehari, beda antar hari, IP, dan user agent", async () => {
    const { sidikPengunjung: s } = await import("@/lib/analytics/sidikPengunjung");
    const a = s("r", "2026-01-01", "1.2.3.4", "UA");
    assert.match(a, /^[0-9a-f]{64}$/);
    assert.equal(s("r", "2026-01-01", "1.2.3.4", "UA"), a);
    for (const lain of [s("r", "2026-01-02", "1.2.3.4", "UA"), s("r", "2026-01-01", "1.2.3.5", "UA"), s("r", "2026-01-01", "1.2.3.4", "UB")]) {
      assert.notEqual(lain, a);
    }
  });
});

describe("sinyal klien", () => {
  const simpanan = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  };

  it("sekali per sesi; GPC, DNT, dan halaman staf tidak mengirim", () => {
    let n = 0;
    const s = simpanan();
    const kirim = () => void n++;
    kirimKunjungan("/", { globalPrivacyControl: true }, s, kirim);
    kirimKunjungan("/", { doNotTrack: "1" }, s, kirim);
    kirimKunjungan("/kelola-konten", {}, s, kirim);
    assert.equal(n, 0);
    kirimKunjungan("/", {}, s, kirim);
    kirimKunjungan("/program", {}, s, kirim);
    assert.equal(n, 1);
  });

  it("daftar halaman staf mencakup semua folder Admin dan Mentor", () => {
    for (const grup of ["(admin)", "(mentor)"]) {
      for (const f of readdirSync(`app/(protected)/${grup}`)) assert.ok(HALAMAN_STAF.includes(f), f);
    }
    assert.equal(halamanStaf("/dashboard/admin"), true);
    assert.equal(halamanStaf("/dashboard/siswa"), false);
    assert.ok(existsSync("components/analytics/PencatatKunjungan.tsx"));
    assert.match(baca("app/layout.tsx"), /<PencatatKunjungan \/>/);
  });
});

describe("POST /api/analytics/kunjungan", () => {
  let POST: typeof import("@/app/api/analytics/kunjungan/route").POST;
  let cookie: (role: "student" | "admin" | "mentor") => string;
  let tulis: unknown[] = [];
  let log: unknown[] = [];

  before(async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL ||= "http://supabase.test";
    process.env.SUPABASE_SERVICE_ROLE_KEY ||= "kunci-uji";
    process.env.SESSION_SECRET ||= "rahasia-uji";
    const { supabaseServer } = await import("@/lib/supabase/server");
    (supabaseServer as unknown as { from: unknown }).from = () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
    });
    (supabaseServer as unknown as { rpc: unknown }).rpc = async (nama: string, arg: Record<string, unknown>) => {
      tulis.push({ nama, arg });
      return nama === "latihan_batas_laju" ? { data: true, error: null } : { data: null, error: { code: "X", message: "203.0.113.9" } };
    };
    (await import("./helpers/sesiUji")).izinkanSesiUji(supabaseServer);
    const { createSessionToken, SESSION_COOKIE_NAME } = await import("@/lib/auth/session");
    cookie = (role) => `${SESSION_COOKIE_NAME}=${createSessionToken({ userId: `u-${role}`, role })}`;
    POST = (await import("@/app/api/analytics/kunjungan/route")).POST;
  });
  beforeEach(() => {
    tulis = [];
    log = [];
  });

  const AGEN = "Mozilla/5.0 (Android 14) Chrome-uji";
  async function kirim(header: Record<string, string> = {}) {
    const asli = console.error;
    console.error = (...a: unknown[]) => void log.push(a);
    try {
      const res = await POST(
        new NextRequest("http://localhost/api/analytics/kunjungan", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "sec-fetch-site": "same-origin",
            "user-agent": AGEN,
            "x-real-ip": "203.0.113.9",
            ...header,
          },
          body: JSON.stringify({ peran: "siswa" }),
        }),
      );
      assert.equal(res.status, 204);
    } finally {
      console.error = asli;
    }
    return tulis.filter((t) => (t as { nama: string }).nama === "pengunjung_catat") as { arg: Record<string, string> }[];
  }

  it("peran dari server; tidak ada IP atau user agent mentah di database maupun log", async () => {
    const [p] = await kirim();
    assert.equal(p.arg.p_peran, "pengunjung");
    assert.match(p.arg.p_sidik, /^[0-9a-f]{64}$/);
    assert.match(p.arg.p_tanggal, /^\d{4}-\d{2}-\d{2}$/);
    for (const isi of [JSON.stringify(tulis), JSON.stringify(log)]) {
      assert.ok(!isi.includes("203.0.113.9") && !isi.includes("Chrome-uji"), isi);
    }
    assert.equal(log.length, 1);
    tulis = [];
    assert.equal((await kirim({ cookie: cookie("student") }))[0].arg.p_peran, "siswa");
  });

  it("GPC, DNT, bot, prefetch, lintas situs, Admin, dan Mentor tidak dihitung", async () => {
    const tolak: Record<string, string>[] = [
      { "sec-gpc": "1" }, { dnt: "1" }, { "user-agent": "Googlebot/2.1" }, { "user-agent": "" },
      { "sec-purpose": "prefetch;prerender" }, { purpose: "prefetch" }, { "next-router-prefetch": "1" },
      { "sec-fetch-site": "cross-site" }, { cookie: cookie("admin") }, { cookie: cookie("mentor") },
    ];
    for (const h of tolak) assert.equal((await kirim(h)).length, 0, JSON.stringify(h));
    assert.equal(tulis.length, 0);
  });
});

describe("tampilan admin", () => {
  it("bulan: punya data + bulan berjalan, sebelumnya/berikutnya, bawaan bulan berjalan", () => {
    const p = pilihBulan("2026-10", ["2026-09", "2026-10", "2026-12"], "2026-12");
    assert.deepEqual([p.bulan, p.sebelum, p.sesudah], ["2026-10", "2026-09", "2026-12"]);
    assert.equal(pilihBulan("1999-01", [], "2026-12").bulan, "2026-12");
    assert.deepEqual([hariDalamBulan("2028-02").length, hariDalamBulan("2026-12").at(-1)], [29, "2026-12-31"]);
  });

  it("jumlah, rata-rata, filter peran, dan grafik klik harian benar", async () => {
    const { susunPengunjung } = await import("@/lib/admin/pengunjung");
    const { susunHarianKlik } = await import("@/lib/admin/klikMenu");
    const b = (peran: string, unik: number, total: number) => ({
      tanggal: "2026-01-02", peran, pengunjung_unik: unik, total_kunjungan: total,
      kunjungan_1: unik, kunjungan_2: 0, kunjungan_3: 0, kunjungan_4plus: 0,
    });
    const baris = [b("siswa", 1, 2), b("pengunjung", 3, 4)];
    const semua = susunPengunjung(baris, "2026-01", "semua");
    assert.deepEqual([semua.unik, semua.kunjungan, semua.rata, semua.hari.length], [4, 6, "1.50", 31]);
    assert.equal(susunPengunjung(baris, "2026-01", "siswa").kunjungan, 2);
    const klik = susunHarianKlik([{ tanggal: "2026-01-02", menu_key: "nav.home", peran: "siswa", jumlah: 5 }], "2026-01");
    assert.deepEqual(klik[1], { tanggal: "2026-01-02", siswa: 5, pengunjung: 0 });
  });

  it("non-admin ditolak sebelum data dibaca; label jujur tampil", () => {
    const hal = baca("app/(protected)/(admin)/analytics/page.tsx");
    const data = hal.indexOf("await getBulanPengunjung()");
    const awal = hal.indexOf('if (tab === "pengunjung")');
    assert.ok(hal.indexOf('session.role !== "admin"') < awal);
    assert.ok(hal.indexOf('hasRoleAktif(session.userId, "admin")', awal) < data);
    assert.match(baca("components/admin/PengunjungTab.tsx"), /orang yang sama di hari berbeda dihitung lagi \(pengunjung-hari\)\. Tidak menyimpan identitas\./);
  });
});

describe("kebijakan privasi", () => {
  it("halaman dan dokumen sumber memuat hal yang sama; versi naik bersama isinya", () => {
    assert.equal(KEBIJAKAN_PRIVASI_VERSI, "v4");
    for (const kalimat of ["Do Not Track", "Sidik itu berganti tiap hari", "tanpa identitas", "(Gemini)"]) {
      for (const f of ["app/kebijakan/page.tsx", "docs/legal/kebijakan-privasi-v1.md"]) assert.ok(baca(f).includes(kalimat), `${f}: ${kalimat}`);
    }
    assert.match(baca("app/kebijakan/page.tsx"), /dikonfirmasi pemilik; belum ditinjau ahli hukum/);
  });
});

describe("db/pengunjung_harian.sql", { skip: !ADA_PGLITE }, () => {
  it("sebaran, pemisahan hari, pembersihan, hak, dan klik_menu_bersihkan", async () => {
    const db = await buatDbSkema();
    await jalankanPatch(db, "db/pengunjung_harian_rollback.sql");
    await jalankanPatch(db, "db/pengunjung_harian.sql");
    await jalankanPatch(db, "db/pengunjung_harian.sql");
    const sidik = (c: string) => c.repeat(64);
    const hari = (await db.query<{ h: string; k: string }>(
      "SELECT ((now() AT TIME ZONE 'Asia/Jakarta')::date)::text AS h, ((now() AT TIME ZONE 'Asia/Jakarta')::date - 1)::text AS k",
    )).rows[0];
    const catat = (t: string, s: string, p = "pengunjung") => db.query("SELECT pengunjung_catat($1, $2, $3)", [t, s, p]);
    const rekap = async (t: string) =>
      (await db.query<{ a: number[] }>(
        `SELECT ARRAY[pengunjung_unik, total_kunjungan, kunjungan_1, kunjungan_2, kunjungan_3, kunjungan_4plus] AS a
         FROM pengunjung_harian WHERE tanggal = $1 AND peran = 'pengunjung'`, [t],
      )).rows[0]?.a;

    const harapan = [[1, 1, 1, 0, 0, 0], [1, 2, 0, 1, 0, 0], [1, 3, 0, 0, 1, 0], [1, 4, 0, 0, 0, 1], [1, 5, 0, 0, 0, 1]];
    for (const h of harapan) {
      await catat(hari.h, sidik("a"));
      assert.deepEqual(await rekap(hari.h), h);
    }
    await catat(hari.h, sidik("b"));
    assert.deepEqual(await rekap(hari.h), [2, 6, 1, 0, 0, 1]);

    await db.query("INSERT INTO pengunjung_sidik_sementara VALUES ($1::date - 5, $2, 'pengunjung', 1)", [hari.h, sidik("c")]);
    await catat(hari.k, sidik("a"));
    assert.deepEqual(await rekap(hari.k), [1, 1, 1, 0, 0, 0]);
    // Baris harian baru (kemarin) memicu pembersihan; yang hari ini dan kemarin tetap.
    const sisa = async () => (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM pengunjung_sidik_sementara")).rows[0].n;
    assert.equal(await sisa(), 3);
    assert.deepEqual((await db.query("SELECT pengunjung_bersihkan_sementara() AS n")).rows, [{ n: 0 }]);
    assert.deepEqual(await rekap(hari.h), [2, 6, 1, 0, 0, 1]);

    await db.exec("INSERT INTO klik_menu_harian VALUES (current_date - 900, 'nav.faq', 'siswa', 1)");
    assert.deepEqual((await db.query("SELECT klik_menu_bersihkan() AS n")).rows, [{ n: 0 }]);
    assert.equal((await db.query("SELECT 1 FROM klik_menu_harian")).rows.length, 1);
    assert.equal((await db.query("SELECT * FROM klik_menu_bulan()")).rows.length, 1);

    const hak = await db.query<{ boleh: boolean }>(
      `SELECT has_function_privilege(r, p.oid, 'EXECUTE') AS boleh FROM pg_proc p, unnest(ARRAY['anon','authenticated']) r
       WHERE p.proname IN ('pengunjung_catat','pengunjung_bersihkan_sementara','pengunjung_bulan','klik_menu_bulan','klik_menu_bersihkan')`,
    );
    assert.equal(hak.rows.length, 10);
    assert.ok(hak.rows.every((h) => !h.boleh));
    await db.close();
  });
});
