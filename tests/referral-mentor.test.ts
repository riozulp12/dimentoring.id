/**
 * Mentor merekrut mentor: pemicu RPC proses_rekrut_mentor di jalur sesi dan
 * approval, serta tampilan sumber & status poin. Perilaku SQL-nya (9/10 sesi,
 * sekali cair, rumus poin) diuji di tests/referral-sql.test.ts. Supabase TIRUAN.
 *
 * Jalankan: npm test
 */
import "./helpers/envSupabaseUji";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, beforeEach, describe, it } from "node:test";
import { NextRequest } from "next/server";
import { buatFakeSupabase, type Db } from "./_fakeSupabase";
import { createSessionToken, SESSION_COOKIE_NAME, type SessionRole } from "@/lib/auth/session";
import { alasanPoinTertunda, LABEL_STATUS_POIN, LABEL_SUMBER_POIN } from "@/lib/shared/referral";

const baca = (p: string) => readFileSync(p, "utf8");

let db: Db;
let fake: ReturnType<typeof buatFakeSupabase>;
let rekrut: typeof import("@/lib/referral/rekrutMentor");
let data: typeof import("@/lib/referral/getReferralData");
let konfirmasiSiswa: typeof import("@/app/api/siswa/sesi/route").PATCH;
let tinjauAdmin: typeof import("@/app/api/admin/sesi-review/route").PATCH;
let approval: typeof import("@/app/api/approval-mentor/route").POST;

before(async () => {
  const { supabaseServer } = await import("@/lib/supabase/server");
  (await import("./helpers/sesiUji")).izinkanSesiUji(supabaseServer);
  Object.assign(supabaseServer as unknown as Record<string, unknown>, {
    from: (t: string) => fake.from(t),
    rpc: (n: string, a: Record<string, unknown>) => fake.rpc(n, a),
  });
  rekrut = await import("@/lib/referral/rekrutMentor");
  data = await import("@/lib/referral/getReferralData");
  konfirmasiSiswa = (await import("@/app/api/siswa/sesi/route")).PATCH;
  tinjauAdmin = (await import("@/app/api/admin/sesi-review/route")).PATCH;
  approval = (await import("@/app/api/approval-mentor/route")).POST;
});

beforeEach(() => {
  db = {
    users: [{ id: "m-baru", nama: "Budi", email: "b@contoh.id" }],
    user_roles: [{ id: "peran-1", user_id: "m-baru", role_type: "mentor", status: "pending" }],
    sesi_kelas: [
      {
        id: "s-1",
        nomor_sesi: 10,
        mentor_id: "m-baru",
        dikonfirmasi_mentor: true,
        dikonfirmasi_mentor_pada: new Date().toISOString(),
        status_siswa: "belum",
        enrollment: { user_id: "u-siswa", kelas_id: "k-1", kelas: { nama: "Kelas" } },
      },
    ],
    referrals: [
      { id: "ref-1", referrer_id: "m-lama", referee_id: "m-baru", status: "dalam_proses", referee: { nama: "Budi", nama_panggilan: null } },
      { id: "ref-2", referrer_id: "m-lama", referee_id: "u-siswa", status: "terdaftar", referee: { nama: "Sari", nama_panggilan: null } },
    ],
    referral_rewards: [
      { id: "rw-1", referral_id: "ref-1", penerima: "referrer", sumber: "mentor_direkrut", jenis_reward: "poin", nominal_atau_poin: 500, status_pencairan: "tertunda", tanggal: "2026-12-01T00:00:00Z" },
    ],
    referral_reward_config: [{ id: 1, sesi_minimum_rekrut_mentor: 10 }],
    gamifikasi_profiles: [{ user_id: "m-lama", total_poin: 500, level: null }],
    gamifikasi_level_tier: [{ nama_level: "Perunggu", poin_minimum: 0 }],
    notifikasi: [],
  };
  fake = buatFakeSupabase(db);
  fake.rpcHandlers.proses_rekrut_mentor = () => ({ data: { status: "tertunda" }, error: null });
});

const dipanggil = () => fake.rpcLog.filter((c) => c.nama === "proses_rekrut_mentor").map((c) => c.args.p_mentor_user_id);

