import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { convertReferralOnPayment } from "@/lib/referral/convertReferralOnPayment";
import {
  notifyPembayaranBerhasil,
  notifyMentorsSiswaBaruDaftar,
  notifyMentorOfflineSiswaBaruDaftar,
  notifyAksesLatihanAktif,
} from "@/lib/notifikasi/notify";
import { formatJadwalRingkas } from "@/lib/shared/formatJadwal";
import { generateSesiKelasUntukEnrollment, type GenerateSesiResult } from "@/lib/absensi/generateSesiKelas";
import { kabariSiswaPembayaranBerhasil } from "@/lib/notifikasi/pembayaranBerhasil";
import { catatAnomaliPembayaran } from "@/lib/payment/anomali";

/**
 * Alur pasca-lunas BERSAMA — PRD Bagian 8 BR-19 (status cuma berubah lewat
 * webhook gateway / override Admin) & BR-10/BR-11 (referral). Dipakai webhook
 * Mayar, recheck Admin, dan (dormant) webhook Midtrans — JANGAN disalin.
 *
 * Idempotensi: status diubah BERSYARAT menunggu -> berhasil; cuma pemanggil
 * yang "menang" yang menjalankan langkah sekali-jalan (promo, referral,
 * notifikasi). Langkah enrollment (enrollments, enrollment_subtes, sesi_kelas)
 * aman diulang, jadi dijalankan lagi tiap ada notifikasi untuk payment yang
 * sudah 'berhasil' — kalau run sebelumnya gagal di tengah (HTTP 500 -> Mayar
 * kirim ulang), run berikutnya melengkapinya tanpa membuat data ganda.
 *
 * item_type 'paket_latihan' (db/add_latihan_3b1.sql): akses dibuat oleh RPC latihan_fulfill_pembayaran dari SNAPSHOT pembelian
 * (satu transaksi, idempoten per payment+subtes). Referral SENGAJA dilewati (hanya pembayaran kelas yang memicu referral).
 */

const PAYMENT_COLUMNS =
  "id, user_id, item_type, item_id, kode_promo_id, status, mentor_offline_id, lokasi_siswa_lat, lokasi_siswa_lng, jadwal_pilihan";

type PaymentRow = Record<string, unknown> & { id: string; user_id: string; item_type: string; item_id: string };

/** Langkah pasca-lunas yang wajib sukses ternyata gagal — pemanggil membalas HTTP 500 supaya gateway mengirim ulang. */
export class PascaLunasError extends Error {
  constructor(step: string, cause: unknown) {
    const code = (cause as { code?: string } | null)?.code;
    super(`Langkah pasca-lunas gagal: ${step}${code ? ` (kode ${code})` : ""}`);
    this.name = "PascaLunasError";
  }
}

export type TandaiLunasOutcome = "diproses" | "sudah_lunas" | "bukan_menunggu" | "tidak_ditemukan";

/**
 * Tandai payment lunas (menunggu -> berhasil, bersyarat) lalu jalankan alur
 * pasca-lunas. Pemanggil WAJIB sudah memverifikasi status & nominal ke API
 * gateway sebelum memanggil ini.
 */
export async function tandaiLunasDanProses(paymentId: string, opts: { metode: string | null }): Promise<TandaiLunasOutcome> {
  const { data: claimed, error: claimError } = await supabaseServer
    .from("payments")
    .update({ status: "berhasil", metode: opts.metode, tanggal_lunas: new Date().toISOString() })
    .eq("id", paymentId)
    .eq("status", "menunggu")
    .select(PAYMENT_COLUMNS)
    .maybeSingle();
  if (claimError) throw new PascaLunasError("update payments berhasil", claimError);

  if (claimed) {
    await jalankanPascaLunas(claimed as PaymentRow, { pertamaKali: true });
    return "diproses";
  }

  const { data: current, error: currentError } = await supabaseServer
    .from("payments")
    .select(PAYMENT_COLUMNS)
    .eq("id", paymentId)
    .maybeSingle();
  if (currentError) throw new PascaLunasError("query payments", currentError);
  if (!current) return "tidak_ditemukan";
  if (current.status !== "berhasil") return "bukan_menunggu";

  await jalankanPascaLunas(current as PaymentRow, { pertamaKali: false });
  return "sudah_lunas";
}

