/**
 * Latihan Siswa B2 — halaman siswa & paywall: saklar (404 + menu tersembunyi), logout,
 * alur klien (klaim sebelum mulai, kuota habis), dan HTML layar latihan.
 *
 * Jalankan: npm test
 */
import "./helpers/envSupabaseUji";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { posix } from "node:path";
import { describe, it } from "node:test";
import { NextRequest } from "next/server";
import { menuSidebar } from "@/components/dashboard/sidebarMenuConfig";
import { COOKIE_ANON_LATIHAN } from "@/lib/latihan/identitas";
import type { SoalMuatan } from "@/lib/latihan/muatan";
import { barisIsi, buatAlurLatihan, jawabanLengkap, kondisiKartu, tafsirMulai } from "@/lib/shared/latihan/klien";
import { proxy } from "@/proxy";

const denganFlag = async <T>(nilai: string | undefined, jalan: () => T | Promise<T>): Promise<T> => {
  const lama = process.env.LATIHAN_SISWA_AKTIF;
  if (nilai === undefined) delete process.env.LATIHAN_SISWA_AKTIF;
  else process.env.LATIHAN_SISWA_AKTIF = nilai;
  try {
    return await jalan();
  } finally {
    process.env.LATIHAN_SISWA_AKTIF = lama;
  }
};

/** react-dom/server menolak kondisi "react-server" runner tes: render di proses terpisah. */
function render(berkas: string, props: unknown, env: Record<string, string> = {}): string {
  const kode = `
    (await import("node:module")).default._extensions[".css"] = () => {};
    const React = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const R = await import("next/dist/shared/lib/app-router-context.shared-runtime.js");
    const konteks = (R.default ?? R).AppRouterContext;
    const mod = await import(process.argv[1]);
    const K = typeof mod.default === "function" ? mod.default : mod.default.default;
    process.stdout.write(renderToStaticMarkup(
      React.createElement(konteks.Provider, { value: {} }, React.createElement(K, JSON.parse(process.argv[2])))));
  `;
  return execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", kode, berkas, JSON.stringify(props)], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: { ...process.env, NODE_OPTIONS: "", ...env },
  });
}

describe("flag mati", () => {
  const lewat = (path: string) => proxy(new NextRequest(`http://localhost${path}`));
  const RUTE = ["/latihan", "/latihan/paket", "/latihan/00000000-0000-4000-8000-000000000001", "/latihan-soal", "/latihan-soal/x"];

  it("proxy mengalihkan semua /latihan* ke halaman 404; halaman lain tidak tersentuh", async () => {
    await denganFlag(undefined, () => {
      for (const p of RUTE) assert.match(lewat(p).headers.get("x-middleware-rewrite") ?? "", /\/_tidak-ditemukan$/, p);
      for (const p of ["/", "/program", "/latihan-lain"]) assert.equal(lewat(p).headers.get("x-middleware-rewrite"), null, p);
    });
    await denganFlag("true", () => {
      for (const p of RUTE) assert.equal(lewat(p).headers.get("x-middleware-rewrite"), null, p);
    });
  });

  // Halaman tidak bisa diimpor di runner (kondisi react-server vs komponen klien): periksa sumbernya.
  it("setiap halaman latihan memanggil notFound() sebelum membaca apa pun", () => {
    for (const berkas of [
      "app/latihan/page.tsx",
      "app/latihan/[sesiId]/page.tsx",
      "app/latihan/paket/page.tsx",
      "app/latihan/subtes/page.tsx",
      "app/(protected)/(siswa)/latihan-soal/subtes/page.tsx",
      "app/(protected)/(siswa)/latihan-soal/page.tsx",
      "app/(protected)/(siswa)/latihan-soal/[sesiId]/page.tsx",
    ]) {
      const badan = readFileSync(berkas, "utf8").split("export default async function")[1] ?? "";
      const penjaga = badan.indexOf("if (!isLatihanSiswaAktif()) notFound();");
      assert.ok(penjaga >= 0 && penjaga < badan.indexOf("await "), berkas);
      // Tanpa ini build saat flag mati memanggang 404 statis yang tidak ikut saklar.
      assert.match(readFileSync(berkas, "utf8"), /^export const dynamic = "force-dynamic";/m, berkas);
    }
  });

  it("menu sidebar siswa 'Latihan Soal' hanya ada bila flag menyala", () => {
    const item = (aktif: boolean) => menuSidebar("siswa", { latihanAktif: aktif }).flatMap((g) => g.items);
    assert.ok(!item(false).some((i) => i.href === "/latihan-soal"));
    assert.deepEqual(item(true).filter((i) => i.href === "/latihan-soal").map((i) => i.label), ["Latihan Soal"]);
    for (const role of ["mentor", "admin"] as const) {
      assert.ok(!menuSidebar(role, { latihanAktif: true }).flatMap((g) => g.items).some((i) => i.href === "/latihan-soal"));
    }
    assert.match(readFileSync("app/(protected)/layout.tsx", "utf8"), /latihanAktif=\{isLatihanSiswaAktif\(\)\}/);
    assert.match(readFileSync("components/dashboard/sidebar.tsx", "utf8"), /menuSidebar\(role, \{ latihanAktif \}\)/);
  });

  it("tautan footer publik mengikuti flag", () => {
    const html = (v: string) => render("./components/sections/Footer.tsx", {}, { LATIHAN_SISWA_AKTIF: v });
    assert.doesNotMatch(html(""), /href="\/latihan"/);
    assert.match(html("true"), /href="\/latihan"/);
  });
});