function minta(path: string, role: SessionRole, userId: string, body: unknown) {
  return new NextRequest(`http://localhost${path}`, {
    method: "PATCH",
    headers: { cookie: `${SESSION_COOKIE_NAME}=${createSessionToken({ userId, role })}` },
    body: JSON.stringify(body),
  });
}

describe("pemanggil RPC rekrutan", () => {
  it("memanggil per mentor; saat cair level perekrut dihitung ulang", async () => {
    fake.rpcHandlers.proses_rekrut_mentor = () => ({ data: { status: "cair", referrer_id: "m-lama" }, error: null });
    await rekrut.prosesRekrutMentor("m-baru");
    assert.deepEqual(dipanggil(), ["m-baru"]);
    assert.equal(db.gamifikasi_profiles[0].level, "Perunggu");
  });

  it("galat atau RPC belum ada tidak melempar", async () => {
    delete fake.rpcHandlers.proses_rekrut_mentor;
    await rekrut.prosesRekrutMentor("m-baru");
    await rekrut.prosesRekrutUntukSesi("tidak-ada");
  });

  it("penyegaran halaman perekrut hanya memproses rujukan yang berperan mentor", async () => {
    await rekrut.segarkanRekrutan("m-lama");
    assert.deepEqual(dipanggil(), ["m-baru"]);
  });
});

