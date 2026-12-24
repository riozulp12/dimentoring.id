/** Sinkron Google Sheets: klasifikasi, kolom, pengaman nama tab, dan rute cron. Tanpa panggilan Google sungguhan. */
import "./helpers/envSupabaseUji";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, describe, it } from "node:test";
import { NextRequest } from "next/server";
import {
  KOLOM_TAB,
  TAB_SINKRON,
  pastikanTabSinkron,
  susunTab,
  type DataSinkron,
  type TabSinkron,
} from "@/lib/shared/sinkronSheets";
import { ambilToken, hurufKolom, tulisSpreadsheet } from "@/lib/sinkron/googleSheets";
import { GET } from "@/app/api/cron/sinkron-sheets/route";

const KINI = new Date("2026-12-24T02:00:00Z");

const user = (id: string, lain: Partial<DataSinkron["users"][number]> = {}): DataSinkron["users"][number] => ({
  id,
  email: `${id}@contoh.invalid`,
  nama: id,
  no_wa: null,
  tingkat_kelas: null,
  sub_status: null,
  created_at: "2026-12-01T20:00:00Z",
  kode_referral: null,
  utm_source: null,
  ...lain,
});
const siswa = (user_id: string) => ({ user_id, role_type: "student", status: "active" });
const bayar = (user_id: string, item_type: string, jumlah = 100000, item_id = "x") => ({
  user_id,
  item_type,
  item_id,
  jumlah,
  tanggal_lunas: "2026-12-03T00:00:00Z",
  dibuat_pada: "2026-12-02T00:00:00Z",
});
const daftar = (user_id: string, lain: Partial<DataSinkron["enrollment"][number]> = {}) => ({
  id: `e-${user_id}`,
  user_id,
  kelas_id: "k1",
  tanggal_daftar: "2026-12-04T00:00:00Z",
  sumber: "checkout",
  nominal_dibayar: null,
  alasan_keluar: null,
  tanggal_keluar: null,
  ...lain,
});
const data = (isi: Partial<DataSinkron>): DataSinkron => ({
  users: [],
  peran: [],
  pembayaran: [],
  enrollment: [],
  kelas: [{ id: "k1", nama: "Kelas Uji" }],
  paket: [{ id: "p1", nama: "Paket Uji" }],
  leads: [],
  asesmen: [],
  mentor: [],
  referral: [],
  ...isi,
});
const emailPerTab = (d: DataSinkron) =>
  Object.fromEntries(
    Object.entries(susunTab(d, KINI).tab).map(([t, baris]) => [t, baris.map((b) => String(b[0]).split("@")[0]).sort()]),
  );
const kolom = (t: TabSinkron, baris: (string | number)[]) => Object.fromEntries(KOLOM_TAB[t].map((k, i) => [k, baris[i]]));

describe("klasifikasi tab", () => {
  it("prioritas, refund-saja, tanpa peran, latihan saja vs kelas+latihan, daftar manual", () => {
    const hasil = emailPerTab(
      data({
        users: ["kelas", "keduanya", "latihan", "refund", "baru", "tanpaperan", "manual", "manualrefund", "tryout"].map(
          (id) => user(id),
        ),
        peran: ["kelas", "keduanya", "latihan", "refund", "baru", "manual", "manualrefund", "tryout"].map(siswa),
        // 'refund' hanya punya pembayaran refunded: tidak masuk daftar pembayaran berhasil.
        pembayaran: [
          bayar("kelas", "kelas"),
          bayar("keduanya", "kelas"),
          bayar("keduanya", "paket_latihan"),
          bayar("latihan", "paket_latihan"),
          bayar("tryout", "tryout"),
        ],
        enrollment: [
          daftar("kelas"),
          daftar("keduanya"),
          daftar("manual", { sumber: "manual" }),
          daftar("manualrefund", { sumber: "manual", alasan_keluar: "refund" }),
        ],
      }),
    );
    assert.deepEqual(hasil, {
      Aktif: ["keduanya", "kelas", "manual"],
      "Pembeli Latihan": ["latihan"],
      "Belum Bayar": ["baru", "manualrefund", "refund"],
      "Belum Lengkap": ["tanpaperan"],
    });
  });

  it("admin, mentor, akun uji, dan akun dianonimkan dikecualikan", () => {
    const { tab: hasil, tidakMasuk } = susunTab(
      data({
        users: [
          user("admin"),
          user("mentor"),
          user("pending"),
          user("uji", { email: "uji@example.com" }),
          user("anonim", { dianonimkan_pada: "2026-12-20T00:00:00Z" }),
          user("anonim2", { email: "dihapus+x@anonim.invalid" }),
        ],
        peran: [
          { user_id: "admin", role_type: "admin", status: "active" },
          { user_id: "mentor", role_type: "mentor", status: "active" },
          { user_id: "pending", role_type: "mentor", status: "pending" },
          siswa("mentor"),
        ],
        pembayaran: [bayar("mentor", "paket_latihan")],
      }),
      KINI,
    );
    assert.deepEqual(Object.values(hasil).flat(), []);
    assert.deepEqual(tidakMasuk, { hanyaTryout: 0, kelasTanpaEnrollment: 0 });
  });
});

