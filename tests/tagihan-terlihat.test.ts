/**
 * Tagihan Paket Latihan 'menunggu' terlihat di sisi siswa: data per pemilik (tautan_bayar hanya untuk yang berlaku), route batal
 * (pemilik, status menunggu berlaku, idempoten), dan tampilan Pembayaran Saya / kartu paket / kartu Dashboard.
 * Supabase TIRUAN; tidak ada SQL baru (latihan_gagalkan_tagihan sudah ada di db/add_latihan_3b2.sql).
 */
import "./helpers/envSupabaseUji";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { before, beforeEach, describe, it } from "node:test";
import { NextRequest } from "next/server";
import { buatFakeSupabase, type Db } from "./_fakeSupabase";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { PAYMENT_EXPIRY_HOURS } from "@/lib/payment/mayarLogic";
import { batasBayarIso, formatBatasBayarWib, tagihanKedaluwarsa } from "@/lib/shared/tagihanMenunggu";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [SISWA, LAIN, PRODUK, P_BERLAKU, P_KEDALUWARSA, P_LUNAS, P_GAGAL, P_LAIN] = [1, 2, 3, 4, 5, 6, 7, 8].map(uuid);
const JAM = 60 * 60 * 1000;
const lalu = (jam: number) => new Date(Date.now() - jam * JAM).toISOString();
const TAUTAN = "https://contoh.myr.id/invoices/rahasia-1";
const TAUTAN_LAMA = "https://contoh.myr.id/invoices/rahasia-lama";

let db: Db;
let fake: ReturnType<typeof buatFakeSupabase>;
let tagihanLib: typeof import("@/lib/payment/tagihanSiswa");
let batalRoute: typeof import("@/app/api/pembayaran/tagihan/batal/route");

const baris = (id: string, lain: Record<string, unknown>) => ({
  id,
  user_id: SISWA,
  item_type: "paket_latihan",
  item_id: PRODUK,
  order_id: `DMT-${id.slice(-3)}`,
  jumlah: 80000,
  status: "menunggu",
  dibuat_pada: lalu(1),
  tautan_bayar: TAUTAN,
  item_snapshot: { nama_paket: "Paket Penalaran Umum" },
  ...lain,
});

before(async () => {
  const { supabaseServer } = await import("@/lib/supabase/server");
  (await import("./helpers/sesiUji")).izinkanSesiUji(supabaseServer);
  Object.assign(supabaseServer as unknown as Record<string, unknown>, {
    from: (t: string) => fake.from(t),
    rpc: (n: string, a: Record<string, unknown>) => fake.rpc(n, a),
  });
  tagihanLib = await import("@/lib/payment/tagihanSiswa");
  batalRoute = await import("@/app/api/pembayaran/tagihan/batal/route");
});

beforeEach(() => {
  db = {
    users: [{ id: SISWA }, { id: LAIN }],
    user_roles: [
      { user_id: SISWA, role_type: "student", status: "active" },
      { user_id: LAIN, role_type: "student", status: "active" },
    ],
    payments: [
      baris(P_BERLAKU, {}),
      baris(P_KEDALUWARSA, { dibuat_pada: lalu(PAYMENT_EXPIRY_HOURS + 2), tautan_bayar: TAUTAN_LAMA }),
      baris(P_LUNAS, { status: "berhasil", tautan_bayar: "https://contoh.myr.id/invoices/lunas" }),
      baris(P_GAGAL, { status: "gagal", tautan_bayar: "https://contoh.myr.id/invoices/gagal" }),
      baris(P_LAIN, { user_id: LAIN, tautan_bayar: "https://contoh.myr.id/invoices/milik-lain" }),
    ],
    lead_rate_limit: [],
  };
  fake = buatFakeSupabase(db, { urut: true });
  // Meniru latihan_gagalkan_tagihan: menunggu -> gagal saja.
  fake.rpcHandlers.latihan_gagalkan_tagihan = (a) => {
    const p = db.payments.find((x) => x.id === a.p_payment_id);
    if (!p) return { data: { status: "tidak_ditemukan" }, error: null };
    if (p.status === "gagal") return { data: { status: "sudah_gagal" }, error: null };
    if (p.status !== "menunggu") return { data: { status: "tidak_diubah", status_pembayaran: p.status }, error: null };
    p.status = "gagal";
    return { data: { status: "ok" }, error: null };
  };
});