/** Semua yang ikut dimuat saat runtime dari satu berkas (impor tipe diabaikan), ditelusuri berantai. */
function muatanModul(awal: string): string[] {
  const POLA = [
    /^\s*(?:import|export)\s+(?!type\s)(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']/gm,
    /(?:\bimport|\brequire)\(\s*["']([^"']+)["']\s*\)/g,
  ];
  const termuat = new Set<string>([awal]);
  for (const berkas of termuat) {
    if (!/\.tsx?$/.test(berkas)) continue;
    const isi = readFileSync(berkas, "utf8");
    for (const [, nama] of POLA.flatMap((p) => [...isi.matchAll(p)])) {
      const dasar = nama.startsWith("@/") ? nama.slice(2) : nama.startsWith(".") ? posix.join(posix.dirname(berkas), nama) : null;
      const lokal = dasar && [`${dasar}.ts`, `${dasar}.tsx`, `${dasar}/index.ts`].find((c) => existsSync(c));
      termuat.add(lokal || nama);
    }
  }
  return [...termuat];
}

describe("logout", () => {
  it("rute logout tidak memuat lib/latihan/identitas maupun supabase, langsung atau berantai", () => {
    const terlarang = (m: string) => /lib\/latihan\/identitas|supabase/i.test(m);
    // Penelusurnya memang bisa menemukan keduanya.
    assert.ok(muatanModul("app/api/latihan/klaim/route.ts").filter(terlarang).length >= 2);
    const logout = muatanModul("app/api/auth/logout/route.ts");
    assert.deepEqual(logout.filter(terlarang), []);
    assert.ok(logout.includes("lib/latihan/cookieAnon.ts"));
    assert.deepEqual(muatanModul("lib/latihan/cookieAnon.ts"), ["lib/latihan/cookieAnon.ts"]);
  });


  it("ikut menghapus cookie anonim latihan dengan atribut yang diterima browser untuk __Host-", async () => {
    const { GET } = await import("@/app/api/auth/logout/route");
    const res = await GET(new NextRequest("http://localhost/api/auth/logout"));
    const cookie = res.headers.getSetCookie().find((c) => c.startsWith(`${COOKIE_ANON_LATIHAN}=`)) ?? "";
    assert.match(cookie, new RegExp(`^${COOKIE_ANON_LATIHAN}=;`));
    for (const pola of [/Max-Age=0/i, /Secure/i, /Path=\/(;|$)/i, /HttpOnly/i]) assert.match(cookie, pola);
    assert.doesNotMatch(cookie, /Domain=/i);
  });
});

/** fetch tiruan: catat urutan panggilan, balas sesuai peta path. */
function ambilTiruan(balasan: Record<string, [number, unknown] | "putus">) {
  const urutan: string[] = [];
  const kiriman: RequestInit[] = [];
  const ambil = async (url: string, init: RequestInit = {}) => {
    urutan.push(url);
    kiriman.push(init);
    const b = balasan[url];
    if (b === "putus" || !b) throw new Error("jaringan putus");
    await new Promise((r) => setTimeout(r, 5));
    return new Response(JSON.stringify(b[1]), { status: b[0] });
  };
  return { ambil, urutan, kiriman };
}
const MULAI = "/api/latihan/mulai";
const KLAIM = "/api/latihan/klaim";
const berhasil: [number, unknown] = [200, { success: true, sesiId: "s1" }];

describe("alur klien", () => {
  it("sesudah login: klaim selesai SEBELUM mulai, sekali saja walau dipanggil bersamaan", async () => {
    const t = ambilTiruan({ [KLAIM]: [200, { success: true }], [MULAI]: berhasil });
    const alur = buatAlurLatihan({ ambil: t.ambil, perluKlaim: true });
    const [, aksi] = await Promise.all([alur.klaim(), alur.mulai("sub")]);
    await alur.mulai("sub");
    assert.deepEqual(t.urutan, [KLAIM, MULAI, MULAI]);
    assert.deepEqual(aksi, { aksi: "buka", sesiId: "s1" });
    for (const k of t.kiriman) assert.equal(new Headers(k.headers).get("content-type"), "application/json");
  });

  it("klaim gagal: latihan baru tidak dimulai, percobaan berikutnya mengklaim lagi", async () => {
    for (const gagal of [[500, { success: false }], "putus"] as const) {
      const balasan: Parameters<typeof ambilTiruan>[0] = { [KLAIM]: gagal as [number, unknown] | "putus", [MULAI]: berhasil };
      const t = ambilTiruan(balasan);
      const alur = buatAlurLatihan({ ambil: t.ambil, perluKlaim: true });
      assert.equal((await alur.mulai("sub")).aksi, "pesan");
      assert.deepEqual(t.urutan, [KLAIM]);
      balasan[KLAIM] = [200, { success: true }];
      assert.equal((await alur.mulai("sub")).aksi, "buka");
      assert.deepEqual(t.urutan, [KLAIM, KLAIM, MULAI]);
    }
  });

  it("tanpa yang perlu diklaim: langsung mulai", async () => {
    const t = ambilTiruan({ [MULAI]: berhasil });
    await buatAlurLatihan({ ambil: t.ambil, perluKlaim: false }).mulai("sub");
    assert.deepEqual(t.urutan, [MULAI]);
  });

  it("jawaban server diterjemahkan: kuota habis, stok kosong, batas pengunjung, galat", () => {
    assert.deepEqual(tafsirMulai(403, { kode: "kuota_habis", perluLogin: true }), { aksi: "masuk" });
    assert.deepEqual(tafsirMulai(403, { kode: "kuota_habis", perluLogin: false }), { aksi: "paket" });
    assert.deepEqual(tafsirMulai(409, { kode: "soal_belum_tersedia" }), {
      aksi: "pesan",
      teks: "Soal subtes ini belum tersedia, coba subtes lain.",
    });
    assert.deepEqual(tafsirMulai(429, { kode: "batas_pengunjung_baru" }), { aksi: "masuk" });
    assert.deepEqual(tafsirMulai(429, { error: "Terlalu banyak." }), { aksi: "pesan", teks: "Terlalu banyak." });
    assert.equal(tafsirMulai(500, null).aksi, "pesan");
    assert.equal(tafsirMulai(200, { success: true }).aksi, "pesan");
  });

  it("tombol Jawab baru aktif bila semua bagian terisi", () => {
    const m = { pernyataan: [{ id: "p1" }, { id: "p2" }] };
    const i = { rumpang: [{ id: "r1" }, { id: "r2" }] };
    assert.equal(jawabanLengkap("pilihan_ganda", {}, null), false);
    assert.equal(jawabanLengkap("pilihan_ganda", {}, { opsi: "A" }), true);
    assert.equal(jawabanLengkap("majemuk_kompleks", m, { per_baris: { p1: 0 } }), false);
    assert.equal(jawabanLengkap("majemuk_kompleks", m, { per_baris: { p1: 0, p2: 1 } }), true);
    assert.equal(jawabanLengkap("isian", i, { rumpang: { r1: "1", r2: "  " } }), false);
    assert.equal(jawabanLengkap("isian", i, { rumpang: { r1: "1", r2: "x" } }), true);
  });

  it("jawaban & kunci dibaca jadi baris yang bisa dipahami siswa", () => {
    const pg = { opsi: [{ label: "A", teks: "satu" }] };
    assert.deepEqual(barisIsi("pilihan_ganda", pg, { opsi: "A" }).map((b) => b.teks), ["A. satu"]);
    const m = { label_kolom: ["Benar", "Salah"], pernyataan: [{ id: "p1" }, { id: "p2" }] };
    assert.deepEqual(barisIsi("majemuk_kompleks", m, { per_baris: { p1: 1 } }).map((b) => [b.label, b.teks]), [
      ["Pernyataan 1", "Salah"],
      ["Pernyataan 2", "(kosong)"],
    ]);
    const i = { rumpang: [{ id: "r1" }, { id: "r2" }] };
    assert.deepEqual(barisIsi("isian", i, { rumpang: { r1: { diterima: ["1/2", "0,5"] }, r2: "Jakarta" } }).map((b) => b.teks), [
      "1/2 atau 0,5",
      "Jakarta",
    ]);
  });
});

// ---- Layar --------------------------------------------------------------------

const PILIH = "./components/latihan/PilihSubtes.tsx";
const SESI = "./components/latihan/LatihanSesi.tsx";
const PU = { id: "a", nama: "Penalaran Umum", tersedia: true };
const PM = { id: "b", nama: "Penalaran Matematika", tersedia: false };
const jalan = { sesiId: "s9", subtes: { id: "a", nama: "Penalaran Umum" }, dijawab: 0, jumlahSoal: 5 };
const propsPilih = (sisa: number, siswa = false, lain: Record<string, unknown> = {}) => ({
  subtes: [PU],
  kuota: { terpakai: (siswa ? 7 : 1) - sisa, batas: siswa ? 7 : 1, sisa },
  siswa,
  perluKlaim: false,
  berjalan: [],
  adaJawaban: false,
  perluVerifikasi: false,
  ...lain,
});
const KARTU_MASUK = "./components/latihan/KartuMasuk.tsx";
const adaGoogle = { NEXT_PUBLIC_GOOGLE_CLIENT_ID: "uji.apps.googleusercontent.com" };

describe("memilih subtes", () => {
  it("subtes tanpa soal: pesan ramah, tanpa klaim maupun mulai (sebelum cek kuota)", async () => {
    const t = ambilTiruan({ [KLAIM]: [200, {}], [MULAI]: berhasil });
    const aksi = await buatAlurLatihan({ ambil: t.ambil, perluKlaim: true }).pilih(PM, []);
    assert.deepEqual(aksi, { aksi: "kosong", teks: "Soal Penalaran Matematika belum tersedia. Coba subtes lain." });
    assert.deepEqual(t.urutan, []);
  });

  it("subtes dengan sesi berjalan langsung dilanjutkan, juga bila soalnya sudah tidak tersedia", async () => {
    const t = ambilTiruan({});
    const alur = buatAlurLatihan({ ambil: t.ambil, perluKlaim: false });
    for (const s of [PU, { ...PU, tersedia: false }]) assert.deepEqual(await alur.pilih(s, [jalan]), { aksi: "buka", sesiId: "s9" });
    assert.deepEqual(t.urutan, []);
  });

  it("jatah anonim terpakai sesi berjalan: diminta menyelesaikan dulu, bukan diajak masuk", async () => {
    const habis: [number, unknown] = [403, { success: false, kode: "kuota_habis", perluLogin: true }];
    const alur = () => buatAlurLatihan({ ambil: ambilTiruan({ [MULAI]: habis }).ambil, perluKlaim: false });
    const lain = { id: "c", nama: "Literasi", tersedia: true };
    assert.deepEqual(await alur().pilih(lain, [jalan]), {
      aksi: "pesan",
      teks: "Selesaikan dulu latihan Penalaran Umum yang belum selesai, ya.",
    });
    assert.deepEqual(await alur().pilih(lain, []), { aksi: "masuk" });
  });
});

describe("layar pilih subtes", () => {
  it("subtes tanpa soal diberi lencana, bukan ajakan Mulai", () => {
    const html = render(PILIH, propsPilih(1, false, { subtes: [PM] }));
    assert.match(html, /Belum tersedia/);
    assert.doesNotMatch(html, /Mulai/);
    assert.match(html, /aria-live="polite"/);
  });

  it("sesi berjalan 0 jawaban: kartu Lanjutkan, label jelas, tanpa ajakan masuk", () => {
    const html = render(PILIH, propsPilih(0, false, { berjalan: [jalan] }));
    assert.match(html, /Latihanmu belum selesai: Penalaran Umum, 0 dari 5 soal dijawab/);
    assert.match(html, /href="\/latihan\/s9"[^>]*>Lanjutkan/);
    assert.match(html, />Sisa 0 dari 1 latihan, 1 sedang berjalan</);
    assert.doesNotMatch(html, /Masuk dulu|Mulai/);
    assert.ok((html.match(/Lanjutkan/g) ?? []).length >= 2, "kartu subtes ikut menampilkan Lanjutkan");
    assert.ok(html.indexOf("Latihanmu belum selesai") < html.indexOf("<ul"), "kartu di atas daftar");
  });

  it("siswa dengan sesi berjalan tidak disebut kehabisan jatah", () => {
    const html = render(PILIH, propsPilih(0, true, { berjalan: [jalan] }));
    assert.doesNotMatch(html, /sudah habis/);
  });

  it("teks ajakan masuk mengikuti ada tidaknya jawaban tercatat", () => {
    const belum = render(PILIH, propsPilih(0));
    assert.match(belum, /Masuk dulu untuk lanjut latihan gratis/);
    assert.match(belum, /Dapat sampai 7 latihan gratis\./);
    assert.doesNotMatch(belum, /tersimpan di akunmu/);
    const sudah = render(PILIH, propsPilih(0, false, { adaJawaban: true }));
    assert.match(sudah, /Latihan yang sudah kamu kerjakan ikut tersimpan di akunmu\./);
    assert.doesNotMatch(sudah, /Dapat sampai/);
  });

  it("tanpa client ID Google: hanya masuk pakai email, tanpa teks galat", () => {
    const tanpa = render(KARTU_MASUK, { adaJawaban: false }, { NEXT_PUBLIC_GOOGLE_CLIENT_ID: "" });
    assert.doesNotMatch(tanpa, /belum dikonfigurasi|NEXT_PUBLIC|Atau masuk/);
    assert.match(tanpa, /href="\/login\?returnTo=%2Flatihan%2Fsubtes"[^>]*>Masuk pakai email/);
    const dengan = render(KARTU_MASUK, { adaJawaban: false }, adaGoogle);
    assert.match(dengan, /Atau masuk pakai email/);
    assert.doesNotMatch(dengan, /belum dikonfigurasi/);
  });

  it("menampilkan sisa latihan; anonim yang habis diajak masuk", () => {
    const ada = render(PILIH, propsPilih(1));
    assert.match(ada, /Sisa 1 dari 1 latihan/);
    assert.doesNotMatch(ada, /Masuk dulu untuk lanjut latihan gratis/);
    const habis = render(PILIH, propsPilih(0));
    assert.match(habis, /Sisa 0 dari 1 latihan/);
    assert.match(habis, /Masuk dulu untuk lanjut latihan gratis/);
    assert.match(habis, /href="\/login\?returnTo=%2Flatihan%2Fsubtes"/);
    assert.match(habis, /Penalaran Umum/, "sesi berjalan masih bisa dilanjutkan");
  });

  it("siswa yang habis diarahkan ke halaman paket, bukan diajak masuk", () => {
    const html = render(PILIH, propsPilih(0, true));
    assert.match(html, /href="\/latihan\/paket"/);
    assert.doesNotMatch(html, /Masuk dulu/);
  });
});

const soal = (n: number, jawabanBenar: boolean | null): SoalMuatan => ({
  soalId: `s${n}`,
  urutan: n,
  tipe: "pilihan_ganda",
  redaksi: `Pertanyaan ${n}`,
  konten: { v: 1, opsi: ["A", "B"].map((label) => ({ label, teks: `opsi ${label}` })) },
  bacaan: null,
  media: {},
  dijawab: jawabanBenar !== null,
  hasil:
    jawabanBenar === null
      ? null
      : { jawaban: { opsi: jawabanBenar ? "B" : "A" }, benar: jawabanBenar, kunci: { v: 1, opsi: "B" }, pembahasan: `Pembahasan ${n}` },
});
const propsSesi = (daftar: SoalMuatan[]) => ({
  sesi: { sesiId: "x", subtes: { id: "a", nama: "Penalaran Umum" }, status: "berjalan", jumlahSoal: daftar.length, soal: daftar },
  tautanKonsultasi: "https://wa.me/1?text=halo",
});

describe("layar latihan", () => {
  it("dilanjutkan di soal pertama yang belum dijawab, satu soal per layar, tanpa kunci", () => {
    const html = render(SESI, propsSesi([soal(1, true), soal(2, null), soal(3, null)]));
    assert.match(html, /Soal 2 dari 3/);
    assert.match(html, /Pertanyaan 2/);
    assert.doesNotMatch(html, /Pertanyaan (1|3)|Pembahasan|Jawaban yang benar/);
    assert.match(html, /<button[^>]*disabled=""[^>]*>Jawab<\/button>/);
    assert.match(html, /aria-live="polite"/);
  });

  it("semua terjawab: skor, tinjauan tiap soal, latihan lagi, ajakan konsultasi", () => {
    const html = render(SESI, propsSesi([soal(1, true), soal(2, false), soal(3, true)]));
    assert.match(html, /2 dari 3/);
    for (const n of [1, 2, 3]) assert.match(html, new RegExp(`Pembahasan ${n}`));
    assert.match(html, /Jawaban yang benar/);
    assert.match(html, /href="\/latihan\/subtes"[^>]*>Latihan lagi/);
    assert.match(html, /href="https:\/\/wa\.me\/1\?text=halo"/);
  });
});

// ---- Landing: section latihan & try out ----------------------------------------

const TRYOUT = "./components/sections/TryoutCTA.tsx";
const landing = (flag: string, fiturBuka = "") =>
  render(TRYOUT, {}, { LATIHAN_SISWA_AKTIF: flag, NEXT_PUBLIC_FITUR_SEGERA_BUKA: fiturBuka });
const TOMBOL_TRYOUT = '<a href="/tryout"><button type="button" class="inline-flex items-center justify-center rounded-[18px] font-medium leading-[1.5] whitespace-nowrap transition-[filter,border-color] duration-150 ease-out disabled:cursor-not-allowed disabled:pointer-events-none px-6 py-2.5 sm:px-7 lg:px-8 text-base tracking-[-0.48px] bg-[#081EEA] text-white border border-solid border-transparent drop-shadow-[2px_2px_0px_#000000] hover:border-white hover:drop-shadow-[0px_0px_5px_#000000] active:border-white active:drop-shadow-[2px_2px_0px_#000000] disabled:bg-[#E3E3E3] disabled:text-[#7E7C7C] disabled:border-transparent disabled:drop-shadow-[2px_2px_0px_#000000]">Mulai Try Out</button></a>';
/** Markup section sebelum ada Latihan Soal. */
const SECTION_LAMA =
  '<section class="flex w-full flex-col items-center gap-6 bg-[#F9FAFF] px-5 py-10 text-center sm:gap-8 sm:px-8 sm:py-12 md:px-12 lg:px-[120px] lg:py-16"><div class="flex w-[643px] max-w-full flex-col items-center gap-3 sm:gap-5"><h2 class="text-lg leading-[1.5] font-semibold tracking-[-0.36px] text-black sm:text-xl">Uji Kesiapanmu Lewat <span class="text-[#081EEA]">Try Out</span></h2><p class="text-base leading-[1.5] tracking-[-0.36px] text-[#7E7C7C]">Latihan soal dan simulasi ujian sungguhan biar kamu makin percaya diri menghadapi hari-H</p></div><div class="flex flex-col items-center gap-3"><span class="inline-flex w-fit shrink-0 items-center rounded-full bg-primary-soft px-2 py-0.5 text-xs font-medium whitespace-nowrap text-primary">Segera hadir</span>' +
  TOMBOL_TRYOUT +
  "</div></section>";
const teksSaja = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("section landing", () => {
  it("flag mati: markup persis seperti sebelumnya", () => {
    for (const nilai of ["", "TRUE"]) assert.equal(landing(nilai), SECTION_LAMA);
  });

  it("flag nyala: dua kartu, tautan latihan, tombol try out tidak berubah", () => {
    const html = landing("true");
    const teks = teksSaja(html);
    for (const t of [
      "Asah Kemampuanmu Lewat Latihan dan Try Out",
      "Mulai dari latihan soal gratis, lalu uji kesiapanmu lewat try out.",
      "Latihan Soal SNBT",
      "5 soal per latihan, langsung ada pembahasan. Pilih subtes yang kamu mau.",
      "Simulasi ujian sungguhan biar kamu makin percaya diri menghadapi hari-H.",
    ]) {
      assert.ok(teks.includes(t), t);
    }
    assert.equal((html.match(/<article/g) ?? []).length, 2);
    assert.doesNotMatch(html, />Gratis</, "kartu latihan tanpa lencana Gratis");
    assert.doesNotMatch(html, /Akses Penuh|berbayar|tak terbatas/i, "tanpa tawaran: tidak ada kolom Akses Penuh di HTML");
    assert.match(html, />Segera hadir</);
    assert.match(html, /<a [^>]*href="\/latihan"[^>]*>Mulai Latihan<\/a>/);
    assert.ok(html.includes(TOMBOL_TRYOUT));
    assert.match(html, /grid-cols-1[^"]*sm:grid-cols-2/);
  });

  it("lencana Segera hadir mengikuti saklar fitur try out", () => {
    assert.doesNotMatch(landing("true", "tryout"), /Segera hadir/);
  });
});

// ---- Dashboard siswa ------------------------------------------------------------

describe("kartu latihan di dashboard", () => {
  const KARTU = "./components/latihan/KartuLatihan.tsx";
  const kartu = (sisa: number, berjalan: unknown = null) =>
    render(KARTU, { kuota: { terpakai: 7 - sisa, batas: 7, sisa }, berjalan });

  it("latihan berjalan: ringkasan dan tombol Lanjutkan", () => {
    const html = kartu(0, { ...jalan, dijawab: 2 });
    assert.match(html, />Sisa 0 dari 7 latihan</);
    assert.match(html, /Latihanmu belum selesai: Penalaran Umum, 2 dari 5 dijawab/);
    assert.match(html, /href="\/latihan\/s9"[^>]*>Lanjutkan</);
    assert.doesNotMatch(html, /\/latihan\/paket|sudah habis/);
  });

  it("tanpa latihan berjalan: Mulai Latihan, atau ke paket bila jatah habis", () => {
    const ada = kartu(4);
    assert.match(ada, />Sisa 4 dari 7 latihan</);
    assert.match(ada, /href="\/latihan-soal\/subtes"[^>]*>Mulai Latihan</);
    const habis = kartu(0);
    assert.match(habis, /Jatah latihan gratismu sudah habis/);
    assert.match(habis, /href="\/latihan\/paket"[^>]*>Lihat Pilihan Lanjut</);
    assert.doesNotMatch(habis, /Mulai Latihan/);
  });

  it("dipasang hanya di Dashboard Siswa, dan hanya bila datanya ada", () => {
    const baca = (b: string) => readFileSync(b, "utf8");
    assert.match(baca("components/dashboard/DashboardOverview.tsx"), /\{latihan \? \(\s*<KartuLatihan \{\.\.\.latihan\} tawarkan=\{kartuPaket\} tagihanMenunggu=\{tagihanMenunggu\} aksesAktif=\{aksesLatihan\} \/>\s*\) : \(\s*<KartuTagihanMandiri tagihan=\{tagihanMenunggu\} \/>\s*\)\}/);
    assert.match(baca("app/(protected)/dashboard/siswa/page.tsx"), /muatKartuLatihan\(cookieStore\)/);
    for (const b of [
      "components/dashboard/MentorDashboardOverview.tsx",
      "components/dashboard/AdminDashboardOverview.tsx",
      "app/(protected)/dashboard/mentor/page.tsx",
      "app/(protected)/dashboard/admin/page.tsx",
    ]) {
      assert.doesNotMatch(baca(b), /KartuLatihan/, b);
    }
  });
});

// ---- Batas akun baru ------------------------------------------------------------

describe("batas akun baru di layar", () => {
  const PESAN = "Terlalu banyak pendaftaran dari jaringan ini. Coba lagi nanti atau hubungi kami lewat WhatsApp.";
  const ditahan: [number, unknown] = [429, { success: false, kode: "batas_akun_baru", error: PESAN }];
  const aksi = { aksi: "batas_akun", teks: PESAN };

  it("mulai maupun klaim yang ditahan menghasilkan kartu khusus; klaim ditahan tidak memulai latihan", async () => {
    assert.deepEqual(tafsirMulai(...ditahan), aksi);
    const t = ambilTiruan({ [KLAIM]: ditahan, [MULAI]: berhasil });
    assert.deepEqual(await buatAlurLatihan({ ambil: t.ambil, perluKlaim: true }).mulai("sub"), aksi);
    assert.deepEqual(t.urutan, [KLAIM]);
  });

  it("kartu: pesan ramah tanpa angka batas dan tombol WhatsApp", () => {
    const html = render("./components/latihan/KartuBatasAkun.tsx", { teks: PESAN });
    assert.match(html, /Coba lagi nanti atau hubungi kami lewat WhatsApp\./);
    assert.match(html, /href="https:\/\/wa\.me\/6282225982026\?text=[^"]+"[^>]*>Hubungi lewat WhatsApp</);
    assert.match(html, /rel="noopener noreferrer"/);
    assert.doesNotMatch(html.replace(/<[^>]+>/g, " "), /\d/);
  });
});

describe("peringatan soal baru di kartu subtes", () => {
  const MENIPIS = "Soal baru di subtes ini tinggal 3. Latihan berikutnya akan memuat beberapa soal yang pernah kamu kerjakan.";
  const HABIS = "Kamu sudah mengerjakan semua soal di subtes ini. Latihan berikutnya akan mengulang soal.";
  const PESAN = /Soal baru di subtes ini tinggal|sudah mengerjakan semua soal/;
  const akses = { a: { sampai: null, tanpaBatas: true } };

  it("tampil sebelum mulai dengan N yang benar; 0 memakai kalimat sendiri; tanpa data tanpa pesan", () => {
    assert.ok(render(PILIH, propsPilih(1, false, { soalBaru: { a: 3 } })).includes(MENIPIS));
    const nol = render(PILIH, propsPilih(1, false, { soalBaru: { a: 0 } }));
    assert.ok(nol.includes(HABIS));
    assert.doesNotMatch(nol, /tinggal 0/);
    assert.doesNotMatch(render(PILIH, propsPilih(1, false, { soalBaru: { b: 3 } })), PESAN);
    assert.doesNotMatch(render(PILIH, propsPilih(1)), PESAN);
  });

  it("tidak tampil untuk sesi yang dilanjutkan, atau bila latihan baru tidak bisa dimulai", () => {
    assert.doesNotMatch(render(PILIH, propsPilih(1, false, { soalBaru: { a: 3 }, berjalan: [jalan] })), PESAN);
    assert.doesNotMatch(render(PILIH, propsPilih(0, true, { soalBaru: { a: 3 }, dashboard: { subtesPernah: ["a"] } })), PESAN);
    const bonusHabis = { a: { sampai: null, tanpaBatas: false, bonus: { sisa: 0, kuota: 30 } } };
    assert.doesNotMatch(render(PILIH, propsPilih(0, true, { soalBaru: { a: 3 }, dashboard: { subtesPernah: ["a"], akses: bonusHabis } })), PESAN);
    assert.ok(render(PILIH, propsPilih(0, true, { soalBaru: { a: 3 }, dashboard: { subtesPernah: ["a"], akses } })).includes(MENIPIS));
  });

  it("pesan lama di rekap dibuang; kedua halaman pilih subtes meneruskan hitungan per pemanggil", () => {
    assert.deepEqual(tafsirMulai(200, { sesiId: "s1", stokMenipis: true }), { aksi: "buka", sesiId: "s1" });
    for (const b of [SESI, "./app/latihan/[sesiId]/page.tsx", PILIH, "./lib/shared/latihan/klien.ts"]) {
      assert.doesNotMatch(readFileSync(b, "utf8"), /stokMenipis|STOK_MENIPIS|stok=menipis/, b);
    }
    for (const b of ["app/latihan/subtes/page.tsx", "app/(protected)/(siswa)/latihan-soal/subtes/page.tsx"]) {
      assert.match(readFileSync(b, "utf8"), /muatSoalBaru\(kuki\)[\s\S]*soalBaru=\{soalBaru\}/, b);
    }
  });
});

// ---- Latihan Soal di dashboard ---------------------------------------------------

describe("latihan di dashboard", () => {
  const dashboard = (sisa: number, subtesPernah: string[], lain: Record<string, unknown> = {}) =>
    render(PILIH, propsPilih(sisa, true, { dashboard: { subtesPernah }, ...lain }));

  it("tamu tetap di /latihan; siswa login diarahkan ke versi bersidebar, tanpa putaran", () => {
    assert.match(readFileSync("app/latihan/page.tsx", "utf8"), /session\?\.role === "student"\) redirect\("\/latihan-soal"\)/);
    assert.match(readFileSync("app/(protected)/(siswa)/latihan-soal/page.tsx", "utf8"), /session\.role !== "student"\) redirect\("\/latihan"\)/);
  });

  it("kartu subtes: belum pernah, masih ada jatah, jatah habis", () => {
    const baru = dashboard(7, []);
    assert.match(baru, /Coba gratis \(5 soal\)/);
    assert.doesNotMatch(baru, /Latihan gratis lagi|Buka semua soal/);
    const ada = dashboard(4, ["a"]);
    assert.match(ada, /Latihan gratis lagi \(sisa 4\)/);
    assert.doesNotMatch(ada, /Coba gratis|Buka semua soal/);
    const habis = dashboard(0, ["a"]);
    assert.match(habis, /<a[^>]*href="\/latihan\/paket"[^>]*>(?:(?!<\/a>).)*Buka semua soal/);
    assert.doesNotMatch(habis, /Coba gratis|Latihan gratis lagi/);
    assert.match(dashboard(0, ["a"], { berjalan: [jalan] }), /Lanjutkan →/);
  });

  it("kartu pemegang akses: Mulai latihan / Lanjutkan di soal ke-N, dengan tanggal akhir akses", () => {
    const punya = (sampai: string | null, lain: Record<string, unknown> = {}) =>
      render(PILIH, propsPilih(0, true, { dashboard: { subtesPernah: ["a"], akses: { a: { sampai } } }, ...lain }));
    const mulai = punya("2027-01-31T17:00:00Z");
    assert.match(mulai, /Mulai latihan →/);
    assert.match(mulai, /Akses sampai 31 Januari 2027/);
    assert.doesNotMatch(mulai, /Buka semua soal|href="\/latihan\/paket"/);
    const lanjut = punya(null, { berjalan: [{ ...jalan, dijawab: 3 }] });
    assert.match(lanjut, /Lanjutkan di soal ke-4 →/);
    assert.match(lanjut, /Akses selama kelasmu berjalan/);
    assert.doesNotMatch(dashboard(4, ["a"]), /Akses sampai|Akses selama|Mulai latihan/);
  });

  it("kartu bonus kelas: 'sisa X dari 30 soal'; habis = teks terpakai tanpa tombol beli bila saklar penjualan mati, dengan tautan paket bila menyala", () => {
    // Tombol "Lihat akses penuh" mengikuti Penjualan aktif dari database (prop tampilPaket dari server), bukan env.
    const bonus = (sisa: number, tampilPaket = false) =>
      render(PILIH, propsPilih(0, true, { tampilPaket, hargaMulai: 25000, dashboard: { subtesPernah: ["a"], akses: { a: { sampai: "2027-01-31T17:00:00Z", tanpaBatas: false, bonus: { sisa, kuota: 30 } } } } }));
    const sisa = bonus(12);
    assert.match(sisa, /Bonus kelas: sisa 12 dari 30 soal/);
    assert.match(sisa, /Mulai latihan →/);
    assert.match(sisa, /Akses sampai 31 Januari 2027/);
    const habisMati = bonus(0);
    assert.match(habisMati, /Kuota bonus subtes ini sudah terpakai/);
    assert.doesNotMatch(habisMati, /href="\/latihan\/paket"|<button[^>]*>(?:(?!<\/button>)[\s\S])*Penalaran Umum/, "tanpa tombol beli dan tanpa tombol mulai");
    const habisNyala = bonus(0, true);
    assert.match(habisNyala, /<a[^>]*href="\/latihan\/paket"[^>]*>Lihat akses penuh →<\/a>/);
    assert.match(habisNyala, /Kuota bonus subtes ini sudah terpakai/);
    // Tanpa info bonus (pembeli/Admin, atau gagal baca): tidak ada teks bonus.
    const tanpa = render(PILIH, propsPilih(0, true, { dashboard: { subtesPernah: ["a"], akses: { a: { sampai: null, tanpaBatas: true } } } }));
    assert.doesNotMatch(tanpa, /Bonus kelas|Kuota bonus/);
  });

  it("kartu bonus habis: jatah gratis masih ada = tombol mulai dengan 'Jatah gratis'; akses HOTS tidak ditutup teks habis", () => {
    const kartu = (sisaGratis: number, bonus: Record<string, unknown>, env: Record<string, string> = {}) =>
      render(PILIH, propsPilih(sisaGratis, true, { dashboard: { subtesPernah: ["a"], akses: { a: { sampai: "2027-01-31T17:00:00Z", tanpaBatas: false, bonus } } } }), env);
    // Bonus habis, tanpa akses lain, jatah gratis tersisa: tombol mulai gratis, keterangan "Jatah gratis", bukan teks habis.
    const gratis = kartu(4, { sisa: 0, kuota: 30 });
    assert.match(gratis, /Latihan gratis \(sisa 4\) →/);
    assert.match(gratis, /Jatah gratis/);
    assert.match(gratis, /<button[^>]*>(?:(?!<\/button>)[\s\S])*Penalaran Umum/, "ada tombol mulai");
    assert.doesNotMatch(gratis, /Kuota bonus|Akses sampai|Lihat paket/);
    // Jatah gratis habis juga: teks habis tanpa tombol mulai (perilaku sebelumnya).
    assert.match(kartu(0, { sisa: 0, kuota: 30 }), /Kuota bonus subtes ini sudah terpakai/);
    // Akses bayar/Admin pada tingkat lain (HOTS): tombol mulai tetap ada; teks habis hanya untuk soal reguler.
    for (const sisaGratis of [0, 4]) {
      const hots = kartu(sisaGratis, { sisa: 0, kuota: 30, aksesLain: true });
      assert.match(hots, /Mulai latihan →/, `gratis ${sisaGratis}`);
      assert.match(hots, /<button[^>]*>(?:(?!<\/button>)[\s\S])*Penalaran Umum/, `tombol mulai ada (gratis ${sisaGratis})`);
      assert.match(hots, /Kuota bonus soal reguler sudah terpakai/);
      assert.doesNotMatch(hots, /Kuota bonus subtes ini sudah terpakai|Lihat paket/);
    }
  });

  it("label akses bonus: tanggal pasti bila diketahui, kalau tidak 'selama kelasmu berjalan (maksimal 120 hari sejak daftar)'", () => {
    const tanggal = render(PILIH, propsPilih(0, true, { dashboard: { subtesPernah: ["a"], akses: { a: { sampai: "2027-03-14T17:00:00Z", tanpaBatas: false } } } }));
    assert.match(tanggal, /Akses sampai 14 Maret 2027/);
    assert.doesNotMatch(tanggal, /selama kelasmu berjalan/);
    const belum = render(PILIH, propsPilih(0, true, { dashboard: { subtesPernah: ["a"], akses: { a: { sampai: null, tanpaBatas: false } } } }));
    assert.match(belum, /Akses selama kelasmu berjalan \(maksimal 120 hari sejak daftar\)/);
  });

  it("urutan kondisi kartu; 'sudah beli' disiapkan", () => {
    const k = (lain: Partial<Parameters<typeof kondisiKartu>[0]>) =>
      kondisiKartu({ tersedia: true, berjalan: false, pernah: false, sisa: 3, ...lain });
    assert.equal(k({}), "belum_pernah");
    assert.equal(k({ pernah: true }), "sisa_kuota");
    assert.equal(k({ sisa: 0 }), "habis");
    assert.equal(k({ sisa: 0, sudahBeli: true }), "sudah_beli");
    assert.equal(k({ sisa: 0, sudahBeli: true, bonusHabis: true }), "bonus_habis");
    assert.equal(k({ sudahBeli: true, bonusHabis: false }), "sudah_beli");
    assert.equal(k({ sudahBeli: true, bonusHabis: true }), "jatah_gratis", "bonus habis + jatah gratis tersisa");
    assert.equal(k({ sisa: 0, sudahBeli: true, bonusHabis: true, aksesLain: true }), "sudah_beli", "akses HOTS tidak ditutup");
    assert.equal(k({ sudahBeli: true, bonusHabis: true, aksesLain: true }), "sudah_beli");
    assert.equal(k({ sudahBeli: true, bonusHabis: true, berjalan: true }), "lanjutkan", "sesi berjalan tetap bisa dilanjutkan");
    assert.equal(k({ sudahBeli: true, bonusHabis: true, tersedia: false }), "belum_tersedia");
    assert.equal(k({ tersedia: false }), "belum_tersedia");
    assert.equal(k({ tersedia: false, berjalan: true, sisa: 0 }), "lanjutkan");
  });

  const HALAMAN = "app/(protected)/(siswa)/latihan-soal";

  it("/latihan-soal: kartu Lanjutkan & subtes tetap, tanpa daftar riwayat, tanpa tombol Riwayat di kanan atas", () => {
    const html = dashboard(4, ["a"], { berjalan: [jalan] });
    assert.doesNotMatch(html, /Riwayat/);
    assert.ok(html.indexOf("<ul") > html.indexOf("Latihanmu belum selesai"));
    const page = readFileSync(`${HALAMAN}/page.tsx`, "utf8");
    assert.doesNotMatch(page, /<RiwayatLatihan|muatHalamanRiwayat/);
    assert.doesNotMatch(page, /RiwayatIcon|justify-end|href="\/latihan-soal\/riwayat"/);
    assert.match(page, /<LangkahSatu[\s\S]*<RiwayatSingkat /, "riwayat di bawah kartu");
  });

  it("halaman riwayat berdiri sendiri; detail kembali ke sana", () => {
    const page = readFileSync(`${HALAMAN}/riwayat/page.tsx`, "utf8");
    assert.match(page, /<BackLink href="\/latihan-soal">Latihan Soal<\/BackLink>/);
    assert.match(page, /muatHalamanRiwayat\(kuki, kepala, hal\)/);
    assert.match(page, /session\.role !== "student"\) redirect\("\/latihan"\)/);
    assert.match(readFileSync(`${HALAMAN}/[sesiId]/page.tsx`, "utf8"), /<BackLink href="\/latihan-soal\/riwayat">/);
  });

  it("riwayat: subtes, tanggal WIB, skor, tautan detail, pagination", () => {
    const item = [{ sesiId: "s1", subtesNama: "Penalaran Umum", selesaiPada: "2026-12-07T18:00:00Z", benar: 4, total: 5 }];
    const html = render("./components/latihan/RiwayatLatihan.tsx", { item, halaman: 2, jumlahHalaman: 3 });
    assert.match(html, /Penalaran Umum/);
    assert.match(html, /8 Desember 2026/);
    assert.match(html, /4\/5 benar/);
    assert.match(html, /href="\/latihan-soal\/s1"/);
    assert.match(html, /href="\/latihan-soal\/riwayat\?hal=1"/);
    assert.match(html, /href="\/latihan-soal\/riwayat\?hal=3"/);
    const kosong = render("./components/latihan/RiwayatLatihan.tsx", { item: [], halaman: 1, jumlahHalaman: 1 });
    assert.match(kosong, /Belum ada riwayat\. Kerjakan latihan pertamamu\./);
    assert.match(kosong, /<a[^>]*href="\/latihan-soal\/subtes"/);
  });

  it("layar lebar: dua kolom, panel menempel berlebar tetap; di bawah lg terlipat di atas soal", () => {
    const html = render(SESI, propsSesi([soal(1, true), soal(2, null)]));
    assert.match(html, /<div data-dua-kolom="true" class="[^"]*lg:grid-cols-\[minmax\(0,1fr\)_300px\]/);
    const panel = /<nav aria-label="Daftar soal" class="([^"]*)"/.exec(html)?.[1] ?? "";
    for (const k of ["lg:sticky", "lg:top-6", "lg:w-[300px]", "lg:self-start"]) assert.ok(panel.split(" ").includes(k), k);
    // Terlipat di bawah lg, selalu tampil di lg.
    assert.match(html, /<button[^>]*aria-expanded="false"[^>]*lg:hidden/);
    assert.match(html, /<div id="[^"]*" class="hidden [^"]*lg:block/);
    assert.match(html, /<ol class="[^"]*lg:grid-cols-5[^"]*lg:max-h-[^"]*lg:overflow-y-auto/);
    for (const teks of ["Benar", "Salah", "Belum dikerjakan"]) assert.match(html, new RegExp(`</span>${teks}</li>`));
    assert.ok(html.indexOf("<nav") < html.indexOf("<form"));
    assert.match(html, /<form class="[^"]*min-w-0/);
    assert.match(readFileSync("app/latihan/[sesiId]/page.tsx", "utf8"), /lg:has-\[\[data-dua-kolom\]\]:max-w-\[1092px\]/);
  });

  it("ketuk nomor memanggil loncat ke soal itu", () => {
    const kode = `
      const { KisiNomor } = await import(process.argv[1]);
      const dipilih = [];
      const telusuri = (el) => {
        if (Array.isArray(el)) return el.forEach(telusuri);
        if (!el?.props) return;
        if (el.type === "button") el.props.onClick();
        telusuri(el.props.children);
      };
      telusuri(KisiNomor({ soal: JSON.parse(process.argv[2]), posisi: 0, terkunci: false, onPilih: (ke) => dipilih.push(ke) }));
      process.stdout.write(JSON.stringify(dipilih));
    `;
    const args = ["--import", "tsx", "--input-type=module", "-e", kode, "./components/latihan/PanelNomor.tsx", JSON.stringify([soal(1, true), soal(2, null), soal(3, null)])];
    assert.equal(execFileSync(process.execPath, args, { encoding: "utf8", env: { ...process.env, NODE_OPTIONS: "" } }), "[0,1,2]");
  });

  it("panel nomor soal: status tiap nomor, nomor sekarang disorot, bisa dilipat", () => {
    const html = render(SESI, propsSesi([soal(1, true), soal(2, false), soal(3, null), soal(4, null)]));
    assert.match(html, /aria-expanded="false"/);
    assert.match(html, /aria-label="Soal 1, benar"/);
    assert.match(html, /aria-label="Soal 2, salah"/);
    assert.match(html, /<button[^>]*aria-label="Soal 3, belum dikerjakan"[^>]*aria-current="step"/);
    assert.match(html, /aria-label="Soal 4, belum dikerjakan"/);
    assert.equal(html.match(/aria-current/g)?.length, 1);
  });

  it("rekap: soal salah bertaut ke pembahasan; penawaran hanya dirender bila server mengirimnya", () => {
    const props = propsSesi([soal(1, true), soal(2, false), soal(3, false)]);
    const html = render(SESI, props);
    assert.match(html, /href="#soal-2"/);
    assert.match(html, /href="#soal-3"/);
    assert.doesNotMatch(html, /href="#soal-1"|penawaran-paket-latihan|Latihan Berbayar dan Kelas/);
    assert.match(html, /id="soal-2"/);
  });
});