describe("akun yang tidak masuk tab", () => {
  it("menghitung pembeli tryout saja dan pembayaran kelas tanpa enrollment, tanpa menulisnya", () => {
    const { tab, tidakMasuk } = susunTab(
      data({
        users: [user("tryout"), user("yatim"), user("yatimlatihan"), user("campur")],
        peran: ["tryout", "yatim", "yatimlatihan", "campur"].map(siswa),
        pembayaran: [
          bayar("tryout", "tryout"),
          bayar("yatim", "kelas"),
          bayar("yatimlatihan", "kelas"),
          bayar("yatimlatihan", "paket_latihan"),
          bayar("campur", "tryout"),
          bayar("campur", "lainnya"),
        ],
      }),
      KINI,
    );
    assert.deepEqual(tidakMasuk, { hanyaTryout: 1, kelasTanpaEnrollment: 2 });
    assert.equal(Object.values(tab).flat().length, 1); // yatimlatihan tetap di Pembeli Latihan
  });
});

describe("pemetaan kolom", () => {
  it("Aktif: nilai semua kolom; nomor WA apa adanya; total angka", () => {
    const d = data({
      users: [
        user("a", { no_wa: "081200000001", tingkat_kelas: "kelas_12", kode_referral: "KODE1", utm_source: "ig" }),
        user("m", { nama: "Mentor Uji", kode_referral: "AJAK1" }),
      ],
      peran: [siswa("a"), { user_id: "m", role_type: "mentor", status: "active" }],
      pembayaran: [bayar("a", "kelas", 150000), bayar("a", "paket_latihan", 50000, "p1")],
      enrollment: [daftar("a")],
      leads: [
        {
          user_id: null,
          no_wa: "6281200000001",
          utm_source: "x",
          utm_medium: "cpc",
          utm_content: "iklan1",
          consent_wa: true,
        },
      ],
      asesmen: [{ user_id: "a", utm_medium: null }],
      mentor: [{ mentorId: "m", enrollmentId: "e-a" }],
      referral: [{ referrer_id: "m", referee_id: "a" }],
    });
    assert.deepEqual(kolom("Aktif", susunTab(d, KINI).tab.Aktif[0]), {
      Email: "a@contoh.invalid",
      Nama: "a",
      "No WA": "081200000001",
      Jenjang: "Kelas 12",
      "Tanggal Daftar": "2026-12-02",
      "Kode Referral Milik Akun": "KODE1",
      "Diajak Oleh (Kode Referral)": "AJAK1",
      "UTM Source": "ig",
      "UTM Medium": "cpc",
      "UTM Content": "iklan1",
      "Sudah Isi Asesmen": "Ya",
      "Persetujuan Dihubungi": "Ya",
      Diperbarui: "2026-12-24 09:00 WIB",
      "Kelas / Paket Terakhir": "Kelas Uji",
      "Tanggal Bayar Pertama": "2026-12-03",
      "Total Dibayar": 200000,
      Mentor: "Mentor Uji",
    });
  });

  it("tiap baris selebar header; nilai kosong tetap kosong", () => {
    const { tab: hasil } = susunTab(
      data({
        users: [user("l"), user("b"), user("t")],
        peran: [siswa("l"), siswa("b")],
        pembayaran: [bayar("l", "paket_latihan", 50000, "p1")],
      }),
      KINI,
    );
    for (const t of TAB_SINKRON) for (const b of hasil[t]) assert.equal(b.length, KOLOM_TAB[t].length, t);
    assert.equal(kolom("Pembeli Latihan", hasil["Pembeli Latihan"][0])["Kelas / Paket Terakhir"], "Paket Uji");
    const b = kolom("Belum Bayar", hasil["Belum Bayar"][0]);
    assert.equal(b["No WA"], "");
    assert.equal(b["Diajak Oleh (Kode Referral)"], "");
    assert.equal(b["Persetujuan Dihubungi"], "Belum dicatat");
    assert.equal(b["Sudah Isi Asesmen"], "Tidak");
  });

  it("tidak ada kolom sekolah, kota, tujuan PTN, orang tua, skor, atau NISN", () => {
    for (const k of Object.values(KOLOM_TAB).flat()) assert.doesNotMatch(k, /sekolah|kota|ptn|prodi|ortu|orang tua|skor|nilai|nisn/i);
  });
});