describe("hitungan kedaluwarsa", () => {
  it("memakai PAYMENT_EXPIRY_HOURS dari dibuat_pada", () => {
    const dibuat = new Date("2026-12-17T03:00:00Z");
    assert.equal(batasBayarIso(dibuat), new Date(dibuat.getTime() + PAYMENT_EXPIRY_HOURS * JAM).toISOString());
    assert.equal(tagihanKedaluwarsa(dibuat, new Date(dibuat.getTime() + PAYMENT_EXPIRY_HOURS * JAM - 1000)), false);
    assert.equal(tagihanKedaluwarsa(dibuat, new Date(dibuat.getTime() + PAYMENT_EXPIRY_HOURS * JAM + 1000)), true);
  });
  it("batas bayar tampil tanggal-jam WIB", () => {
    assert.equal(formatBatasBayarWib("2026-12-17T07:30:00Z"), "17 Desember 2026, 14.30 WIB");
  });
});

describe("getTagihanMenunggu", () => {
  it("hanya milik user itu, hanya status menunggu; berlaku punya tautan, kedaluwarsa tidak", async () => {
    const hasil = (await tagihanLib.getTagihanMenunggu(SISWA))!;
    assert.deepEqual(hasil.map((t) => t.paymentId).sort(), [P_BERLAKU, P_KEDALUWARSA].sort());
    const berlaku = hasil.find((t) => t.paymentId === P_BERLAKU)!;
    assert.equal(berlaku.kedaluwarsa, false);
    assert.equal(berlaku.tautanBayar, TAUTAN);
    assert.equal(berlaku.namaPaket, "Paket Penalaran Umum");
    assert.equal(berlaku.batasBayar, batasBayarIso(berlaku.dibuatPada));
    const lama = hasil.find((t) => t.paymentId === P_KEDALUWARSA)!;
    assert.equal(lama.kedaluwarsa, true);
    assert.equal(lama.tautanBayar, null);
  });

  it("payload tidak memuat tautan_bayar kedaluwarsa, lunas, gagal, atau milik user lain", async () => {
    const json = JSON.stringify(await tagihanLib.getTagihanMenunggu(SISWA));
    for (const bocor of [TAUTAN_LAMA, "invoices/lunas", "invoices/gagal", "milik-lain"]) assert.ok(!json.includes(bocor), bocor);
    assert.ok(json.includes(TAUTAN));
    assert.ok(!JSON.stringify(await tagihanLib.getTagihanMenunggu(LAIN)).includes(TAUTAN));
  });

  it("membaca tidak menulis: tagihan kedaluwarsa tetap 'menunggu' (tanpa penutupan lazy)", async () => {
    await tagihanLib.getTagihanMenunggu(SISWA);
    assert.equal(db.payments.find((p) => p.id === P_KEDALUWARSA)!.status, "menunggu");
    assert.equal(fake.rpcLog.length, 0);
    assert.equal(fake.log.length, 0);
  });

  it("berlaku tapi belum bertautan (tagihan yatim) dilewati", async () => {
    db.payments.find((p) => p.id === P_BERLAKU)!.tautan_bayar = null;
    const hasil = (await tagihanLib.getTagihanMenunggu(SISWA))!;
    assert.deepEqual(hasil.map((t) => t.paymentId), [P_KEDALUWARSA]);
  });

  it("getTagihanBerlakuRingkas: hanya yang berlaku milik user itu; batas+1 baris supaya 'Lihat semua' bisa diputuskan", async () => {
    const ada = await tagihanLib.getTagihanBerlakuRingkas(SISWA, 3);
    assert.deepEqual(ada.map((t) => t.paymentId), [P_BERLAKU]);
    assert.equal(ada[0].tautanBayar, TAUTAN);
    assert.equal(ada[0].metode, null);
    db.payments.find((p) => p.id === P_BERLAKU)!.status = "gagal";
    assert.deepEqual(await tagihanLib.getTagihanBerlakuRingkas(SISWA, 3), []); // sisanya kedaluwarsa/lunas/gagal
    assert.equal((await tagihanLib.getTagihanBerlakuRingkas(LAIN, 3)).length, 1);
    for (let i = 0; i < 5; i += 1) db.payments.push(baris(uuid(100 + i), { order_id: `DMT-X${i}`, dibuat_pada: lalu(0.1 + i / 100) }));
    assert.equal((await tagihanLib.getTagihanBerlakuRingkas(SISWA, 3)).length, 4);
    assert.equal(fake.log.length, 0, "hanya baca");
  });
});