/**
 * `pertamaKali` = pemanggil ini yang baru saja mengubah status jadi 'berhasil'.
 * Dipakai juga webhook Midtrans lama (yang punya kunci idempotensinya sendiri).
 */
export async function jalankanPascaLunas(payment: PaymentRow, opts: { pertamaKali: boolean }): Promise<void> {
  if (payment.item_type === "paket_latihan") {
    // Pemakaian promo idempoten per payment di database, jadi aman di setiap run (run ulang melengkapi yang gagal).
    await pakaiKodePromoPaket(payment);
    await berikanAksesPaketLatihan(payment);
    return; // TANPA referral: dilewati secara eksplisit.
  }
  if (opts.pertamaKali) {
    // Sekali jalan & tidak bergantung pada enrollment — gagal di sini cukup di-log.
    await pakaiKodePromoKelas(payment);
  }
  // Idempoten di database, jadi ikut diulang saat pembayaran diproses ulang.
  await convertReferralOnPayment(payment.id);

  if (payment.item_type !== "kelas") return;

  const hasil = await pastikanEnrollment(payment);

  // Notifikasi sekali: oleh pemenang, atau oleh run ulang yang ternyata baru
  // melengkapi sesi_kelas (berarti run pertama gagal sebelum sempat notifikasi).
  if (!opts.pertamaKali && hasil.sesi !== "dibuat") return;

  const kelasId = payment.item_id;
  // Kanal luar web (email/WhatsApp) memakai id payment sebagai kunci kejadian.
  const siswa = { kejadianId: payment.id, siswaUserId: payment.user_id };
  const kelasNama = (hasil.kelas?.nama as string) ?? "kamu";
  const jadwalDisplay = formatJadwalRingkas(hasil.kelas?.jadwal);

  await notifyPembayaranBerhasil(payment.user_id, kelasId, kelasNama);

  // Email bukti pembayaran ke siswa: HANYA eksekusi pertama setelah lunas. Berjalan SETELAH
  // respons (jalankanSetelahRespons), tidak pernah melempar galat, dan tidak menunggu layanan email.
  if (opts.pertamaKali) await kabariSiswaPembayaranBerhasil(payment.id);

  // Offline: notif HANYA ke mentor_offline_id yang dipilih siswa saat checkout
  // (kelas offline tidak punya kelas_subtes_mentor/kelas_mentor).
  if (hasil.kelas?.mode_pembelajaran === "offline") {
    if (payment.mentor_offline_id) {
      await notifyMentorOfflineSiswaBaruDaftar(payment.mentor_offline_id as string, kelasId, kelasNama, jadwalDisplay, siswa);
    }
  } else {
    await notifyMentorsSiswaBaruDaftar(kelasId, kelasNama, jadwalDisplay, hasil.subtesIds, siswa);
  }
}

/** Status pakai_kode_promo yang berarti "sudah ditangani di database"; selain ini (fungsi belum ada/tak dikenal) kelas memakai cara lama. */
const STATUS_PROMO_SELESAI = ["dihitung", "sudah_dihitung", "melebihi_batas", "tanpa_promo"];

/** Fungsi SQL belum ada (migrasi belum dijalankan): kode lama tetap harus berjalan. */
function rpcTidakTersedia(error: { code?: string } | null): boolean {
  return error?.code === "PGRST202" || error?.code === "42883";
}

/**
 * Kelas: hitung lewat RPC atomik pakai_kode_promo (satu UPDATE bersyarat, idempoten per payment). Pembayaran tidak boleh gagal
 * gara-gara promo: bila RPC tidak bisa dipakai, jatuh ke cara lama (baca lalu tulis) seperti sebelum PR 3b-1.
 */
