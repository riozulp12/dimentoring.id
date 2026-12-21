/**
 * Cegah soal kembar saat impor: hash berkas (lib/admin/studioSoalImpor.ts), sidik per soal
 * (lib/admin/soalKembar.ts), dan penjaga database db/impor_tolak_kembar.sql.
 * Bagian SQL butuh PGLITE_DIR (tanpa itu dilewati).
 *
 * Jalankan: npm test
 */
import "./helpers/envSupabaseUji";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, it } from "node:test";
import { olahDocx } from "@/lib/admin/docxIsi";
import { buatDocx } from "@/lib/admin/docxZip";
import { sidikBerkas, sidikSoal } from "@/lib/admin/soalKembar";
import { simpanBatch, susunImporDariDb } from "@/lib/admin/studioSoalImpor";
import { supabaseServer } from "@/lib/supabase/server";
import { ADA_PGLITE, buatDbSkema, jalankanPatch, type Pg } from "./helpers/pgliteSkema";

const PU = { id: "11111111-1111-4111-8111-111111111111", nama: "Penalaran Umum", kategori: "tps" };
const ADMIN = "99999999-9999-4999-8999-999999999999";

type Baris = Record<string, unknown>;
let tabel: Record<string, Baris[]>;
const panggilan: { nama: string; batch: Baris }[] = [];
let hasilRpc: Baris | null = null;

/** Tiruan secukupnya: filter eq/neq/in/range benar-benar diterapkan; RPC mencatat batch & soalnya. */
function pasangDbTiruan() {
  const klien = supabaseServer as unknown as { from: unknown; rpc: unknown };
  klien.from = (nama: string) => {
    let baris = [...(tabel[nama] ?? [])];
    let hitung = false;
    const q = {
      select: (_: string, o?: { head?: boolean }) => ((hitung = !!o?.head), q),
      eq: (k: string, v: unknown) => ((baris = baris.filter((b) => b[k] === v)), q),
      neq: (k: string, v: unknown) => ((baris = baris.filter((b) => b[k] !== v)), q),
      in: (k: string, v: unknown[]) => ((baris = baris.filter((b) => v.includes(b[k]))), q),
      order: () => q,
      limit: () => q,
      range: (a: number, b: number) => ((baris = baris.slice(a, b + 1)), q),
      maybeSingle: async () => ({ data: baris[0] ?? null, error: null }),
      then: (ya: (r: unknown) => unknown) => ya({ data: hitung ? null : baris, count: baris.length, error: null }),
    };
    return q;
  };
  klien.rpc = async (nama: string, args: { p_batch: Baris }) => {
    const batch = args.p_batch;
    panggilan.push({ nama, batch });
    if (hasilRpc) return { data: hasilRpc, error: null };
    const soal = batch.soal as Baris[];
    const id = `batch-${tabel.soal_impor_batch.length + 1}`;
    tabel.soal_impor_batch.push({ id, sidik_berkas: batch.sidik_berkas, admin_id: ADMIN, dibuat_pada: "2026-12-20T07:05:00Z" });
    const stimulus = batch.stimulus as Baris[];
    stimulus.forEach((s) => tabel.soal_stimulus.push({ id: `${id}-${s.kode}`, konten: s.konten }));
    soal.forEach((s, i) =>
      tabel.soal_bank.push({
        ...s,
        id: `${String(tabel.soal_bank.length + i).padStart(8, "0")}-aaaa`,
        impor_batch_id: id,
        stimulus_id: s.stimulus_kode ? `${id}-${s.stimulus_kode}` : null,
        status: "draf",
        penulis_id: ADMIN,
      }),
    );
    return { data: { status: "disimpan", batch_id: id, jumlah_soal: soal.length, jumlah_stimulus: stimulus.length }, error: null };
  };
}

beforeEach(() => {
  tabel = {
    subtes: [PU],
    soal_topik: [],
    soal_bank: [],
    soal_stimulus: [],
    soal_media: [],
    soal_impor_batch: [],
    users: [{ id: ADMIN, nama: "Bu Admin" }],
  };
  panggilan.length = 0;
  hasilRpc = null;
  pasangDbTiruan();
});

const JUDUL = "subtes,tipe,redaksi,opsi_a,opsi_b,opsi_c,opsi_d,opsi_e,kunci,pembahasan";
const PILIHAN = ["satu", "dua", "tiga", "empat", "lima"];
const baris = (redaksi: string, pilihan = PILIHAN) =>
  [PU.nama, "pilihan_ganda", redaksi, ...pilihan, "C", "Pembahasan yang cukup panjang."].join(",");