function batal(paymentId: unknown, peran: "student" | "admin" | "mentor" | null = "student", userId = SISWA) {
  return batalRoute.POST(
    new NextRequest("http://localhost/api/pembayaran/tagihan/batal", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        host: "localhost",
        origin: "http://localhost",
        ...(peran ? { cookie: `${SESSION_COOKIE_NAME}=${createSessionToken({ userId, role: peran as "student" })}` } : {}),
      },
      body: JSON.stringify({ paymentId }),
    }),
  );
}
const statusDb = (id: string) => db.payments.find((p) => p.id === id)!.status;

describe("POST /api/pembayaran/tagihan/batal", () => {
  it("pemilik membatalkan tagihan menunggu berlaku -> gagal lewat latihan_gagalkan_tagihan; respons tanpa cache", async () => {
    const res = await batal(P_BERLAKU);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "private, no-store");
    assert.equal(statusDb(P_BERLAKU), "gagal");
    const c = fake.rpcLog.find((x) => x.nama === "latihan_gagalkan_tagihan")!;
    assert.equal(c.args.p_payment_id, P_BERLAKU);
    assert.equal(c.args.p_alasan, "dibatalkan_siswa");
  });

  it("idempoten: membatalkan dua kali tetap sukses, status tetap gagal", async () => {
    assert.equal((await batal(P_BERLAKU)).status, 200);
    const kedua = await batal(P_BERLAKU);
    assert.equal(kedua.status, 200);
    assert.equal(statusDb(P_BERLAKU), "gagal");
    assert.equal(fake.rpcLog.filter((x) => x.nama === "latihan_gagalkan_tagihan").length, 1);
  });

  it("tagihan milik user lain -> 404, tidak berubah, tidak ada RPC", async () => {
    const res = await batal(P_LAIN);
    assert.equal(res.status, 404);
    assert.equal(statusDb(P_LAIN), "menunggu");
    assert.equal(fake.rpcLog.length, 0);
  });

  it("tagihan kedaluwarsa -> 409, tidak berubah (tanpa penutupan lazy), tidak ada RPC", async () => {
    const res = await batal(P_KEDALUWARSA);
    assert.equal(res.status, 409);
    assert.equal(statusDb(P_KEDALUWARSA), "menunggu");
    assert.equal(fake.rpcLog.length, 0);
  });

  it("tagihan sudah dibayar (berhasil) -> 409 dan tetap berhasil", async () => {
    assert.equal((await batal(P_LUNAS)).status, 409);
    assert.equal(statusDb(P_LUNAS), "berhasil");
    assert.equal(fake.rpcLog.length, 0);
  });

  it("dibayar di sela pemeriksaan dan pembatalan: SQL menolak (tidak_diubah) -> 409, status berhasil tidak ditimpa", async () => {
    fake.rpcHandlers.latihan_gagalkan_tagihan = () => ({ data: { status: "tidak_diubah", status_pembayaran: "berhasil" }, error: null });
    assert.equal((await batal(P_BERLAKU)).status, 409);
    assert.equal(statusDb(P_BERLAKU), "menunggu");
  });

  it("item bukan paket_latihan -> 404; id bukan UUID -> 400; tanpa login -> 401; mentor -> 403", async () => {
    db.payments.find((p) => p.id === P_BERLAKU)!.item_type = "kelas";
    assert.equal((await batal(P_BERLAKU)).status, 404);
    assert.equal((await batal("bukan-uuid")).status, 400);
    assert.equal((await batal(undefined)).status, 400);
    assert.equal((await batal(P_BERLAKU, null)).status, 401);
    assert.equal((await batal(P_BERLAKU, "mentor")).status, 403);
    assert.equal(fake.rpcLog.length, 0);
  });

  it("user lain tidak bisa membatalkan tagihan siswa pertama", async () => {
    assert.equal((await batal(P_BERLAKU, "student", LAIN)).status, 404);
    assert.equal(statusDb(P_BERLAKU), "menunggu");
  });
});

