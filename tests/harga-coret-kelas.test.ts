/**
 * Harga coret kelas (tampilan pemasaran) dan chip semua subtes di detail kelas.
 *
 * Jalankan: npm test
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { hargaCoretTampil } from "@/lib/shared/hargaCoret";
import { hargaMulaiDari } from "@/lib/shared/hargaSesi";
import { ringkasanHargaKartu } from "@/lib/shared/kartuHargaMulai";
import { formatRupiah } from "@/lib/shared/kelasDiskon";
import { namaSubtesKelas } from "@/lib/silabus/subtesPaket";
import { ADA_PGLITE, buatDbSkema, jalankanPatch } from "./helpers/pgliteSkema";

const dasar = {
  mulaiDari: false,
  tipeKelas: "private",
  modeKelas: "online",
  harga: 800000,
  hargaSetelahDiskon: 640000,
  jumlahSesi: 8,
};

describe("hargaCoretTampil", () => {
  it("harga paket: tampil hanya bila lebih besar dari harga yang tampil", () => {
    for (const tidak of [null, undefined, 0, -1, 1.5, 100000, 640000]) {
      assert.equal(hargaCoretTampil({ ...dasar, hargaCoret: tidak }), null, String(tidak));
    }
    assert.equal(hargaCoretTampil({ ...dasar, hargaCoret: 900000 }), 900000);
  });

  it("Mulai dari: dihitung dengan aturan yang sama (1 sesi), bukan angka paket", () => {
    const acuan = hargaMulaiDari({ hargaNormal: 1200000, hargaAktif: 1200000, jumlahSesiKelas: 8 });
    assert.ok(acuan.valid);
    assert.equal(hargaCoretTampil({ ...dasar, mulaiDari: true, hargaCoret: 1200000 }), acuan.harga);
    assert.equal(hargaCoretTampil({ ...dasar, mulaiDari: true, hargaCoret: 100000 }), null);
    // Sama dengan harga tercantum dan tanpa diskon: "Mulai dari" sama, jadi tidak tampil.
    assert.equal(hargaCoretTampil({ ...dasar, mulaiDari: true, hargaSetelahDiskon: 800000, hargaCoret: 800000 }), null);
    const r = ringkasanHargaKartu({ aktif: true, ...dasar, hargaCoret: 1200000 });
    assert.equal(r?.mulaiCoret, formatRupiah(acuan.harga));
    assert.equal(ringkasanHargaKartu({ aktif: true, ...dasar })?.mulaiCoret, undefined);
    assert.equal(r?.mulaiDari, ringkasanHargaKartu({ aktif: true, ...dasar })?.mulaiDari);
  });
});

describe("harga coret hanya tampilan", () => {
  it("tidak disebut di pembayaran, checkout, honor, promo, riwayat, atau laporan", () => {
    const berkas = (akar: string): string[] =>
      statSync(akar).isDirectory() ? readdirSync(akar).flatMap((f) => berkas(join(akar, f))) : [akar];
    const semua = ["app", "lib", "components"].flatMap(berkas);
    const terlarang = semua.filter((f) => /payment|checkout|honor|mayar|promo|riwayat|sales|analytics|kupon|referral/i.test(f));
    assert.ok(terlarang.length > 20);
    for (const f of terlarang) assert.doesNotMatch(readFileSync(f, "utf8"), /harga_coret|hargaCoret/, f);
  });
});

describe("validasi server", () => {
  it("menolak nilai tidak valid, menerima kosong dan nilai lebih besar; tidak dikirim = tidak diubah", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL ||= "http://supabase.test";
    process.env.SUPABASE_SERVICE_ROLE_KEY ||= "kunci-uji";
    const { validateKelasInput } = await import("@/lib/admin/validateKelasInput");
    const body = {
      nama: "Kelas Uji",
      programKategori: "snbt" as const,
      tingkatKelas: "kelas_12" as const,
      tipeKelas: "grouping" as const,
      modePembelajaran: "online" as const,
      jumlahSesi: 8,
      harga: 800000,
    };
    for (const salah of [0, 800000, 500000, -5, "abc", 900000.5]) {
      const h = await validateKelasInput({ ...body, hargaCoret: salah });
      assert.ok(!h.ok && /Harga coret/.test(h.error), `${salah}: ${JSON.stringify(h)}`);
    }
    for (const [masuk, simpan] of [[900000, 900000], [null, null], ["", null]] as const) {
      const h = await validateKelasInput({ ...body, hargaCoret: masuk });
      assert.ok(h.ok, JSON.stringify(h));
      assert.equal(h.data.harga_coret, simpan);
      assert.equal(h.data.harga, 800000);
    }
    const tanpa = await validateKelasInput(body);
    assert.ok(tanpa.ok && !("harga_coret" in tanpa.data));
  });
});

describe("chip subtes detail kelas", () => {
  const render = (nama: string[]) =>
    execFileSync(
      process.execPath,
      [
        "--import",
        "tsx",
        "-e",
        `const React=require("react");const{renderToStaticMarkup}=require("react-dom/server");
         const H=require("./components/program/DetailKelasHeader.tsx");const C=H.default.default||H.default;
         process.stdout.write(renderToStaticMarkup(React.createElement(C,{nama:"K",modePembelajaran:"online",
         tipeKelasLabel:"Private",subtesNama:${JSON.stringify(nama)},tingkatKelasLabel:"Kelas 12",hargaSlot:null})));`,
      ],
      { encoding: "utf8" },
    );

  it("3 subtes = 3 chip berurutan; 1 subtes = 1 chip; urutan = pool", () => {
    const tiga = namaSubtesKelas([{ nama: "Zeta" }, { nama: "Alfa" }, { nama: "Mu" }], "Zeta");
    const html = render(tiga);
    const posisi = tiga.map((n) => html.indexOf(`>${n}<`));
    assert.ok(posisi.every((p) => p > 0) && posisi[0] < posisi[1] && posisi[1] < posisi[2], html);
    assert.equal(render(namaSubtesKelas([], "Zeta")).match(/>Zeta</g)?.length, 1);
    assert.match(readFileSync("app/program/kelas/[kelasId]/page.tsx", "utf8"), /subtesNama=\{chipSubtes\}/);
  });
});

describe("db/harga_coret_kelas.sql", { skip: !ADA_PGLITE }, () => {
  it("aditif, idempoten, CHECK, dan rollback", async () => {
    const db = await buatDbSkema();
    await jalankanPatch(db, "db/harga_coret_kelas_rollback.sql");
    await jalankanPatch(db, "db/harga_coret_kelas.sql");
    await jalankanPatch(db, "db/harga_coret_kelas.sql");
    const kolom = await db.query<{ is_nullable: string }>(
      "SELECT is_nullable FROM information_schema.columns WHERE table_name = 'kelas' AND column_name = 'harga_coret'",
    );
    assert.deepEqual(kolom.rows, [{ is_nullable: "YES" }]);
    const cek = await db.query("SELECT 1 FROM pg_constraint WHERE conname = 'kelas_harga_coret_positif'");
    assert.equal(cek.rows.length, 1);
    await db.close();
  });
});

describe("penjaga kartu 'Mulai dari' (saklar SESI_PILIHAN_AKTIF hidup)", () => {
  const kartu = (hargaCoret: number | null) =>
    execFileSync(
      process.execPath,
      [
        "--import",
        "tsx",
        "-e",
        `const React=require("react");const{renderToStaticMarkup}=require("react-dom/server");
         const M=require("./components/program/KelasCardMeta.tsx");const C=M.default.default||M.default;
         const item={id:"k",nama:"K",tipeKelas:"private",tipeKelasLabel:"Private",modePembelajaran:"online",harga:899000,
         hargaSetelahDiskon:899000,diskonPersen:0,jumlahSesi:10,deskripsi:null,kapasitasInfo:{penuh:false},linkLynkid:null,
         hargaCoret:${hargaCoret}};
         process.stdout.write(renderToStaticMarkup(React.createElement(C,{item,sessionRole:null})));`,
      ],
      { encoding: "utf8", env: { ...process.env, SESI_PILIHAN_AKTIF: "true" } },
    );
  // Kelas gaya persis seperti sebelum harga coret ada.
  const TEBAL = '<span class="font-bold whitespace-nowrap text-[#081EEA] text-xl">Rp102.000</span>';
  const periksa = (html: string) => {
    assert.ok(html.includes(">Mulai dari</span>"), html);
    assert.ok(html.includes(TEBAL), html);
    assert.ok(html.includes("Makin banyak sesi, makin hemat"), html);
    assert.ok(!html.includes("Rp899.000"), "total paket tidak boleh tampil di kartu tanpa diskon");
  };

  it("tanpa harga coret: per sesi termurah, gaya tebal primary, tanpa coretan", () => {
    const html = kartu(null);
    periksa(html);
    assert.ok(!html.includes("line-through"), html);
  });

  it("dengan harga coret: sama, ditambah angka coret lebih besar di kiri harga", () => {
    const html = kartu(1999000);
    periksa(html);
    const coret = html.match(/line-through">Rp([\d.]+)</);
    assert.ok(coret, html);
    assert.ok(Number(coret[1].replace(/\./g, "")) > 102000, coret[1]);
    assert.ok(html.indexOf("line-through") < html.indexOf(TEBAL));
  });
});
