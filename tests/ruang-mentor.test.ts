import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import {
  BATAS_LAJU,
  BATAS_PDF_BYTE,
  bukaMateri,
  catatPembukaan,
  izinSubtes,
  layaniBerkas,
  layaniPembahasan,
  pathSah,
  periksaIsiPdf,
  periksaPermintaanUnggah,
  sanitasiNamaPdf,
  simpanUnggahan,
  type DepsBerkas,
  type DepsPembahasan,
  type KelasRingkas,
} from "../lib/ruangMentor/inti";
import { ADA_PGLITE, buatDbSkema, jalankanPatch } from "./helpers/pgliteSkema";

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [MENTOR, SUBTES, LAIN, KELAS, SOAL, MATERI, LOG] = [1, 2, 3, 4, 5, 6, 7].map(U);
const mentor = { userId: MENTOR, role: "mentor" };
const admin = { userId: U(9), role: "admin" };

type Opsi = { aktif?: boolean; kelas?: Partial<KelasRingkas>; logGagal?: boolean; tiketSah?: boolean };
function tiruan(o: Opsi = {}) {
  const jejak: string[] = [];
  const hitung = new Map<string, number>();
  const deps: DepsBerkas & DepsPembahasan<{ kunci: string }> = {
    peranAktif: async () => o.aktif ?? true,
    pasanganMentor: async () => [{ kelasId: KELAS, subtesId: SUBTES }],
    kelas: async () => [{ id: KELAS, tampilDiKatalog: true, pendaftaran: [], ...o.kelas }],
    catatLaju: async (kunci, batas) => {
      hitung.set(kunci, (hitung.get(kunci) ?? 0) + 1);
      return hitung.get(kunci)! <= batas;
    },
    tulisLog: async (b) => {
      jejak.push(`log:${b.jenis}:${b.pembuka_peran}`);
      return o.logGagal ? "gagal" : LOG;
    },
    soalTerbit: async (id) => (id === SOAL ? { subtesId: SUBTES, tingkat: "sedang" } : null),
    isiPembahasan: async () => {
      jejak.push("isi");
      return { kunci: "RAHASIA" };
    },
    materiTerbit: async (id) => (id === MATERI ? { id, subtesId: SUBTES, judul: "M", path: "p" } : null),
    bukaSah: async () => o.tiketSah ?? true,
    unduh: async () => {
      jejak.push("unduh");
      return new Blob(["%PDF-1.7"]);
    },
  };
  return { deps, jejak };
}

const status = async (sesi: typeof mentor | null, subtes: string, o: Opsi = {}) => (await izinSubtes(sesi, subtes, tiruan(o).deps)).status;

test("matriks izin Ruang Mentor", async () => {
  assert.equal(await status(mentor, SUBTES), "boleh");
  assert.equal(await status(mentor, LAIN), "ditolak");
  assert.equal(await status(mentor, SUBTES, { aktif: false }), "ditolak");
  // Kelas disembunyikan dan tidak ada siswa berjalan = tidak aktif.
  assert.equal(await status(mentor, SUBTES, { kelas: { tampilDiKatalog: false } }), "ditolak");
  assert.equal(await status(mentor, SUBTES, { kelas: { tampilDiKatalog: false, pendaftaran: [{ selesai: true }] } }), "ditolak");
  assert.equal(await status(mentor, SUBTES, { kelas: { tampilDiKatalog: false, pendaftaran: [{ selesai: false }] } }), "boleh");
  assert.equal(await status({ userId: U(8), role: "student" }, SUBTES), "ditolak");
  assert.equal(await status(null, SUBTES), "ditolak");
  assert.equal(await status(admin, LAIN), "boleh");
  assert.equal(await status(admin, LAIN, { aktif: false }), "ditolak");
});