// Dirender di proses terpisah (react-dom/server menolak kondisi "react-server" runner tes).
function render(modul: string, props: unknown, ekspor = "default"): string {
  const kode = `
    const React = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const mod = await import(${JSON.stringify(modul)});
    const Komponen = ${JSON.stringify(ekspor)} === "default" ? (typeof mod.default === "function" ? mod.default : mod.default.default) : mod[${JSON.stringify(ekspor)}];
    process.stdout.write(renderToStaticMarkup(React.createElement(Komponen, JSON.parse(process.argv[1]))));
  `;
  return execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", kode, JSON.stringify(props)], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: { ...process.env, NODE_OPTIONS: "" },
  });
}

const dibuat = lalu(1);
const tagihanBerlaku = {
  paymentId: P_BERLAKU,
  orderId: "DMT-004",
  produkId: PRODUK,
  namaPaket: "Paket Penalaran Umum",
  jumlah: 80000,
  dibuatPada: dibuat,
  batasBayar: batasBayarIso(dibuat),
  kedaluwarsa: false,
  metode: null,
  tautanBayar: TAUTAN,
};
const tagihanLama = { ...tagihanBerlaku, paymentId: P_KEDALUWARSA, orderId: "DMT-005", dibuatPada: lalu(30), batasBayar: batasBayarIso(lalu(30)), kedaluwarsa: true, tautanBayar: null };

describe("tampilan: Pembayaran Saya", () => {
  it("tertutup: nama paket + label 'Menunggu pembayaran' + batas singkat, tombol aria-expanded=false; detail belum ada; di atas teks kebijakan", () => {
    const html = render("@/components/siswa/PembayaranSayaClient", { items: [], tagihan: [tagihanBerlaku] });
    assert.ok(html.includes("Paket Penalaran Umum"));
    assert.ok(html.includes("Menunggu pembayaran") && html.includes("Bayar sebelum") && html.includes("WIB"));
    assert.match(html, /<button[^>]*aria-expanded="false"/);
    for (const detail of ["Lanjutkan pembayaran", "Batalkan tagihan", "DMT-004", "Nomor pesanan", "Rp", TAUTAN, "Metode dan kode bayar"]) {
      assert.ok(!html.includes(detail), `tidak boleh tampil saat tertutup: ${detail}`);
    }
    assert.ok(html.indexOf("Menunggu pembayaran") < html.indexOf("Kalau pembayaranmu bermasalah"), "kartu di bagian paling atas");
  });

  it("terbuka: nominal, nomor pesanan, batas WIB, Lanjutkan (tab baru, noopener), Batalkan; tombol aria-expanded=true", () => {
    const html = render("@/components/siswa/TagihanMenunggu", { t: tagihanBerlaku, onBatal: null, terbukaAwal: true }, "TagihanMenungguItem");
    assert.match(html, /<button[^>]*aria-expanded="true"/);
    assert.ok(html.includes("Nominal") && html.includes("80.000"));
    assert.ok(html.includes("Nomor pesanan") && html.includes("DMT-004"));
    assert.ok(html.includes("Batas bayar") && html.includes("WIB"));
    const jangkar = html.match(/<a [^>]*>/g)!.find((t) => t.includes(TAUTAN))!;
    assert.ok(jangkar, "tautan bayar ada");
    assert.ok(jangkar.includes('target="_blank"') && jangkar.includes('rel="noopener noreferrer"'));
    assert.ok(html.includes("Lanjutkan pembayaran") && html.includes("Batalkan tagihan"));
  });

  it("teks pendamping 'Metode dan kode bayar muncul...' hanya saat metode null; metode terisi ditampilkan tanpa teks itu", () => {
    const tanpa = render("@/components/siswa/TagihanMenunggu", { t: tagihanBerlaku, terbukaAwal: true }, "TagihanMenungguItem");
    assert.ok(tanpa.includes("Metode dan kode bayar muncul setelah kamu memilih metode di halaman pembayaran."));
    const ada = render("@/components/siswa/TagihanMenunggu", { t: { ...tagihanBerlaku, metode: "qris" }, terbukaAwal: true }, "TagihanMenungguItem");
    assert.ok(!ada.includes("Metode dan kode bayar muncul") && ada.includes("qris"));
  });

  it("kedaluwarsa: 'Kedaluwarsa' di riwayat, tanpa tombol bayar dan tanpa tautan di HTML", () => {
    const html = render("@/components/siswa/PembayaranSayaClient", { items: [], tagihan: [tagihanLama] });
    assert.ok(html.includes("Kedaluwarsa"));
    assert.ok(!html.includes("Lanjutkan pembayaran") && !html.includes("Batalkan tagihan") && !html.includes("Menunggu pembayaran"));
    assert.ok(!html.includes("invoices"));
    assert.ok(!html.includes("Belum ada pembayaran yang berhasil"));
  });

  it("tanpa tagihan: tampilan lama tidak berubah; tagihan gagal dimuat -> pesan galat", () => {
    assert.ok(render("@/components/siswa/PembayaranSayaClient", { items: [] }).includes("Belum ada pembayaran yang berhasil"));
    const html = render("@/components/siswa/PembayaranSayaClient", { items: [], tagihan: null });
    assert.ok(html.includes("Gagal memuat tagihanmu"));
  });
});