const csv = (...b: string[]) => `${JUDUL}\n${b.join("\n")}\n`;

async function periksa(soalCsv: string) {
  return susunImporDariDb({ soalCsv }, sidikBerkas(soalCsv, null));
}
async function impor(soalCsv: string, nama = "soal.csv") {
  const susun = await periksa(soalCsv);
  const respons = susun.ok ? await simpanBatch(ADMIN, susun, nama, false) : susun.respons;
  return { status: respons.status, json: (await respons.json()) as Record<string, unknown> };
}

describe("impor: berkas kembar", () => {
  it("berkas yang sama kedua kalinya ditolak seluruhnya, dengan tanggal WIB dan nama", async () => {
    const berkas = csv(baris("Soal pertama?"));
    assert.equal((await impor(berkas)).status, 200);
    const kedua = await impor(berkas, "nama-lain.csv");
    assert.equal(kedua.status, 409);
    assert.equal(kedua.json.error, "Berkas ini sudah pernah diimpor pada 20 Desember 2026 pukul 14.05 WIB oleh Bu Admin.");
    assert.equal(panggilan.length, 1);
    assert.equal((await periksa(berkas)).ok, false, "pratinjau juga menolak");
  });

  it("ditolak selama batch-nya masih punya soal; semua dibuang/diarsipkan = boleh diimpor lagi, lalu ditolak lagi", async () => {
    const berkas = csv(baris("Soal A1?"), baris("Soal A2?"));
    assert.equal((await impor(berkas)).status, 200);
    assert.equal((await impor(berkas)).status, 409);
    tabel.soal_bank[0].status = "diarsipkan";
    assert.equal((await impor(berkas)).status, 409, "masih ada satu soal hidup");
    tabel.soal_bank.pop(); // draf satunya dibuang (baris terhapus)
    const ulang = await impor(berkas);
    assert.equal(ulang.status, 200);
    assert.equal(ulang.json.jumlahSoal, 2);
    assert.equal((await impor(berkas)).status, 409, "batch baru hidup");
  });

  it("nama berkas sama tetapi isi beda diterima", async () => {
    assert.equal((await impor(csv(baris("Soal pertama?")))).status, 200);
    assert.equal((await impor(csv(baris("Soal kedua?")))).status, 200);
    assert.equal(panggilan.length, 2);
  });

  it("hash berkas ikut bacaan.csv; tanpa bacaan sama dengan SHA-256 berkasnya", () => {
    assert.equal(sidikBerkas("abc", null), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    assert.equal(sidikBerkas(Buffer.from("abc")), sidikBerkas("abc", null));
    assert.notEqual(sidikBerkas("abc", "x"), sidikBerkas("abc", null));
    assert.notEqual(sidikBerkas("ab", "c"), sidikBerkas("a", "bc"));
  });

  it("simpan memakai RPC berkunci, membawa hash, penanda jumlah batch, dan sidik tiap soal", async () => {
    await impor(csv(baris("Soal pertama?")));
    const [{ nama, batch }] = panggilan;
    assert.equal(nama, "studio_soal_impor_unik");
    assert.match(String(batch.sidik_berkas), /^[0-9a-f]{64}$/);
    assert.equal(batch.jumlah_batch_dilihat, 0);
    assert.match(String((batch.soal as Baris[])[0].sidik), /^[0-9a-f]{64}$/);
  });

  it("balapan yang ditangkap database jadi pesan yang bisa diulang, bukan 500", async () => {
    hasilRpc = { status: "bank_berubah" };
    const a = await impor(csv(baris("Soal pertama?")));
    assert.equal(a.status, 409);
    assert.match(String(a.json.error), /Coba simpan lagi/);
    hasilRpc = { status: "berkas_sudah", dibuat_pada: "2026-12-20T07:05:00Z", nama: "Pak B" };
    const b = await impor(csv(baris("Soal pertama?")));
    assert.match(String(b.json.error), /sudah pernah diimpor .* oleh Pak B\./);
  });
});

describe("impor: soal kembar per butir", () => {
  it("butir yang sudah ada di bank dilewati dengan rinciannya, sisanya masuk", async () => {
    await impor(csv(baris("Soal lama?")));
    const r = await impor(csv(baris("Soal baru?"), baris("  Soal   lama? ")));
    assert.equal(r.status, 200);
    assert.equal(r.json.jumlahSoal, 1);
    assert.deepEqual(r.json.kembar, [
      "Soal ke-2 sama persis dengan soal 00000000 (status Draf, penulis Bu Admin). Dilewati.",
    ]);
    assert.deepEqual((panggilan[1].batch.soal as Baris[]).map((s) => s.redaksi), ["Soal baru?"]);
  });

  it("kembar antar butir dalam satu berkas: yang pertama dipakai", async () => {
    const r = await impor(csv(baris("Soal A?"), baris("Soal B?"), baris("Soal A?")));
    assert.equal(r.json.jumlahSoal, 2);
    assert.deepEqual(r.json.kembar, ["Soal ke-3 sama persis dengan soal ke-1 di berkas ini. Dilewati."]);
  });

  it("semua butir kembar: tidak ada batch, pesannya jelas", async () => {
    await impor(csv(baris("Soal lama?")));
    const r = await impor(csv(baris("Soal lama? ")));
    assert.equal(r.status, 422);
    assert.match(String(r.json.error), /Semua soal .* sudah ada/);
    assert.match(String(r.json.error), /Soal ke-1 sama persis/);
    assert.equal(panggilan.length, 1);
  });

  it("pilihan beda kapital, urutan pilihan beda, atau redaksi beda kapital bukan kembar (redaksi mirip = peringatan)", async () => {
    await impor(csv(baris("Kalimat yang benar?")));
    const susun = await periksa(
      csv(
        baris("Kalimat yang benar?", ["Satu", "dua", "tiga", "empat", "lima"]),
        baris("Kalimat yang benar?", ["dua", "satu", "tiga", "empat", "lima"]),
        baris("Kalimat Yang benar?"),
      ),
    );
    assert.ok(susun.ok);
    assert.equal(susun.hasil.soal.length, 3);
    assert.deepEqual(susun.hasil.kembar, []);
    assert.ok(susun.hasil.peringatan.some((p) => /sudah ada di bank/.test(p.pesan)));
  });

  it("soal yang sudah dibuang (diarsipkan) tidak dihitung; status lain dihitung", async () => {
    await impor(csv(baris("Soal lama?")));
    tabel.soal_bank[0].status = "diarsipkan";
    assert.equal((await impor(csv(baris("Soal lama? ")))).json.jumlahSoal, 1);
    tabel.soal_bank[1].status = "digantikan";
    assert.equal((await impor(csv(baris("Soal lama?  ")))).status, 422);
  });

  it("jalur DOCX: kembar dengan soal hasil CSV dilewati", async () => {
    await impor(csv(baris("Soal lintas format?")));
    const docx = buatDocx(
      ["Soal lintas format?", "Soal Word baru?"].flatMap((soal) => [
        "#SOAL",
        "Subtes: Penalaran Umum",
        "Jenis: PG",
        `Soal: ${soal}`,
        ...PILIHAN.map((t, i) => `${"ABCDE"[i]}. ${t}`),
        "Kunci: C",
        "Pembahasan: Pembahasan yang cukup panjang.",
      ]),
    );
    const olah = await olahDocx(docx);
    assert.ok(olah.ok);
    const susun = await susunImporDariDb(olah.masukan, sidikBerkas(docx), olah.media);
    assert.ok(susun.ok);
    assert.deepEqual(susun.hasil.soal.map((s) => s.redaksi), ["Soal Word baru?"]);
    assert.equal(susun.hasil.ringkasan.jumlahKembar, 1);
    assert.equal(susun.hasil.pratinjau[0].status, "kembar");
  });

  it("sidik: bacaan, label kolom, pernyataan, dan gambar ikut; kunci & pembahasan tidak", () => {
    const pg = { tipe: "pilihan_ganda", redaksi: "Ide pokok?", konten: { opsi: PILIHAN.map((teks) => ({ teks })) } };
    const bacaan = (teks: string) => ({ blok: [{ jenis: "teks", teks }] });
    assert.notEqual(sidikSoal(pg, bacaan("Bacaan satu.")), sidikSoal(pg, bacaan("Bacaan dua.")));
    assert.equal(sidikSoal(pg, bacaan("Bacaan  satu. ")), sidikSoal({ ...pg, kunci: "x" } as typeof pg, bacaan("Bacaan satu.")));
    const mj = (label: string[], p: string) => ({
      tipe: "majemuk_kompleks",
      redaksi: "Tentukan.",
      konten: { label_kolom: label, pernyataan: [{ id: "p1", teks: p }] },
    });
    assert.notEqual(sidikSoal(mj(["Benar", "Salah"], "X"), null), sidikSoal(mj(["Ya", "Tidak"], "X"), null));
    assert.notEqual(sidikSoal(mj(["Benar", "Salah"], "X"), null), sidikSoal(mj(["Benar", "Salah"], "x"), null));
    const bergambar = (id: string) => ({
      tipe: "pilihan_ganda",
      redaksi: "Lihat {{g1}}.",
      konten: { gambar: [{ kode: "g1", media_id: id }], opsi: [] },
    });
    const ciri = (id: string) => (id === "c" ? "900:10x10" : "500:10x10");
    assert.equal(sidikSoal(bergambar("a"), null, ciri), sidikSoal(bergambar("b"), null, ciri), "gambar sama, id beda");
    assert.notEqual(sidikSoal(bergambar("a"), null, ciri), sidikSoal(bergambar("c"), null, ciri), "gambar beda");
  });
});

describe("impor kembar: database", { skip: ADA_PGLITE ? false : "PGLITE_DIR belum diisi" }, () => {
  let db: Pg;
  let admin: string;
  const q = async (sql: string, p?: unknown[]) => (await db.query<Baris>(sql, p)).rows;
  const hash = (c: string) => c.repeat(64);
  const panggil = async (fungsi: string, batch: unknown) =>
    (await q(`SELECT ${fungsi}($1::uuid, $2::jsonb) AS r`, [admin, JSON.stringify(batch)]))[0].r as Baris;

  async function batch(sidik: string, dilihat: number) {
    const [{ id }] = await q("SELECT id FROM subtes WHERE nama = 'Penalaran Umum'");
    const konten = { v: 1, opsi: PILIHAN.map((teks, i) => ({ label: "ABCDE"[i], teks })) };
    return {
      nama_berkas: "a.csv",
      sidik_berkas: sidik,
      jumlah_batch_dilihat: dilihat,
      stimulus: [],
      soal: [
        { subtes_id: id, tipe: "pilihan_ganda", redaksi: "R?", konten, kunci: { v: 1, opsi: "C" }, pembahasan: "Sudah dibahas.", sidik: hash("e") },
      ],
    };
  }

  before(async () => {
    db = await buatDbSkema();
    await db.exec(readFileSync("db/seed_subtes.sql", "utf8"));
    await jalankanPatch(db, "db/impor_tolak_kembar.sql");
    await jalankanPatch(db, "db/impor_tolak_kembar.sql");
    [{ id: admin }] = (await q("INSERT INTO users (nama, email, password_hash) VALUES ('Adi', 'adi@contoh.test', 'x') RETURNING id")) as { id: string }[];
    await q("INSERT INTO user_roles (user_id, role_type, status) VALUES ($1, 'admin', 'active')", [admin]);
  });
  after(async () => db?.close());

  it("hash & sidik tersimpan; berkas sama dan penanda basi ditolak tanpa menulis apa pun", async () => {
    assert.equal((await panggil("studio_soal_impor_unik", await batch(hash("a"), 0))).status, "disimpan");
    assert.deepEqual(await q("SELECT sidik_berkas FROM soal_impor_batch"), [{ sidik_berkas: hash("a") }]);
    assert.deepEqual(await q("SELECT sidik_impor FROM soal_bank"), [{ sidik_impor: hash("e") }]);
    const sama = await panggil("studio_soal_impor_unik", await batch(hash("a"), 1));
    assert.equal(sama.status, "berkas_sudah");
    assert.equal(sama.nama, "Adi");
    assert.equal((await panggil("studio_soal_impor_unik", await batch(hash("b"), 0))).status, "bank_berubah");
    assert.equal((await panggil("studio_soal_impor_unik", await batch("bukan-hash", 1))).status, "input_tidak_valid");
    assert.equal((await q("SELECT count(*)::int AS n FROM soal_bank"))[0].n, 1);
  });

  it("RPC lama (kode yang belum diperbarui) tetap jalan, kolom baru NULL; hanya service_role", async () => {
    assert.equal((await panggil("studio_soal_impor_admin", await batch(hash("c"), 0))).status, "disimpan");
    assert.equal((await q("SELECT count(*)::int AS n FROM soal_bank WHERE sidik_impor IS NULL"))[0].n, 1);
    const [hak] = await q(
      "SELECT has_function_privilege('anon', 'studio_soal_impor_unik(uuid,jsonb)', 'EXECUTE') AS anon, has_function_privilege('service_role', 'studio_soal_impor_unik(uuid,jsonb)', 'EXECUTE') AS sr",
    );
    assert.deepEqual(hak, { anon: false, sr: true });
  });

  it("kueri audit melaporkan kelompok kembar; spasi/NBSP diabaikan, kapital tidak, versi sekeluarga sekali", async () => {
    const audit = readFileSync("db/impor_tolak_kembar_audit.sql", "utf8");
    const [a] = await q(audit);
    assert.deepEqual([a.jumlah_kelompok, a.jumlah_soal_berlebih, a.jumlah], [1, 1, 2]);
    await db.exec("BEGIN; SELECT set_config('studio_soal.rpc', 'on', true); SELECT set_config('studio_soal.impor', 'on', true)");
    await db.exec("UPDATE soal_bank SET redaksi = E'  R?\\u00a0 ' WHERE sidik_impor IS NULL");
    assert.equal((await q(audit))[0].jumlah_kelompok, 1);
    await db.exec("UPDATE soal_bank SET redaksi = 'r?' WHERE sidik_impor IS NULL");
    assert.equal((await q(audit))[0].jumlah_kelompok, 0);
    await db.exec("ROLLBACK");
  });

  it("semua soal batch dibuang atau diarsipkan: berkas yang sama diterima lagi", async () => {
    const jumlah = async () => (await q("SELECT count(*)::int AS n FROM soal_impor_batch"))[0].n as number;
    const kirim = async () => panggil("studio_soal_impor_unik", await batch(hash("d"), await jumlah()));
    const pertama = await kirim();
    assert.equal(pertama.status, "disimpan");
    assert.equal((await kirim()).status, "berkas_sudah");
    assert.equal(
      (await q("SELECT studio_soal_admin_hapus_batch_draf($1::uuid, $2::uuid) AS r", [admin, pertama.batch_id]))[0].r &&
        (await q("SELECT count(*)::int AS n FROM soal_bank WHERE impor_batch_id = $1", [pertama.batch_id]))[0].n,
      0,
    );
    const kedua = await kirim();
    assert.equal(kedua.status, "disimpan", "dibuang");
    assert.equal((await kirim()).status, "berkas_sudah");
    await db.exec("BEGIN; SELECT set_config('studio_soal.rpc', 'on', true); SELECT set_config('studio_soal.impor', 'on', true)");
    await q("UPDATE soal_bank SET status = 'diarsipkan' WHERE impor_batch_id = $1", [kedua.batch_id]);
    await db.exec("COMMIT");
    assert.equal((await kirim()).status, "disimpan", "diarsipkan");
  });

  it("verify semua OK, DRYRUN memuat salinan persis migrasi, rollback bisa diulang", async () => {
    const hasil = await q(readFileSync("db/impor_tolak_kembar_verify.sql", "utf8"));
    assert.ok(hasil.length > 0 && hasil.every((r) => r.ok === true), JSON.stringify(hasil));
    const baca = (f: string) => readFileSync(f, "utf8").replace(/\r\n/g, "\n");
    const fungsi = /CREATE OR REPLACE FUNCTION studio_soal_impor_unik[\s\S]*?END \$\$;/;
    assert.equal(baca("db/test_impor_tolak_kembar_DRYRUN.sql").match(fungsi)?.[0], baca("db/impor_tolak_kembar.sql").match(fungsi)?.[0]);
    await db.exec(readFileSync("db/test_impor_tolak_kembar_DRYRUN.sql", "utf8"));
    await db.exec("DISCARD TEMP");
    const jumlahSoal = async () => (await q("SELECT count(*)::int AS n FROM soal_bank"))[0].n;
    const sebelum = await jumlahSoal();
    await jalankanPatch(db, "db/impor_tolak_kembar_rollback.sql");
    await jalankanPatch(db, "db/impor_tolak_kembar_rollback.sql");
    assert.equal((await q("SELECT to_regprocedure('public.studio_soal_impor_unik(uuid,jsonb)') IS NULL AS hilang"))[0].hilang, true);
    assert.equal(await jumlahSoal(), sebelum);
  });
});