test("pembahasan: log sebelum isi; tanpa izin, gagal log, dan lewat batas = tidak ada isi", async () => {
  const ok = tiruan();
  const res = await layaniPembahasan(mentor, SOAL, ok.deps);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("cache-control")!, /no-store/);
  assert.deepEqual(ok.jejak, ["log:pembahasan:mentor", "isi"]);

  for (const [o, kode] of [[{ logGagal: true }, 500], [{ aktif: false }, 404]] as const) {
    const t = tiruan(o);
    const r = await layaniPembahasan(mentor, SOAL, t.deps);
    assert.equal(r.status, kode);
    assert.ok(!(await r.text()).includes("RAHASIA"));
    assert.ok(!t.jejak.includes("isi"));
  }
  assert.equal((await layaniPembahasan(null, SOAL, tiruan().deps)).status, 404);
  assert.equal((await layaniPembahasan(mentor, U(99), tiruan().deps)).status, 404);

  const laju = tiruan();
  for (let i = 0; i < BATAS_LAJU.pembahasan; i++) assert.equal((await layaniPembahasan(mentor, SOAL, laju.deps)).status, 200);
  assert.equal((await layaniPembahasan(mentor, SOAL, laju.deps)).status, 429);
});

test("materi: satu log per pembukaan; berkas butuh izin + tiket, no-store, inline", async () => {
  const t = tiruan();
  const buka = await bukaMateri(mentor, SUBTES, MATERI, t.deps);
  assert.equal(buka.status, "boleh");
  const res = await layaniBerkas(mentor, MATERI, LOG, t.deps);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("cache-control")!, /no-store/);
  assert.equal(res.headers.get("content-disposition"), "inline");
  assert.deepEqual(t.jejak, ["log:materi:mentor", "unduh"]);

  for (const [sesi, tiket, o] of [
    [mentor, null, {}],
    [mentor, LOG, { tiketSah: false }],
    [mentor, LOG, { aktif: false }],
    [null, LOG, {}],
  ] as const) {
    const x = tiruan(o);
    assert.equal((await layaniBerkas(sesi, MATERI, tiket, x.deps)).status, 404);
    assert.ok(!x.jejak.includes("unduh"));
  }
  assert.equal((await bukaMateri(mentor, LAIN, MATERI, tiruan().deps)).status, "ditolak");
  assert.equal((await bukaMateri(mentor, SUBTES, MATERI, tiruan({ logGagal: true }).deps)).status, "gagal");

  const laju = tiruan();
  for (let i = 0; i < BATAS_LAJU.materi; i++) assert.equal((await catatPembukaan(mentor, "materi", SUBTES, MATERI, laju.deps)).status, "boleh");
  assert.equal((await catatPembukaan(mentor, "materi", SUBTES, MATERI, laju.deps)).status, "dibatasi");
});

test("unggahan: bukan PDF dan lebih dari 10 MB ditolak", async () => {
  assert.equal(sanitasiNamaPdf("../../etc/Materi <1>.PDF"), "Materi 1.PDF");
  assert.equal(sanitasiNamaPdf("materi.docx"), null);
  assert.equal(periksaPermintaanUnggah("a.exe", 10).ok, false);
  assert.equal(periksaPermintaanUnggah("a.pdf", BATAS_PDF_BYTE + 1).ok, false);
  assert.equal(periksaPermintaanUnggah("a.pdf", BATAS_PDF_BYTE).ok, true);
  assert.equal(await periksaIsiPdf(new Blob(["%PDF-1.4 isi"])), null);
  assert.ok(await periksaIsiPdf(new Blob(["<html>"])));
  assert.ok(await periksaIsiPdf(new Blob(["%PDF-", new Uint8Array(BATAS_PDF_BYTE)])));
  assert.equal(pathSah(`${SUBTES}/${MATERI}.pdf`, SUBTES), true);
  assert.equal(pathSah(`${LAIN}/${MATERI}.pdf`, SUBTES), false);
  assert.equal(pathSah(`${SUBTES}/../x.pdf`, SUBTES), false);

  const jejak: string[] = [];
  const res = await simpanUnggahan(admin.userId, { subtesId: SUBTES, path: "p", judul: "j", deskripsi: null, urutan: 0 }, {
    unduh: async () => new Blob(["bukan pdf"]),
    hapus: async () => void jejak.push("hapus"),
    sisip: async () => (jejak.push("sisip"), "ok"),
  });
  assert.equal(res.status, 400);
  assert.deepEqual(jejak, ["hapus"]);

  // PDF sah tetapi pencatatan gagal = berkas dibuang; path yang sudah tercatat TIDAK dibuang.
  for (const [hasil, kode, harap] of [["gagal", 500, ["hapus"]], ["ganda", 409, []], ["ok", 200, []]] as const) {
    const j: string[] = [];
    const r = await simpanUnggahan(admin.userId, { subtesId: SUBTES, path: "p", judul: "j", deskripsi: null, urutan: 0 }, {
      unduh: async () => new Blob(["%PDF-1.7"]),
      hapus: async () => void j.push("hapus"),
      sisip: async () => hasil,
    });
    assert.equal(r.status, kode);
    assert.deepEqual(j, harap);
  }
  assert.equal(BATAS_PDF_BYTE, 10 * 1024 * 1024);
});