const katalog = {
  penjualanAktif: true,
  reguler: [
    { id: PRODUK, nama: "Paket Penalaran Umum", cakupan: "subtes", tingkat: "reguler", isi: ["Penalaran Umum"], hargaNormal: 90000, harga: 80000, hemat: 0, dimiliki: false },
  ],
  hots: [],
};

describe("tampilan: KatalogPaket", () => {
  it("tanpa tagihan: tombol 'Beli paket'", () => {
    const html = render("@/components/latihan/KatalogPaket", { katalog, peran: "siswa" });
    assert.ok(html.includes("Beli paket"));
    assert.ok(!html.includes("Lanjutkan pembayaran"));
  });

  it("ada tagihan berlaku untuk paket itu: 'Beli paket' diganti 'Lanjutkan pembayaran' + 'Batalkan tagihan'", () => {
    const html = render("@/components/latihan/KatalogPaket", { katalog, peran: "siswa", tagihan: [tagihanBerlaku] });
    assert.ok(html.includes("Lanjutkan pembayaran") && html.includes("Batalkan tagihan"));
    assert.ok(html.includes(TAUTAN));
    assert.ok(!html.includes("Beli paket"));
  });

  it("tagihan paket lain atau kedaluwarsa tidak mengubah tombol; teks tanpa kata 'berbayar'", () => {
    const html = render("@/components/latihan/KatalogPaket", {
      katalog,
      peran: "siswa",
      tagihan: [{ ...tagihanBerlaku, produkId: uuid(99) }, { ...tagihanBerlaku, kedaluwarsa: true, tautanBayar: null }],
    });
    assert.ok(html.includes("Beli paket") && !html.includes("Lanjutkan pembayaran"));
    assert.ok(!/berbayar/i.test(html));
  });

  it("sumber: server tetap membalas tagihan_menunggu -> pesan + tautan ke Pembayaran Saya", async () => {
    const { readFileSync } = await import("node:fs");
    const s = readFileSync("components/latihan/KatalogPaket.tsx", "utf8");
    assert.ok(s.includes('json?.status === "tagihan_menunggu"'));
    assert.ok(s.includes("Kamu masih punya tagihan yang belum dibayar."));
    assert.ok(s.includes('href="/pembayaran"') && s.includes("Buka Pembayaran Saya"));
  });
});

