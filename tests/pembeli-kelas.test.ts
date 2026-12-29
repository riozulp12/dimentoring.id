/**
 * Dashboard Admin "Pembeli kelas terbaru": turunan dari data Riwayat Transaksi,
 * hanya kelas lunas, maksimal 10, tanpa kontak siswa.
 *
 * Jalankan: npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, describe, it } from "node:test";
import type { RiwayatTransaksiItem } from "@/lib/admin/getRiwayatTransaksiData";

const baca = (rel: string) => readFileSync(rel, "utf8");

let pilihPembeliKelas: typeof import("@/lib/admin/getRiwayatTransaksiData").pilihPembeliKelas;
before(async () => {
  // Klien Supabase dibuat saat impor; tidak ada panggilan jaringan di tes ini.
  process.env.NEXT_PUBLIC_SUPABASE_URL ||= "http://supabase.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY ||= "kunci-uji";
  pilihPembeliKelas = (await import("@/lib/admin/getRiwayatTransaksiData")).pilihPembeliKelas;
});

const transaksi = (id: string, ubah: Partial<RiwayatTransaksiItem> = {}): RiwayatTransaksiItem => ({
  id,
  orderId: null,
  gatewayReference: null,
  namaSiswa: `Siswa ${id}`,
  emailSiswa: `${id}@contoh.test`,
  itemType: "kelas",
  kelasNama: "Kelas A",
  jumlahSebelumDiskon: 1000,
  jumlah: 1000,
  metode: null,
  status: "berhasil",
  kodePromo: null,
  dibuatPada: "2026-01-01T00:00:00Z",
  tanggalLunas: "2026-01-02T00:00:00Z",
  jadwalPilihan: [],
  ...ubah,
});

describe("pembeli kelas terbaru", () => {
  it("hanya transaksi kelas yang lunas", () => {
    const hasil = pilihPembeliKelas([
      transaksi("ok"),
      transaksi("tryout", { itemType: "tryout" }),
      ...(["menunggu", "gagal", "refunded"] as const).map((status) => transaksi(status, { status })),
    ]);
    assert.deepEqual(hasil.map((h) => h.id), ["ok"]);
  });

  it("maksimal 10, urut waktu bayar terbaru (bukan waktu dibuat)", () => {
    const daftar = Array.from({ length: 12 }, (_, i) =>
      transaksi(String(i), { tanggalLunas: `2026-02-${String(i + 1).padStart(2, "0")}T00:00:00Z` }),
    );
    assert.deepEqual(pilihPembeliKelas(daftar).map((h) => h.id), ["11", "10", "9", "8", "7", "6", "5", "4", "3", "2"]);
  });

  it("tanpa email atau kontak lain: kolomnya persis ini", () => {
    assert.deepEqual(Object.keys(pilihPembeliKelas([transaksi("a")])[0]).sort(), [
      "id",
      "kelasNama",
      "namaSiswa",
      "status",
      "waktuBayar",
    ]);
  });

  it("memakai fungsi Riwayat Transaksi, tanpa kueri kedua; khusus Admin", () => {
    assert.match(baca("lib/admin/getRiwayatTransaksiData.ts"), /pilihPembeliKelas\(await getRiwayatTransaksiList\(\)\)/);
    assert.doesNotMatch(baca("lib/admin/dashboardData.ts"), /from\("payments"\)/);
    const halaman = baca("app/(protected)/dashboard/admin/page.tsx");
    const jaga = halaman.indexOf('session.role !== "admin"');
    assert.ok(jaga > 0 && jaga < halaman.indexOf("getPembeliKelasTerbaru(),"));
    assert.match(baca("components/dashboard/AdminDashboardOverview.tsx"), /href=\{`\/riwayat-transaksi\?id=\$\{p\.id\}`\}/);
  });
});