test("daftar soal tidak memilih kunci/pembahasan; halaman mencatat sebelum membaca", () => {
  const data = readFileSync("lib/ruangMentor/data.ts", "utf8");
  const daftar = data.slice(data.indexOf("export async function daftarSoal"), data.indexOf("export interface MateriRingkas"));
  assert.ok(daftar.includes('.select("id, tipe, redaksi, konten, stimulus_id", { count: "exact" })'));
  assert.ok(!/kunci|pembahasan/.test(daftar.replace(/\/\*\*[\s\S]*?\*\//g, "")));
  assert.ok(daftar.includes("hasil: null"));
  const halaman = readFileSync("app/(protected)/(mentor)/ruang-mentor/[subtes]/page.tsx", "utf8");
  assert.ok(halaman.indexOf('catatPembukaan(sesi, "soal_daftar"') < halaman.indexOf("await daftarSoal("));
});

test("migrasi: idempoten di atas skema proyek, DRYRUN lulus, RLS aktif", { skip: ADA_PGLITE ? false : "PGLITE_DIR belum diisi" }, async () => {
  const db = await buatDbSkema();
  await jalankanPatch(db, "db/ruang_mentor.sql");
  await db.exec(readFileSync("db/test_ruang_mentor_DRYRUN.sql", "utf8"));
  const rls = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM pg_class WHERE relname IN ('materi_subtes','ruang_mentor_log') AND relrowsecurity");
  assert.equal(rls.rows[0].n, 2);
  await db.close();
});

test("form unggah Admin: label di atas kolom, teks bantu, tombol nonaktif sebelum ada berkas", () => {
    const kode = `
      const React = await import("react");
      const { renderToStaticMarkup } = await import("react-dom/server");
      const R = await import("next/dist/shared/lib/app-router-context.shared-runtime.js");
      const mod = await import("@/components/admin/MateriSubtesClient");
      const K = typeof mod.default === "function" ? mod.default : mod.default.default;
      const Ctx = R.AppRouterContext ?? R.default.AppRouterContext;
      process.stdout.write(renderToStaticMarkup(React.createElement(Ctx.Provider, { value: {} },
        React.createElement(K, { subtes: [{ id: "s1", nama: "Subtes", kategori: "tps" }], materi: [] }))));
    `;
    const html = execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", kode], {
      encoding: "utf8",
      env: { ...process.env, NODE_OPTIONS: "" },
    });
    for (const label of ["Berkas", "Judul", "Deskripsi", "Urutan tampil"]) assert.match(html, new RegExp(`<label[^>]*>${label}<input`));
    assert.match(html, /Hanya berkas PDF, maksimal 10 MB\./);
    assert.match(html, /Judul \(kosong = nama berkas\)/);
    assert.match(html, /<button type="submit" class="[^"]*bg-\[#081EEA\][^"]*" disabled="">Unggah<\/button>/);
});