async function pakaiKodePromoKelas(payment: PaymentRow): Promise<void> {
  const kodePromoId = (payment.kode_promo_id as string | null) ?? null;
  if (!kodePromoId) return;
  try {
    const { data, error } = await supabaseServer.rpc("pakai_kode_promo", { p_kode_promo_id: kodePromoId, p_payment_id: payment.id });
    const status = (data as { status?: string } | null)?.status ?? "";
    if (!error && STATUS_PROMO_SELESAI.includes(status)) {
      if (status === "melebihi_batas") console.warn(`[fulfillPayment] kuota promo penuh saat payment ${payment.id} lunas; kelas tetap diberikan.`);
      return;
    }
    console.warn(`[fulfillPayment] RPC pakai_kode_promo tidak bisa dipakai (${error ? `kode ${error.code ?? "?"}` : `status ${status || "kosong"}`}); memakai cara lama.`);
  } catch (error) {
    console.warn("[fulfillPayment] RPC pakai_kode_promo gagal; memakai cara lama:", (error as Error).message);
  }
  await tambahPemakaianPromoCaraLama(kodePromoId);
}

/** Paket Latihan: promo wajib lewat RPC atomik; galat = run gagal supaya webhook dikirim ulang (idempoten). */
async function pakaiKodePromoPaket(payment: PaymentRow): Promise<void> {
  const kodePromoId = (payment.kode_promo_id as string | null) ?? null;
  if (!kodePromoId) return;
  const { data, error } = await supabaseServer.rpc("pakai_kode_promo", { p_kode_promo_id: kodePromoId, p_payment_id: payment.id });
  const status = (data as { status?: string } | null)?.status ?? "";
  if (error || !STATUS_PROMO_SELESAI.includes(status)) {
    await catatAnomaliPembayaran(payment.id, "fulfillment_gagal", "Pemakaian kode promo gagal dicatat; akan dicoba lagi saat webhook dikirim ulang.");
    throw new PascaLunasError("pakai_kode_promo", error);
  }
}

/**
 * Akses Paket Latihan dari snapshot pembelian. 'refunded' (lunas terlambat setelah refund) TIDAK menghidupkan akses dan
 * bukan galat yang bisa diulang (anomali sudah dicatat di SQL). Selain 'ok', run gagal -> HTTP 500 + anomali.
 */
async function berikanAksesPaketLatihan(payment: PaymentRow): Promise<void> {
  const { data, error } = await supabaseServer.rpc("latihan_fulfill_pembayaran", { p_payment_id: payment.id });
  const hasil = (data ?? null) as { status?: string; diberikan?: number } | null;
  if (error || !hasil?.status) {
    await catatAnomaliPembayaran(payment.id, "fulfillment_gagal", "Akses Paket Latihan gagal diberikan; webhook akan dikirim ulang.");
    throw new PascaLunasError("latihan_fulfill_pembayaran", error);
  }
  if (hasil.status === "refunded") {
    console.warn(`[fulfillPayment] payment ${payment.id} sudah refunded; akses paket tidak diberikan.`);
    return;
  }
  if (hasil.status !== "ok") {
    // snapshot_tidak_valid sudah dicatat sebagai anomali oleh SQL; status lain (tidak lazim) dicatat di sini.
    if (hasil.status !== "snapshot_tidak_valid") {
      await catatAnomaliPembayaran(payment.id, "fulfillment_gagal", `Fulfillment Paket Latihan berstatus '${hasil.status}'.`);
    }
    throw new PascaLunasError(`latihan_fulfill_pembayaran (${hasil.status})`, null);
  }
  // Pemberitahuan singkat "akses aktif" hanya saat akses benar-benar baru dibuat (bukan run ulang).
  if ((hasil.diberikan ?? 0) > 0) await notifyAksesLatihanAktif(payment.user_id);
}

