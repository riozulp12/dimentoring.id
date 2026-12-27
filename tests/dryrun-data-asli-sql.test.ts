/**
 * Semua db/test_*DRYRUN*.sql harus lulus di database yang SUDAH berisi data asli (saklar penjualan menyala,
 * paket aktif, pengaturan sudah diubah Admin) dan tidak boleh meninggalkan jejak. Tiap file ditempel utuh
 * tanpa BEGIN/ROLLBACK dari luar, dua kali, seperti di SQL Editor.
 *
 * Jalankan: PGLITE_DIR=<folder> npm test
 */
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { ADA_PGLITE, buatDbSkema, jalankanPatch, type Pg } from "./helpers/pgliteSkema";

const DRYRUN = readdirSync("db").filter((f) => /^test_.*DRYRUN.*\.sql$/.test(f)).sort();

// Migrasi di atas schema.sql, urutan seperti dijalankan di produksi (schema.sql sendiri belum memuat semuanya).
const MIGRASI = [
  "add_latihan_akses", "add_latihan_akses_selamanya", "add_latihan_paket_daftar", "add_latihan_3a",
  "add_latihan_3b1_enum", "add_latihan_3b1", "add_latihan_3b2", "add_studio_soal_draf", "add_impor_perawatan", "add_soal_media", "fix_latihan_soal_baru_dulu",
  "kelompok_prodi_snbp",
];

// Tiruan keadaan produksi: semua nilai sengaja BUKAN bawaan migrasi.
const DATA_ASLI = `
  UPDATE pengaturan_latihan SET penjualan_aktif = true, ambang_sesi_bonus = 5, bonus_hari_setelah_kelas = 45,
         bonus_kuota_soal = 50, harga_bayar_minimum = 15000, ambang_metode_murah = 40000,
         batasi_metode_murah = true, maks_tagihan_menunggu = 5;
  INSERT INTO paket_latihan_produk (nama, cakupan, subtes_id, tingkat, harga_normal, aktif)
    SELECT 'Latihan ' || s.nama || ' ' || t, 'subtes', s.id, t, 50000, true FROM subtes s, unnest(ARRAY['reguler', 'hots']) t;
  INSERT INTO paket_latihan_produk (nama, cakupan, tingkat, harga_normal, aktif)
    VALUES ('Paket Semua', 'semua', 'reguler', 200000, true), ('Paket Semua HOTS', 'semua', 'hots', 250000, true);
  INSERT INTO pengaturan_latihan_subtes (subtes_id, jumlah_soal_paket) SELECT id, 17 FROM subtes;

  INSERT INTO users (nama, email, password_hash, profiling_selesai)
    SELECT 'Orang ' || n, 'orang' || n || '@contoh.test', 'x', true FROM generate_series(1, 4) n;
  INSERT INTO user_roles (user_id, role_type, status)
    SELECT id, (CASE email WHEN 'orang1@contoh.test' THEN 'admin' WHEN 'orang2@contoh.test' THEN 'mentor' ELSE 'student' END)::role_type, 'active'
    FROM users;
  INSERT INTO kelas (nama, program_kategori, tingkat_kelas, kapasitas, harga)
    SELECT 'Kelas asli', (enum_range(NULL::kelas_program))[1], (enum_range(NULL::tingkat_kelas))[1], 20, 300000;
  INSERT INTO latihan_akses (user_id, cakupan, tingkat, sumber, berakhir_pada)
    SELECT id, 'semua', 'reguler', 'admin', now() + interval '30 days' FROM users WHERE email = 'orang3@contoh.test';
  SELECT studio_soal_impor_admin((SELECT id FROM users WHERE email = 'orang1@contoh.test'), jsonb_build_object('soal', (
    SELECT jsonb_agg(jsonb_build_object(
      'subtes_id', s.id, 'tipe', 'pilihan_ganda', 'redaksi', 'Soal asli ' || s.nama || ' ' || n,
      'konten', '{"v":1,"opsi":[{"label":"A","teks":"1"},{"label":"B","teks":"2"},{"label":"C","teks":"3"},{"label":"D","teks":"4"},{"label":"E","teks":"5"}]}'::jsonb,
      'kunci', '{"v":1,"opsi":"C"}'::jsonb, 'pembahasan', 'Sudah dibahas.', 'sumber_rujukan', 'Buatan sendiri', 'tingkat_kesulitan', 'sedang'))
    FROM subtes s, generate_series(1, 8) n)));
  SELECT studio_soal_terbitkan_admin((SELECT id FROM users WHERE email = 'orang1@contoh.test'), (SELECT array_agg(id) FROM soal_bank), NULL);
`;

describe("DRYRUN di database berisi data asli", { skip: ADA_PGLITE ? false : "PGLITE_DIR belum diisi" }, () => {
  let db: Pg;
  let awal: Record<string, string>;

  /** Sidik isi seluruh tabel: berubah bila ada satu baris pun ditambah, dihapus, atau diubah. */
  const sidik = async () => {
    const tabel = (await db.query<{ t: string }>("SELECT tablename AS t FROM pg_tables WHERE schemaname = 'public' ORDER BY 1")).rows;
    const hasil: Record<string, string> = {};
    for (const { t } of tabel) {
      const r = await db.query<{ s: string }>(`SELECT count(*) || ':' || md5(coalesce(string_agg(x::text, ',' ORDER BY x::text), '')) AS s FROM "${t}" x`);
      hasil[t] = r.rows[0].s;
    }
    return hasil;
  };

  before(async () => {
    db = await buatDbSkema();
    await db.exec("ALTER TABLE storage.buckets ADD COLUMN file_size_limit bigint, ADD COLUMN allowed_mime_types text[]");
    for (const m of MIGRASI) await jalankanPatch(db, `db/${m}.sql`).catch((e: Error) => console.log(`MIGRASI ${m}: ${e.message}`));
    await db.exec(readFileSync("db/seed_subtes.sql", "utf8"));
    await db.exec(DATA_ASLI);
    awal = await sidik();
  });
  after(async () => db?.close());

  for (const berkas of DRYRUN) {
    it(`${berkas}: lulus dua kali tanpa jejak`, async () => {
      const sql = readFileSync(`db/${berkas}`, "utf8");
      for (let putaran = 1; putaran <= 2; putaran += 1) {
        try {
          await db.exec(sql);
        } finally {
          // Sesi baru di SQL Editor: fungsi bantu pg_temp tidak terbawa.
          await db.exec("ROLLBACK").catch(() => undefined);
          await db.exec("DISCARD TEMP");
        }
      }
      assert.deepEqual(await sidik(), awal, "isi database sama seperti sebelum DRYRUN");
    });
  }
});