describe("pemicu di jalur sesi dan approval", () => {
  const konfirmasi = (ya: boolean) =>
    konfirmasiSiswa(minta("/api/siswa/sesi", "student", "u-siswa", { sesiId: "s-1", konfirmasi: ya }));

  it("siswa mengonfirmasi: diproses untuk mentor sesi itu; kegagalan RPC tidak menggagalkan", async () => {
    delete fake.rpcHandlers.proses_rekrut_mentor;
    assert.equal((await konfirmasi(true)).status, 200);
    assert.equal(db.sesi_kelas[0].status_siswa, "dikonfirmasi");
    assert.deepEqual(dipanggil(), ["m-baru"]);
  });

  it("siswa menyangkal: tidak diproses", async () => {
    await konfirmasi(false);
    assert.deepEqual(dipanggil(), []);
  });

  it("Admin menyetujui sesi: diproses; membatalkan: tidak", async () => {
    fake.rpcHandlers.putuskan_sesi_review = () => ({ data: true, error: null });
    const putus = (action: string) =>
      tinjauAdmin(minta("/api/admin/sesi-review", "admin", "u-admin", { sesiId: "s-1", action, alasan: "x" }));
    assert.equal((await putus("batalkan")).status, 200);
    assert.deepEqual(dipanggil(), []);
    assert.equal((await putus("setujui")).status, 200);
    assert.deepEqual(dipanggil(), ["m-baru"]);
  });

  it("Admin menyetujui mentor: rekrutan tercatat", async () => {
    const res = await approval(minta("/api/approval-mentor", "admin", "u-admin", { userRoleId: "peran-1", action: "setujui" }));
    assert.equal(res.status, 200);
    assert.deepEqual(dipanggil(), ["m-baru"]);
  });

  it("Admin menolak mentor: rekrutan diproses juga (RPC yang membatalkannya)", async () => {
    const res = await approval(minta("/api/approval-mentor", "admin", "u-admin", { userRoleId: "peran-1", action: "tolak" }));
    assert.equal(res.status, 200);
    assert.deepEqual(dipanggil(), ["m-baru"]);
  });

  it("penandaan sesi oleh mentor dan onboarding mentor memicu setelah tulisan berhasil, di luar respons", () => {
    assert.match(
      baca("app/api/mentor/sesi/route.ts"),
      /Sesi ini baru saja ditandai[\s\S]*jalankanSetelahRespons\("rekrut-mentor", \(\) => prosesRekrutMentor\(session\.userId\)\)/,
    );
    assert.match(
      baca("app/api/auth/lengkapi-profil/route.ts"),
      /if \(body\.role === "mentor"\) \{\s*await jalankanSetelahRespons\("rekrut-mentor", \(\) => prosesRekrutMentor\(userId\)\)/,
    );
    assert.match(baca("app/(protected)/(mentor)/honor/page.tsx"), /await segarkanRekrutan\(session\.userId\);[\s\S]*getRewardHistory/);
  });
});

describe("sumber dan status poin", () => {
  it("poin tertunda membawa sumber dan jumlah pertemuan dari konfigurasi", async () => {
    const [item] = await data.getRewardHistory("m-lama");
    assert.deepEqual(
      [item.sumber, item.statusPencairan, item.counterpartNama, item.menungguSesi],
      ["mentor_direkrut", "tertunda", "B***", 10],
    );
    assert.equal(alasanPoinTertunda(item.counterpartNama as string, 10), "menunggu B*** menyelesaikan 10 pertemuan");
    assert.match(baca("components/shared/ReferralSummary.tsx"), /jumlah\s+pertemuan minimum/);
  });

  it("baris tanpa kolom sumber (sebelum migrasi) tetap tampil", async () => {
    delete db.referral_rewards[0].sumber;
    db.referral_rewards[0].status_pencairan = "cair";
    const [item] = await data.getRewardHistory("m-lama");
    assert.deepEqual([item.sumber, item.menungguSesi], ["siswa_diajak", null]);
  });

  it("label tiap sumber berbeda; status ditulis Tertunda / Aktif dan ditampilkan", () => {
    assert.deepEqual(LABEL_SUMBER_POIN, {
      siswa_diajak: "Siswa yang kamu ajak",
      mentor_bawa_siswa: "Mentor membawa siswa baru",
      mentor_direkrut: "Mentor yang kamu rekrut",
      diajak: "Daftar pakai kode referral",
    });
    assert.deepEqual([LABEL_STATUS_POIN.tertunda, LABEL_STATUS_POIN.cair], ["Tertunda", "Aktif"]);
    const ui = baca("components/shared/ReferralSummary.tsx");
    for (const pakai of ["LABEL_SUMBER_POIN[item.sumber]", "LABEL_STATUS_POIN[item.statusPencairan]", "alasanPoinTertunda("]) {
      assert.ok(ui.includes(pakai), pakai);
    }
  });
});

describe("kartu statistik /referral", () => {
  const baris = (id: string, status: string, jenis = "siswa") => ({ id, referrer_id: "a", referee_id: `u-${id}`, status, jenis });
  const reward = (referral_id: string, status_pencairan: string, penerima = "referrer") => ({
    id: `r-${referral_id}-${penerima}`,
    referral_id,
    penerima,
    status_pencairan,
  });
  const kartu = async (...rows: ReturnType<typeof baris>[]) => {
    db.referrals = rows;
    db.referral_rewards = rows.map((r) => reward(r.id, "cair"));
    const s = await data.getReferralStats("a");
    return [s.totalPendaftaran, s.totalTerkonversi];
  };

  it("terdaftar dan dalam_proses dihitung pendaftaran, belum konversi", async () => {
    assert.deepEqual(await kartu(baris("1", "terdaftar")), [1, 0]);
    assert.deepEqual(await kartu(baris("1", "dalam_proses")), [1, 0]);
  });
  it("terkonversi tetap dihitung pendaftaran dan masuk konversi", async () => {
    assert.deepEqual(await kartu(baris("1", "terkonversi")), [1, 1]);
  });
  it("reward ditahan atau ditarik tidak masuk konversi; pendaftaran tetap", async () => {
    db.referrals = [baris("1", "terkonversi"), baris("2", "terkonversi"), baris("3", "terkonversi")];
    db.referral_rewards = [reward("1", "ditahan"), reward("2", "ditarik"), reward("3", "cair"), reward("3", "cair", "referee")];
    const s = await data.getReferralStats("a");
    assert.deepEqual([s.totalPendaftaran, s.totalTerkonversi], [3, 1]);
  });
  it("tidak_valid, rekrut_mentor, dan referral orang lain tidak dihitung", async () => {
    const lain = { ...baris("4", "terkonversi"), referrer_id: "b" };
    assert.deepEqual(
      await kartu(baris("1", "terdaftar"), baris("2", "tidak_valid"), baris("3", "terkonversi", "rekrut_mentor"), lain),
      [1, 0],
    );
  });
});