describe("pengaman nama tab dan penulisan", () => {
  const asli = globalThis.fetch;
  after(() => {
    globalThis.fetch = asli;
  });

  it("hanya empat tab sinkron; tab milik tim ditolak tanpa memanggil Google", async () => {
    for (const t of TAB_SINKRON) assert.equal(pastikanTabSinkron(t), t);
    let panggilan = 0;
    globalThis.fetch = (async () => {
      panggilan++;
      return new Response("{}");
    }) as typeof fetch;
    for (const nama of ["Data Leads", "Data Siswa", "Petunjuk", "aktif", "Aktif!A1", ""]) {
      assert.throws(() => pastikanTabSinkron(nama), /bukan tab sinkron/);
      await assert.rejects(tulisSpreadsheet("t", "id", { [nama]: [["x"]] }), /bukan tab sinkron/);
    }
    assert.equal(panggilan, 0);
  });

  it("membuat tab yang belum ada, menulis RAW, lalu membersihkan sisa", async () => {
    const jejak: { method: string; url: string; body: string }[] = [];
    let dibuat = false;
    const lembar = (title: string) => ({ properties: { title, gridProperties: { rowCount: 5, columnCount: 4 } } });
    globalThis.fetch = (async (url: string, opsi: RequestInit) => {
      jejak.push({ method: opsi.method!, url: decodeURIComponent(url), body: String(opsi.body ?? "") });
      if (url.includes(":batchUpdate")) dibuat = true;
      return Response.json({ sheets: [lembar("Data Siswa"), ...(dibuat ? [lembar("Aktif")] : [])] });
    }) as typeof fetch;
    await tulisSpreadsheet("t", "id", { Aktif: [["Email", "Nama"], ["a@contoh.invalid", "=1+1"]] });
    assert.deepEqual(
      jejak.map((j) => j.method),
      ["GET", "POST", "GET", "PUT", "POST"],
    );
    assert.match(jejak[3].url, /\/values\/'Aktif'!A1\?valueInputOption=RAW$/);
    assert.deepEqual(JSON.parse(jejak[4].body), { ranges: ["'Aktif'!A3:D5", "'Aktif'!C1:D2"] });
    for (const j of jejak.slice(1)) assert.doesNotMatch(j.url + j.body, /Data Siswa|Data Leads|Petunjuk/);
    assert.equal(hurufKolom(27), "AA");
  });

  it("token: JWT ditandatangani dari kredensial; galat tidak membocorkan isinya", async () => {
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const kred = { client_email: "robot@contoh.invalid", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) };
    globalThis.fetch = (async (_: string, opsi: RequestInit) => {
      assert.equal(String(opsi.body).includes("assertion="), true);
      return Response.json({ access_token: "tkn" });
    }) as typeof fetch;
    assert.equal(await ambilToken(JSON.stringify(kred)), "tkn");
    await assert.rejects(ambilToken("{rahasia"), (e: Error) => !e.message.includes("rahasia"));
  });
});

describe("rute cron", () => {
  const panggil = (auth?: string) =>
    GET(new NextRequest("http://uji/api/cron/sinkron-sheets", { headers: auth ? { authorization: auth } : {} }));
  const NAMA = ["CRON_SECRET", "GOOGLE_SERVICE_ACCOUNT_JSON", "SHEETS_ID_LEADS", "SHEETS_ID_SISWA"];

  it("500 menyebut nama variabel yang kurang, 401 untuk rahasia salah", async () => {
    for (const v of NAMA) delete process.env[v];
    const kosong = await panggil();
    assert.equal(kosong.status, 500);
    for (const v of NAMA) assert.match((await kosong.clone().json()).error, new RegExp(v));
    process.env.CRON_SECRET = "rahasia-uji";
    assert.equal((await panggil()).status, 401);
    assert.equal((await panggil("Bearer salah")).status, 401);
    const kurang = await panggil("Bearer rahasia-uji");
    assert.equal(kurang.status, 500);
    const pesan = (await kurang.json()).error;
    assert.match(pesan, /SHEETS_ID_SISWA/);
    assert.doesNotMatch(pesan, /rahasia-uji|CRON_SECRET/);
    delete process.env.CRON_SECRET;
  });

  it("jadwal Vercel Cron 09.00 WIB", () => {
    assert.deepEqual(JSON.parse(readFileSync("vercel.json", "utf8")).crons, [
      { path: "/api/cron/sinkron-sheets", schedule: "0 2 * * *" },
    ]);
  });
});
