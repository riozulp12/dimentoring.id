/**
 * Postgres di memori (PGlite) berisi db/schema.sql, untuk menguji patch SQL tanpa
 * menyentuh database mana pun. PGlite bukan dependensi repo: pasang di folder lain
 * lalu jalankan dengan PGLITE_DIR=<folder yang berisi node_modules>. Tanpa itu,
 * tes yang memakainya dilewati.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export interface Pg {
  exec(sql: string): Promise<unknown>;
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  close(): Promise<void>;
}

const berkasPglite = process.env.PGLITE_DIR
  ? join(process.env.PGLITE_DIR, "node_modules/@electric-sql/pglite/dist/index.js")
  : null;
export const ADA_PGLITE = berkasPglite !== null && existsSync(berkasPglite);

/** Pecah skrip per pernyataan; titik koma di dalam komentar, string, dan blok dolar diabaikan. */
function pecah(sql: string): string[] {
  const hasil: string[] = [];
  let isi = "";
  const token = /--[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'|(\$[a-z_]*\$)[\s\S]*?\1|;|[\s\S]/gi;
  for (const [t] of sql.matchAll(token)) {
    if (t === ";") {
      hasil.push(isi.trim());
      isi = "";
    } else if (!t.startsWith("--") && !t.startsWith("/*")) isi += t;
  }
  return hasil.filter((s) => s && !/^(BEGIN|COMMIT|ROLLBACK)$/i.test(s) && !/^CREATE EXTENSION/i.test(s));
}

export async function buatDbSkema(): Promise<Pg> {
  const { PGlite } = await import(pathToFileURL(berkasPglite as string).href);
  const db = new PGlite() as Pg;
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
    CREATE SCHEMA storage; CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean);
  `);
  // schema.sql punya rujukan maju: yang gagal dicoba lagi di putaran berikutnya.
  let sisa = pecah(readFileSync("db/schema.sql", "utf8"));
  for (let putaran = 0; putaran < 3 && sisa.length; putaran += 1) {
    const gagal: string[] = [];
    for (const s of sisa) await db.exec(s).catch(() => gagal.push(s));
    sisa = gagal;
  }
  return db;
}

/**
 * Lepaskan db/add_latihan_paket_daftar.sql (rollback-nya, lalu tabel himpunan yang sengaja dipertahankan rollback itu)
 * sebelum menjalankan rollback PR 2 (db/add_latihan_akses_rollback.sql), yang tidak mengenal tabel himpunan.
 */
export async function lepasDaftarPaket(db: Pg): Promise<void> {
  // schema.sql sudah memuat PR 3a (db/add_latihan_3a.sql): lepas dulu bila terpasang.
  const sudah3a = (await db.query<{ ada: boolean }>("SELECT to_regprocedure('public.paket_latihan_jaga_bentrok()') IS NOT NULL AS ada")).rows[0]?.ada;
  if (sudah3a) await jalankanPatch(db, "db/add_latihan_3a_rollback.sql");
  await jalankanPatch(db, "db/add_latihan_paket_daftar_rollback.sql");
  await db.exec("DROP TABLE IF EXISTS paket_latihan_produk_subtes");
}

/** Jalankan patch seperti di SQL Editor sesudah baris akhirnya diganti COMMIT. */
export async function jalankanPatch(db: Pg, berkas: string): Promise<void> {
  const sql = readFileSync(berkas, "utf8").replace(/^ROLLBACK;.*$/m, "COMMIT;");
  try {
    await db.exec(sql);
  } catch (galat) {
    await db.exec("ROLLBACK");
    throw galat;
  }
}
