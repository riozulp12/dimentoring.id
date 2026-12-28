/** Ruang Mentor tanpa soal HOTS untuk mentor, dan halaman kelas publik tanpa isi materi. Supabase diganti fetch tiruan. */
import { before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { layaniPembahasan, type DepsPembahasan } from "@/lib/ruangMentor/inti";

const U = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const SUBTES = U(1);
const RAHASIA = "Kalimat unik rangkuman jerapah ungu 4817.";
const TAUTAN = "https://contoh.test/video-rahasia-9921";

type Baris = Record<string, unknown>;
const soal = (n: number, tingkat: string, stimulus: string | null = null): Baris => ({
  id: U(100 + n),
  subtes_id: SUBTES,
  status: "terpublikasi",
  tingkat_kesulitan: tingkat,
  tipe: "isian",
  redaksi: `soal-${tingkat}-${n}`,
  konten: { v: 1 },
  stimulus_id: stimulus,
});
const BACAAN_HOTS = U(50);
const BACAAN_BIASA = U(51);
const TABEL: Record<string, Baris[]> = {
  soal_bank: [
    soal(1, "hots", BACAAN_HOTS),
    soal(2, "hots", BACAAN_HOTS),
    soal(3, "mudah", BACAAN_BIASA),
    ...Array.from({ length: 10 }, (_, i) => soal(4 + i, "sedang")),
    soal(20, "hots"),
  ],
  soal_stimulus: [BACAAN_HOTS, BACAAN_BIASA].map((id) => ({ id, konten: { blok: [] } })),
  materi: [
    { id: U(201), kelas_id: U(9), status: "published", judul: "Judul Rangkuman", tipe: "rangkuman_teks", konten: RAHASIA },
    { id: U(202), kelas_id: U(9), status: "published", judul: "Judul Video", tipe: "video", konten: TAUTAN },
  ],
};
const diminta: URL[] = [];

/** PostgREST mini: eq/neq/in, offset/limit, count, dan hanya kolom yang di-select. */
const fetchTiruan = (async (input: string | URL | Request) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  diminta.push(url);
  let baris = TABEL[url.pathname.split("/").pop()!] ?? [];
  for (const [kolom, nilai] of url.searchParams) {
    const [op, ...sisa] = nilai.split(".");
    const v = sisa.join(".");
    if (op === "eq") baris = baris.filter((b) => String(b[kolom]) === v);
    if (op === "neq") baris = baris.filter((b) => String(b[kolom]) !== v);
    if (op === "in") baris = baris.filter((b) => v.slice(1, -1).split(",").includes(String(b[kolom])));
  }
  const total = baris.length;
  const dari = Number(url.searchParams.get("offset") ?? 0);
  baris = baris.slice(dari, dari + Number(url.searchParams.get("limit") ?? total));
  const kolom = (url.searchParams.get("select") ?? "*").split(",").map((k) => k.trim().split(":")[0]);
  const hasil = baris.map((b) => Object.fromEntries(Object.entries(b).filter(([k]) => kolom.includes(k))));
  return new Response(JSON.stringify(hasil), {
    headers: { "content-type": "application/json", "content-range": `${dari}-${dari + hasil.length}/${total}` },
  });
}) as typeof fetch;

let ruang: typeof import("@/lib/ruangMentor/data");
let program: typeof import("@/lib/dashboard/getProgramData");
let siswa: typeof import("@/lib/siswa/getKelasDetail");

before(async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://localhost:54321";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-key";
  globalThis.fetch = fetchTiruan;
  ruang = await import("@/lib/ruangMentor/data");
  program = await import("@/lib/dashboard/getProgramData");
  siswa = await import("@/lib/siswa/getKelasDetail");
});

const daftar = async (halaman: number, peran: "mentor" | "admin") => {
  const r = await ruang.daftarSoal(SUBTES, halaman, peran);
  assert.ok(r !== "gagal");
  return r;
};

