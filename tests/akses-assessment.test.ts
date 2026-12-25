/**
 * Hasil Assessment siswa yang dibuka Admin/Mentor: matriks izin, urutan log sebelum data,
 * dan tabel log (db/akses_assessment_log.sql; bagian PGlite butuh PGLITE_DIR).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import { bukaAssessmentSiswa, type BarisLogAkses, type DepsAksesStaf, type PeranPembuka } from "@/lib/assessment/aksesStaf";
import { ADA_PGLITE, buatDbSkema, jalankanPatch, type Pg } from "./helpers/pgliteSkema";

const SISWA = "11111111-1111-4111-8111-111111111111";
const LAIN = "22222222-2222-4222-8222-222222222222";
const ADMIN = { userId: "admin", role: "admin" };
const MENTOR = { userId: "mentor", role: "mentor" };

function palsu(ubah: Partial<DepsAksesStaf<string>> = {}) {
  const jejak: string[] = [];
  const log: BarisLogAkses[] = [];
  const deps: DepsAksesStaf<string> = {
    peranAktif: async (id) => id !== "mentor-nonaktif",
    adalahSiswa: async (id) => id === SISWA,
    siswaMilikMentorIni: async (mentorId, siswaId) => siswaId === SISWA && mentorId !== "mentor-lain",
    assessmentTerakhir: async () => ({ id: "a1", jalur: "snbp", dibuatPada: "2026-12-01T00:00:00Z" }),
    tulisLog: async (b) => (jejak.push("log"), log.push(b), true),
    muatIsi: async () => (jejak.push("isi"), "RAHASIA"),
    ...ubah,
  };
  return { deps, jejak, log };
}

describe("akses assessment oleh staf: matriks izin", () => {
  const boleh: [string, typeof ADMIN, PeranPembuka][] = [
    ["admin", ADMIN, "admin"],
    ["mentor siswanya sendiri", MENTOR, "mentor"],
  ];
  for (const [nama, pembuka, peran] of boleh) {
    it(`${nama}: boleh, log ditulis sebelum data dan tanpa isi`, async () => {
      const { deps, jejak, log } = palsu();
      const hasil = await bukaAssessmentSiswa(pembuka, peran, SISWA, deps);
      assert.equal(hasil.status, "boleh");
      assert.deepEqual(jejak, ["log", "isi"]);
      assert.deepEqual(log, [
        { pembuka_user_id: pembuka.userId, pembuka_peran: peran, siswa_user_id: SISWA, assessment_id: "a1", jalur: "snbp" },
      ]);
    });
  }

  const ditolak: [string, { userId: string; role: string } | null, PeranPembuka, string][] = [
    ["mentor lain", { userId: "mentor-lain", role: "mentor" }, "mentor", SISWA],
    ["mentor tidak aktif", { userId: "mentor-nonaktif", role: "mentor" }, "mentor", SISWA],
    ["mentor ke siswa bukan miliknya", MENTOR, "mentor", LAIN],
    ["siswa", { userId: SISWA, role: "student" }, "admin", SISWA],
    ["siswa di rute mentor", { userId: SISWA, role: "student" }, "mentor", SISWA],
    ["mentor di rute admin", MENTOR, "admin", SISWA],
    ["anonim", null, "admin", SISWA],
    ["admin ke id bukan siswa", ADMIN, "admin", LAIN],
    ["id tidak valid", ADMIN, "admin", "abc"],
  ];
  for (const [nama, pembuka, peran, siswaId] of ditolak) {
    it(`${nama}: ditolak tanpa log dan tanpa data`, async () => {
      const { deps, jejak } = palsu();
      assert.deepEqual(await bukaAssessmentSiswa(pembuka, peran, siswaId, deps), { status: "ditolak" });
      assert.deepEqual(jejak, []);
    });
  }

  it("gagal menulis log = tolak, data tidak dibaca", async () => {
    const { deps, jejak } = palsu({ tulisLog: async () => false });
    assert.deepEqual(await bukaAssessmentSiswa(ADMIN, "admin", SISWA, deps), { status: "gagal" });
    assert.deepEqual(jejak, []);
  });

  it("tanpa assessment: tetap dicatat (assessment_id kosong)", async () => {
    const { deps, log } = palsu({ assessmentTerakhir: async () => null });
    const hasil = await bukaAssessmentSiswa(ADMIN, "admin", SISWA, deps);
    assert.equal(hasil.status, "boleh");
    assert.equal(log[0].assessment_id, null);
  });
});

describe("akses assessment oleh staf: halaman", () => {
  const halaman = [
    "app/(protected)/(admin)/manajemen-siswa/[siswaId]/assessment/page.tsx",
    "app/(protected)/(mentor)/siswa-binaan/[userId]/assessment/page.tsx",
  ].map((f) => readFileSync(f, "utf8"));

  it("hanya lewat bukaAssessmentSiswa, noindex, dan tautan admin tidak lagi ke halaman pemilik", () => {
    for (const teks of halaman) {
      assert.match(teks, /bukaAssessmentSiswa\(/);
      assert.match(teks, /index: false/);
      assert.doesNotMatch(teks, /supabaseServer/);
    }
    const detail = readFileSync("app/(protected)/(admin)/manajemen-siswa/[siswaId]/page.tsx", "utf8");
    assert.doesNotMatch(detail, /assessment\/hasil/);
  });

  it("tampilan dan pembaca data tidak memuat kontak, unduh, atau cetak", () => {
    for (const f of ["components/assessment/HasilUntukStaf.tsx", "lib/assessment/aksesStafData.ts"]) {
      assert.doesNotMatch(readFileSync(f, "utf8"), /no_wa|noWa|\.email|window\.print|download=/);
    }
  });
});

describe("assessment_akses_log: di PGlite", { skip: !ADA_PGLITE && "PGLITE_DIR belum diisi" }, () => {
  const PATCH = "db/akses_assessment_log";
  let db: Pg;
  const ada = async () =>
    (await db.query<{ ada: boolean }>("SELECT to_regclass('public.assessment_akses_log') IS NOT NULL AS ada")).rows[0].ada;

  before(async () => {
    db = await buatDbSkema();
    await jalankanPatch(db, `${PATCH}_rollback.sql`);
  });
  after(async () => db?.close());

  it("DRY-RUN lulus tanpa meninggalkan apa pun; migrasi idempoten; verify semua lulus", async () => {
    const dry = readFileSync("db/test_akses_assessment_log_DRYRUN.sql", "utf8");
    await db.exec(dry);
    assert.equal(await ada(), false);
    await jalankanPatch(db, `${PATCH}.sql`);
    await jalankanPatch(db, `${PATCH}.sql`);
    await db.exec(dry);
    const cek = (await db.query<{ cek: string; lulus: boolean }>(readFileSync(`${PATCH}_verify.sql`, "utf8"))).rows;
    assert.equal(cek.length, 4);
    assert.deepEqual(cek.filter((c) => !c.lulus), []);
  });
});
