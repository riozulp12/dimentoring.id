/**
 * Membangkitkan db/seed_pemetaan_prodi.sql (benih awal) dari tiga CSV tarikan PTN, jalur SNBP.
 * Jalankan: npx tsx scripts/buat-seed-pemetaan-prodi.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { parseCsv } from "@/lib/admin/parseCsv";
import { normalisasiNamaProdi } from "@/lib/shared/kelompokProdi/normalisasi";
import { petakanOtomatis } from "@/lib/shared/kelompokProdi/petakan";

const CSV = ["scripts/hasil-tarik-ptn.csv", "scripts/hasil-tarik-ptn-luar-jawa.csv", "scripts/hasil-tarik-ptn-vokasi-ptkin.csv"];

/** nama_normal -> jumlah baris SNBP. */
export function hitungNama(berkas = CSV): Map<string, number> {
  const hasil = new Map<string, number>();
  for (const f of berkas) {
    const [judul, ...baris] = parseCsv(readFileSync(f, "utf8"));
    const iNama = judul.indexOf("nama_jurusan");
    const iJalur = judul.indexOf("jalur");
    for (const b of baris) {
      if (b[iJalur] !== "snbp") continue;
      const n = normalisasiNamaProdi(b[iNama]);
      if (n) hasil.set(n, (hasil.get(n) ?? 0) + 1);
    }
  }
  return hasil;
}

export function sqlBenih(nama: Map<string, number>): string {
  const baris: string[] = [];
  for (const n of [...nama.keys()].sort()) {
    const p = petakanOtomatis(n);
    if (p) baris.push(`    ('${n.replace(/'/g, "''")}', ${p.status === "otomatis" ? p.kelompokId : "NULL"}, '${p.status}')`);
  }
  return `-- DIBANGKITKAN oleh scripts/buat-seed-pemetaan-prodi.ts, jangan disunting langsung.
-- Benih pemetaan prodi. Jalankan SESUDAH db/kelompok_prodi_snbp.sql. Baris yang sudah ada tidak ditimpa.
BEGIN;
INSERT INTO pemetaan_prodi_kelompok (nama_normal, kelompok_id, status) VALUES
${baris.join(",\n")}
ON CONFLICT (nama_normal) DO NOTHING;
COMMIT;
`;
}

if (process.argv[1]?.endsWith("buat-seed-pemetaan-prodi.ts")) {
  const nama = hitungNama();
  writeFileSync("db/seed_pemetaan_prodi.sql", sqlBenih(nama));
  const rekap = { otomatis: [0, 0], tinjau: [0, 0], tidak: [0, 0] };
  for (const [n, jumlah] of nama) {
    const k = rekap[petakanOtomatis(n)?.status ?? "tidak"];
    k[0] += 1;
    k[1] += jumlah;
  }
  const total = [...nama.values()].reduce((a, b) => a + b, 0);
  console.log(`nama unik ${nama.size}, baris ${total}`);
  for (const [k, [n, b]] of Object.entries(rekap)) console.log(`${k}: ${n} nama, ${b} baris (${((b / total) * 100).toFixed(1)}%)`);
}