test("mentor: daftar, total, dan halaman tanpa HOTS; admin tetap semua", async () => {
  diminta.length = 0;
  const satu = await daftar(1, "mentor");
  const dua = await daftar(2, "mentor");
  assert.equal(satu.total, 11);
  assert.equal(satu.soal.length, 10);
  assert.equal(dua.soal.length, 1);
  assert.ok(!JSON.stringify([satu, dua]).includes("soal-hots"));
  // Bacaan yang seluruh soalnya HOTS tidak diambil sama sekali.
  const bacaan = diminta.filter((u) => u.pathname.endsWith("soal_stimulus")).map((u) => u.searchParams.get("id"));
  assert.ok(bacaan.length > 0 && bacaan.every((f) => !f!.includes(BACAAN_HOTS)));

  const admin = await daftar(1, "admin");
  assert.equal(admin.total, 14);
  assert.ok(JSON.stringify(admin).includes("soal-hots"));
});

test("pembahasan HOTS dengan id langsung: mentor ditolak seperti tidak ditemukan, admin boleh", async () => {
  const jejak: string[] = [];
  const deps: DepsPembahasan<string> = {
    peranAktif: async () => true,
    pasanganMentor: async () => [{ kelasId: U(9), subtesId: SUBTES }],
    kelas: async () => [{ id: U(9), tampilDiKatalog: true, pendaftaran: [] }],
    catatLaju: async () => true,
    tulisLog: async () => (jejak.push("log"), U(3)),
    soalTerbit: (id) => ruang.depsRuang.soalTerbit(id),
    isiPembahasan: async () => (jejak.push("isi"), "RAHASIA"),
  };
  const mentor = { userId: U(7), role: "mentor" as const };
  const tolak = await layaniPembahasan(mentor, U(101), deps);
  const tiada = await layaniPembahasan(mentor, U(999), deps);
  assert.equal(tolak.status, 404);
  assert.equal(await tolak.text(), await tiada.text());
  assert.deepEqual(jejak, []);
  assert.equal((await layaniPembahasan(mentor, U(103), deps)).status, 200);
  assert.equal((await layaniPembahasan({ userId: U(6), role: "admin" }, U(101), deps)).status, 200);
});

test("parameter tingkat di URL atau body tidak dibaca", () => {
  const halaman = readFileSync("app/(protected)/(mentor)/ruang-mentor/[subtes]/page.tsx", "utf8");
  assert.ok(halaman.includes("searchParams: Promise<{ tab?: string; halaman?: string }>"));
  assert.ok(halaman.includes("daftarSoal(subtesId, halaman, peran)"));
  assert.ok(!readFileSync("app/api/ruang-mentor/pembahasan/route.ts", "utf8").includes("tingkat"));
});

test("halaman publik: judul dan jenis saja, tanpa isi materi", async () => {
  diminta.length = 0;
  const publik = await program.getMateriPublicByKelasId(U(9));
  assert.deepEqual(publik.map((m) => [m.judul, m.tipe]), [["Judul Rangkuman", "rangkuman_teks"], ["Judul Video", "video"]]);
  const keluaran = JSON.stringify(publik);
  assert.ok(!keluaran.includes("jerapah") && !keluaran.includes(TAUTAN));
  assert.ok(!diminta[0].searchParams.get("select")!.includes("konten"));
  assert.ok(!/snippet|konten/.test(readFileSync("app/program/kelas/[kelasId]/page.tsx", "utf8")));
});

test("siswa lunas tetap menerima isi lengkap", async () => {
  const isi = await siswa.getMateriFull(U(9), U(8));
  assert.deepEqual(isi.map((m) => m.konten), [RAHASIA, TAUTAN]);
  // Halaman kelas siswa hanya memanggil isi lengkap bila lunas.
  assert.match(readFileSync("app/(protected)/(siswa)/kelas/[kelasId]/page.tsx", "utf8"), /isLunas \? \(\s*<FullMateriSection/);
});
