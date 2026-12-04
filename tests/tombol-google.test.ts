/**
 * Tombol "Masuk dengan Google" harus muncul tanpa refresh, dan tidak boleh
 * menyisakan area kosong saat skrip Google gagal dimuat.
 *
 * Jalankan: npm test
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { describe, it, mock } from "node:test";
import { buatPemuatGis, pasangTombolGis, type StatusGis } from "@/lib/shared/googleGis";

function lingkunganUji() {
  let api: string | undefined;
  const skrip: { selesai: () => void; gagal: () => void; dibuang: boolean }[] = [];
  const pemuat = buatPemuatGis<string>({
    ambil: () => api,
    pasangSkrip: (selesai, gagal) => {
      const s = { selesai, gagal, dibuang: false };
      skrip.push(s);
      return () => {
        s.dibuang = true;
      };
    },
  });
  return {
    pemuat,
    skrip,
    selesaikan: (i = skrip.length - 1) => {
      api = "gis";
      skrip[i].selesai();
    },
  };
}

function pasang(pemuat: ReturnType<typeof lingkunganUji>["pemuat"]) {
  const render: string[] = [];
  const status: StatusGis[] = [];
  const lepas = pasangTombolGis({
    pemuat,
    batasMs: 1000,
    tampilkan: (api) => void render.push(api),
    onStatus: (s) => status.push(s),
  });
  return { render, status, lepas };
}

const tunggu = () => new Promise((r) => setImmediate(r));

describe("pemuatan tombol Google", () => {
  it("skrip selesai setelah komponen terpasang: tombol dirender saat itu juga", async () => {
    const l = lingkunganUji();
    const k = pasang(l.pemuat);
    await tunggu();
    assert.deepEqual(k.render, []);
    l.selesaikan();
    await tunggu();
    assert.deepEqual(k.render, ["gis"]);
    assert.deepEqual(k.status, ["siap"]);
    k.lepas();
  });

  it("dipasang ulang setelah skrip pernah dimuat (pindah halaman): render lagi tanpa skrip baru", async () => {
    const l = lingkunganUji();
    const pertama = pasang(l.pemuat);
    l.selesaikan();
    await tunggu();
    pertama.lepas();
    const kedua = pasang(l.pemuat);
    await tunggu();
    assert.deepEqual(kedua.render, ["gis"]);
    assert.equal(l.skrip.length, 1);
    kedua.lepas();
  });

  it("dilepas lalu dipasang lagi selagi skrip masih dimuat: hanya yang terpasang yang dirender", async () => {
    const l = lingkunganUji();
    const pertama = pasang(l.pemuat);
    pertama.lepas();
    const kedua = pasang(l.pemuat);
    l.selesaikan();
    await tunggu();
    assert.deepEqual(pertama.render, []);
    assert.deepEqual(kedua.render, ["gis"]);
    assert.equal(l.skrip.length, 1);
    kedua.lepas();
  });

  it("skrip gagal: status gagal; percobaan berikutnya memasang skrip baru", async () => {
    const l = lingkunganUji();
    const pertama = pasang(l.pemuat);
    l.skrip[0].gagal();
    await tunggu();
    assert.deepEqual(pertama.status, ["gagal"]);
    assert.equal(l.skrip[0].dibuang, true);
    pertama.lepas();
    const kedua = pasang(l.pemuat);
    assert.equal(l.skrip.length, 2);
    l.selesaikan();
    await tunggu();
    assert.deepEqual(kedua.render, ["gis"]);
    kedua.lepas();
  });

  it("skrip lambat: lewat batas waktu tampil gagal, tapi tetap dirender bila akhirnya selesai", async () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    try {
      const l = lingkunganUji();
      const k = pasang(l.pemuat);
      mock.timers.tick(1000);
      assert.deepEqual(k.status, ["gagal"]);
      l.selesaikan();
      await tunggu();
      assert.deepEqual(k.render, ["gis"]);
      assert.deepEqual(k.status, ["gagal", "siap"]);
      k.lepas();
    } finally {
      mock.timers.reset();
    }
  });

  it("coba lagi saat skrip menggantung: yang lama dibuang, galat susulannya diabaikan", async () => {
    const l = lingkunganUji();
    const pertama = pasang(l.pemuat);
    pertama.lepas();
    l.pemuat.buang();
    const kedua = pasang(l.pemuat);
    assert.equal(l.skrip[0].dibuang, true);
    assert.equal(l.skrip.length, 2);
    l.skrip[0].gagal();
    assert.equal(l.skrip[1].dibuang, false);
    l.selesaikan(1);
    await tunggu();
    assert.deepEqual(kedua.render, ["gis"]);
    assert.deepEqual(kedua.status, ["siap"]);
    kedua.lepas();
  });

  it("render tombol melempar galat: status gagal, bukan area kosong", async () => {
    const l = lingkunganUji();
    const status: StatusGis[] = [];
    const lepas = pasangTombolGis({
      pemuat: l.pemuat,
      batasMs: 1000,
      tampilkan: () => {
        throw new Error("rusak");
      },
      onStatus: (s) => status.push(s),
    });
    l.selesaikan();
    await tunggu();
    assert.deepEqual(status, ["gagal"]);
    lepas();
  });
});

/** react-dom/server menolak kondisi "react-server" runner tes: render di proses terpisah. */
function render(berkas: string, props: unknown, env: Record<string, string> = {}): string {
  const kode = `
    const React = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const mod = await import(process.argv[1]);
    const K = typeof mod.default === "function" ? mod.default : mod.default.default;
    process.stdout.write(renderToStaticMarkup(React.createElement(K, JSON.parse(process.argv[2]))));
  `;
  return execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", kode, berkas, JSON.stringify(props)], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: { ...process.env, NODE_OPTIONS: "", ...env },
  });
}

describe("tampilan tombol Google", () => {
  const STATUS = "./components/auth/StatusTombolGoogle.tsx";

  it("gagal: ada pesan dan tombol coba lagi yang tidak mengirim form login", () => {
    const html = render(STATUS, { status: "gagal" });
    assert.match(html, /Tombol Google belum bisa dimuat/);
    assert.match(html, /<button type="button"[^>]*>Coba lagi<\/button>/);
  });

  it("memuat: ada keterangan; siap: tidak menambah apa pun", () => {
    assert.match(render(STATUS, { status: "memuat" }), /Memuat tombol Google/);
    assert.equal(render(STATUS, { status: "siap" }), "");
  });

  it("HTML server selalu keadaan memuat (sama dengan render pertama di klien)", () => {
    const html = render(
      "./components/auth/GoogleSignInButton.tsx",
      { text: "signin_with" },
      { NEXT_PUBLIC_GOOGLE_CLIENT_ID: "uji.apps.googleusercontent.com" },
    );
    assert.match(html, /Memuat tombol Google/);
  });
});