describe("tampilan: kartu Latihan di Dashboard", () => {
  const dasar = { kuota: { sisa: 3, batas: 5 }, berjalan: null, tawarkan: true };
  const banyak = (n: number) => Array.from({ length: n }, (_, i) => ({ ...tagihanBerlaku, paymentId: uuid(200 + i), orderId: `DMT-D${i}`, namaPaket: `Paket ${i + 1}` }));

  it("tanpa tagihan: tidak ada baris; satu tagihan: tertutup (nama + label), tanpa 'Lihat semua'", () => {
    assert.ok(!render("@/components/latihan/KartuLatihan", dasar).includes("Menunggu pembayaran"));
    const html = render("@/components/latihan/KartuLatihan", { ...dasar, tagihanMenunggu: banyak(1) });
    assert.ok(html.includes("Paket 1") && html.includes("Menunggu pembayaran"));
    assert.ok(!html.includes("Lanjutkan pembayaran") && !html.includes("Lihat semua"));
  });

  it("maksimal 3 tagihan; lebih dari 3 -> tautan 'Lihat semua' ke Pembayaran Saya; tepat 3 -> tanpa tautan itu", () => {
    const empat = render("@/components/latihan/KartuLatihan", { ...dasar, tagihanMenunggu: banyak(4) });
    assert.ok(empat.includes("Paket 1") && empat.includes("Paket 3") && !empat.includes("Paket 4"));
    assert.ok(empat.includes("Lihat semua") && empat.includes('href="/pembayaran"'));
    const tiga = render("@/components/latihan/KartuLatihan", { ...dasar, tagihanMenunggu: banyak(3) });
    assert.ok(tiga.includes("Paket 3") && !tiga.includes("Lihat semua"));
  });
});

describe("tagihan berlaku tampil di dashboard terlepas dari penjualan_aktif", () => {
  const dasar = { kuota: { sisa: 3, batas: 5 }, berjalan: null };
  const banyak = (n: number) => Array.from({ length: n }, (_, i) => ({ ...tagihanBerlaku, paymentId: uuid(300 + i), orderId: `DMT-K${i}`, namaPaket: `Paket K${i + 1}` }));

  it("penjualan OFF (kartu tanpa penawaran paket) + tagihan berlaku -> baris tampil di kartu Latihan", () => {
    const html = render("@/components/latihan/KartuLatihan", { ...dasar, tawarkan: false, tagihanMenunggu: banyak(1) });
    assert.ok(html.includes("Paket K1") && html.includes("Menunggu pembayaran"));
  });

  it("tanpa kartu Latihan: kartu mandiri 'Tagihan menunggu pembayaran' tampil; kosong -> tidak ada apa pun", () => {
    const html = render("@/components/siswa/TagihanMenunggu", { tagihan: banyak(2) }, "KartuTagihanMandiri");
    assert.ok(html.includes("Tagihan menunggu pembayaran") && html.includes("Paket K1") && html.includes("Paket K2"));
    assert.equal(render("@/components/siswa/TagihanMenunggu", { tagihan: [] }, "KartuTagihanMandiri"), "");
  });

  it("Admin (tautanSemua null): maksimal 3 tanpa tautan 'Lihat semua' ke halaman yang tidak ia punya", () => {
    const html = render("@/components/siswa/TagihanMenunggu", { tagihan: banyak(4), tautanSemua: null }, "KartuTagihanMandiri");
    assert.ok(html.includes("Paket K3") && !html.includes("Paket K4") && !html.includes("Lihat semua"));
  });

  it("tagihan uji admin (snapshot uji_admin) tidak disaring di kedua pembacaan", async () => {
    db.payments.find((p) => p.id === P_BERLAKU)!.item_snapshot = { nama_paket: "Paket Uji", uji_admin: true };
    assert.deepEqual((await tagihanLib.getTagihanBerlakuRingkas(SISWA, 3)).map((t) => t.namaPaket), ["Paket Uji"]);
    assert.ok((await tagihanLib.getTagihanMenunggu(SISWA))!.some((t) => t.paymentId === P_BERLAKU));
  });

  it("sumber: halaman dashboard siswa memanggil pembacaan tanpa syarat saklar/penjualan; Admin juga membacanya", async () => {
    const { readFileSync } = await import("node:fs");
    const siswa = readFileSync("app/(protected)/dashboard/siswa/page.tsx", "utf8");
    assert.ok(siswa.includes("getTagihanBerlakuRingkas(session.userId, 3),"));
    assert.ok(!/isLatihanSiswaAktif\(\)\s*\?\s*getTagihanBerlakuRingkas/.test(siswa) && !/penjualan/i.test(siswa.replace(/\/\/.*$/gm, "")));
    assert.ok(readFileSync("app/(protected)/dashboard/admin/page.tsx", "utf8").includes("getTagihanBerlakuRingkas(session.userId, 3)"));
  });
});