async function tambahPemakaianPromoCaraLama(kodePromoId: string | null): Promise<void> {
  if (!kodePromoId) return;
  const { data: promo, error: fetchError } = await supabaseServer
    .from("kode_promo")
    .select("jumlah_terpakai")
    .eq("id", kodePromoId)
    .maybeSingle();
  if (fetchError) {
    console.error("[fulfillPayment] query kode_promo failed:", fetchError);
    return;
  }
  if (!promo) return;
  const { error: updateError } = await supabaseServer
    .from("kode_promo")
    .update({ jumlah_terpakai: (promo.jumlah_terpakai as number) + 1 })
    .eq("id", kodePromoId);
  if (updateError) {
    console.error("[fulfillPayment] update kode_promo.jumlah_terpakai failed:", updateError);
  }
}

/** true = pendaftaran lama keluar karena refund; false = pendaftaran baru / bukan bekas refund; "tidak_tahu" = gagal membaca. */
async function pendaftaranBekasRefund(payment: PaymentRow): Promise<boolean | "tidak_tahu"> {
  const { data, error } = await supabaseServer
    .from("enrollments")
    .select("alasan_keluar")
    .eq("user_id", payment.user_id)
    .eq("kelas_id", payment.item_id)
    .maybeSingle();
  if (error) return "tidak_tahu";
  return data?.alasan_keluar === "refund";
}

/** Langkah yang aman diulang — error apa pun dilempar sebagai PascaLunasError. */
async function pastikanEnrollment(payment: PaymentRow): Promise<{
  subtesIds: string[];
  kelas: Record<string, unknown> | null;
  sesi: GenerateSesiResult | "tanpa_sesi";
}> {
  // Beli ulang setelah refund: pendaftaran lama (alasan_keluar='refund') dijadikan aktif sepenuhnya SEBELUM upsert di bawah.
  // RPC belum ada (migrasi belum jalan) = perilaku lama. Galat lain: untuk pendaftaran bekas refund run gagal supaya dicoba ulang
  // (kalau dilanjutkan, siswa tampil "sudah keluar"); untuk pendaftaran BARU hanya dicatat (log + anomali) dan pembayaran diproses seperti dulu.
  const { error: ulangError } = await supabaseServer.rpc("enrollment_aktifkan_ulang", {
    p_user_id: payment.user_id,
    p_kelas_id: payment.item_id,
    p_payment_id: payment.id,
  });
  if (ulangError) {
    if (rpcTidakTersedia(ulangError)) {
      console.warn("[fulfillPayment] RPC enrollment_aktifkan_ulang belum ada; memakai perilaku lama.");
    } else {
      // Tidak bisa memastikan "bukan bekas refund" -> perlakukan sebagai bekas refund (gagal keras, aman untuk diulang).
      if ((await pendaftaranBekasRefund(payment)) !== false) throw new PascaLunasError("enrollment_aktifkan_ulang", ulangError);
      console.error(`[fulfillPayment] enrollment_aktifkan_ulang gagal (kode ${ulangError.code ?? "?"}) untuk pendaftaran baru; dilanjutkan.`);
      await catatAnomaliPembayaran(
        payment.id,
        "fulfillment_gagal",
        `Pengecekan beli-ulang-setelah-refund gagal (kode ${ulangError.code ?? "?"}); pendaftaran baru tetap diproses.`,
      );
    }
  }

  const { data: enrollment, error: enrollmentError } = await supabaseServer
    .from("enrollments")
    .upsert(
      {
        user_id: payment.user_id,
        kelas_id: payment.item_id,
        status_pembayaran: "lunas",
        mentor_offline_id: payment.mentor_offline_id ?? null,
        lokasi_siswa_lat: payment.lokasi_siswa_lat ?? null,
        lokasi_siswa_lng: payment.lokasi_siswa_lng ?? null,
        // Pilihan Jadwal Siswa (PRD 7.5.8) — ditampung di payments saat checkout.
        jadwal_pilihan: payment.jadwal_pilihan ?? null,
      },
      { onConflict: "user_id,kelas_id" },
    )
    .select("id")
    .single();
  if (enrollmentError || !enrollment) throw new PascaLunasError("upsert enrollments", enrollmentError);
  const enrollmentId = enrollment.id as string;

  // Sesi pilihan siswa (kelas private online): kolom diisi saat checkout HANYA bila siswa memilih jumlah sesi.
  // NULL = perilaku lama (sesi_kelas = kelas.jumlah_sesi). Upsert di bawah aman diulang (idempoten).
  const { data: dibeliRow, error: dibeliError } = await supabaseServer
    .from("payments")
    .select("jumlah_sesi_dibeli, sesi_tambahan")
    .eq("id", payment.id)
    .maybeSingle();
  if (dibeliError) throw new PascaLunasError("query payments sesi dibeli", dibeliError);
  const sesiDibeli = typeof dibeliRow?.jumlah_sesi_dibeli === "number" ? (dibeliRow.jumlah_sesi_dibeli as number) : null;
  if (sesiDibeli !== null) {
    const { error: totalError } = await supabaseServer
      .from("enrollments")
      .update({ jumlah_sesi_total: sesiDibeli, sesi_tambahan: Number(dibeliRow?.sesi_tambahan ?? 0) })
      .eq("id", enrollmentId);
    if (totalError) throw new PascaLunasError("update enrollments jumlah_sesi_total", totalError);
  }

  // Pilihan Subtes dari payment_subtes_pilihan (ditampung saat checkout) ->
  // enrollment_subtes — dasar filter Materi & notifikasi mentor.
  const { data: pilihan, error: pilihanError } = await supabaseServer
    .from("payment_subtes_pilihan")
    .select("subtes_id, jumlah_sesi")
    .eq("payment_id", payment.id);
  if (pilihanError) throw new PascaLunasError("query payment_subtes_pilihan", pilihanError);

  const subtesIds = (pilihan ?? []).map((row) => row.subtes_id as string);
  if (subtesIds.length > 0) {
    const kuotaPer = new Map(
      (pilihan ?? []).map((row) => [row.subtes_id as string, typeof row.jumlah_sesi === "number" ? (row.jumlah_sesi as number) : null]),
    );
    const { error: subtesError } = await supabaseServer
      .from("enrollment_subtes")
      .upsert(
        subtesIds.map((subtesId) => {
          const kuota = kuotaPer.get(subtesId) ?? null;
          return { enrollment_id: enrollmentId, subtes_id: subtesId, ...(sesiDibeli !== null && kuota !== null ? { kuota_sesi: kuota } : {}) };
        }),
        { onConflict: "enrollment_id,subtes_id", ignoreDuplicates: true },
      );
    if (subtesError) throw new PascaLunasError("upsert enrollment_subtes", subtesError);
  }

  const { data: kelas, error: kelasError } = await supabaseServer
    .from("kelas")
    .select("nama, jadwal, mode_pembelajaran, jumlah_sesi")
    .eq("id", payment.item_id)
    .maybeSingle();
  if (kelasError) throw new PascaLunasError("query kelas", kelasError);

  // Absensi (PRD 7.5.5) — sesi_kelas 1..N begitu enrollment 'lunas' ada. N = sesi yang dibeli bila terisi,
  // selain itu kelas.jumlah_sesi (perilaku lama).
  let sesi: GenerateSesiResult | "tanpa_sesi" = "tanpa_sesi";
  const jumlahSesiGenerate = sesiDibeli ?? (kelas?.jumlah_sesi as number | null | undefined);
  if (jumlahSesiGenerate) {
    sesi = await generateSesiKelasUntukEnrollment(enrollmentId, jumlahSesiGenerate);
    if (sesi === "gagal") throw new PascaLunasError("generate sesi_kelas", null);
  }

  return { subtesIds, kelas: kelas ?? null, sesi };
}
