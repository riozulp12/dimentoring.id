import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { getKelasForCheckout, getKelasSubtesOptions, isKelasSudahLunas } from "@/lib/payment/getKelasForCheckout";
import { getOfflineMentorOptions } from "@/lib/payment/getOfflineMentorOptions";
import { hitungCheckout } from "@/lib/payment/hitungCheckout";
import { validasiSebaranSesi } from "@/lib/shared/sebaranSesiSubtes";
import { generateOrderId } from "@/lib/payment/generateOrderId";
import { getPaymentProvider } from "@/lib/payment/provider";
import { MayarError } from "@/lib/payment/mayar";
import { computeExpiredAt, computeTagihan, parseFeeBorneByCustomer, resolveAppBaseUrl } from "@/lib/payment/mayarLogic";
import { validateJadwalPilihan } from "@/lib/shared/jadwalPilihan";
import { cekKetersediaanCheckout } from "@/lib/shared/slotTerisi";
import { getKetersediaanKelas } from "@/lib/jadwal/slotTerisi";
import { CHECKOUT_BLOCK_MESSAGE, PESAN_PENDAFTARAN_DITUTUP, getCheckoutBlockReason, isCheckoutInternalReady } from "@/lib/shared/checkoutGuard";
import { cekSubtesDipilihTersedia, getKetersediaanSubtes } from "@/lib/kelas/subtesTersedia";

/**
 * Buat transaksi Payment — PRD Bagian 8 BR-19 (status hanya berubah lewat
 * webhook/admin override) & Bagian 13 (payments). Harga & diskon SELALU
 * dihitung ulang di sini dari database, JANGAN pernah percaya angka dari
 * body request (client bisa memanipulasi devtools/curl).
 *
 * Gateway lewat lib/payment/provider.ts (Mayar): payment request dibuat DULU
 * di gateway, lalu id-nya disimpan ke payments.gateway_reference dengan status
 * 'menunggu' dalam INSERT yang sama. Frontend redirect ke link pembayaran.
 */

interface CreatePaymentBody {
  kelasId?: string;
  kodePromo?: string;
  /** Pilihan Subtes siswa untuk kelas paket (kelas_subtes > 1) — WAJIB 1-3
   * kalau kelas ini paket, diabaikan sepenuhnya kalau bukan (server yang
   * menentukan pool aslinya lewat kelas_subtes, bukan percaya array ini
   * mentah-mentah). */
  subtesIds?: string[];
  /** WAJIB kalau kelas.mode_pembelajaran='offline' — mentor pilihan siswa dari
   * daftar /api/payment/offline-mentors, DIVALIDASI ULANG di sini (server
   * tidak percaya mentorOfflineId mentah dari client, sama prinsipnya dengan
   * subtesIds/harga). lokasiSiswaLat/Lng dari navigator.geolocation browser
   * siswa, ditampung di payments dulu sampai webhook pindahkan ke enrollments. */
  mentorOfflineId?: string;
  lokasiSiswaLat?: number;
  lokasiSiswaLng?: number;
  /** Pilihan jadwal siswa (PRD 7.5.8), array {hari, jam_mulai} urut prioritas,
   * maks. 2. DIVALIDASI ULANG terhadap kelas.jadwal di server; diabaikan kalau
   * saklar kelas mati atau kelas offline. */
  jadwalPilihan?: unknown;
  /** Sesi pilihan siswa (kelas private online; hanya dipakai bila SESI_PILIHAN_AKTIF=true, selain itu diabaikan).
   * Total sesi + sebaran per subtes [{ subtesId, jumlahSesi }]. Harga TIDAK pernah diambil dari body —
   * dihitung ulang di server lewat lib/payment/hitungCheckout.ts. */
  jumlahSesiTotal?: unknown;
  sesiPerSubtes?: unknown;
}

const MAX_SUBTES_PILIHAN = 3;

function errorResponse(message: string, status: number) {
  return NextResponse.json({ success: false, error: message }, { status });
}

const MAX_ORDER_ID_ATTEMPTS = 5;

export async function POST(request: NextRequest) {
  const session = await bacaSesi(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) {
    return errorResponse("Belum login.", 401);
  }
  if (session.role !== "student") {
    return errorResponse("Cuma Siswa yang bisa checkout kelas.", 403);
  }

  let body: CreatePaymentBody;
  try {
    body = await request.json();
  } catch {
    return errorResponse("Body request harus JSON yang valid.", 400);
  }

  const kelasId = body.kelasId;
  if (!kelasId || typeof kelasId !== "string") {
    return errorResponse("Kelas tidak valid.", 400);
  }

  const kelas = await getKelasForCheckout(kelasId);
  if (!kelas) {
    return errorResponse("Kelas tidak ditemukan.", 404);
  }

  // Pendaftaran ditutup Admin (kelas.pendaftaran_ditutup): tolak pembayaran BARU. Tidak menyentuh webhook/fulfillPayment —
  // pembayaran yang sudah terlanjur dibuat tetap diproses seperti biasa.
  if (kelas.pendaftaranDitutup) {
    return errorResponse(`${PESAN_PENDAFTARAN_DITUTUP}.`, 409);
  }

  // Guard checkout internal (fail-closed) — sama dengan halaman /checkout,
  // dicek ulang di sini karena API bisa dipanggil langsung tanpa halamannya.
  const blockReason = getCheckoutBlockReason({
    isReady: isCheckoutInternalReady(),
    linkPendaftaran: kelas.linkPendaftaran,
  });
  if (blockReason) {
    return errorResponse(CHECKOUT_BLOCK_MESSAGE[blockReason], 403);
  }

  if (await isKelasSudahLunas(session.userId, kelasId)) {
    return errorResponse("Kamu sudah terdaftar di kelas ini.", 409);
  }

  // Pool Subtes ASLI dari server (kelas_subtes) — JANGAN pernah percaya
  // subtesIds dari body kalau bukan bagian dari pool ini (client bisa
  // memanipulasi devtools/curl, sama prinsipnya dengan harga di atas).
  const subtesPool = await getKelasSubtesOptions(kelasId);
  const subtesPoolIds = new Set(subtesPool.map((s) => s.id));
  let resolvedSubtesIds: string[] = [];
  if (subtesPool.length > 1) {
    const requested = Array.isArray(body.subtesIds)
      ? Array.from(new Set(body.subtesIds.filter((id): id is string => typeof id === "string" && subtesPoolIds.has(id))))
      : [];
    if (requested.length < 1 || requested.length > MAX_SUBTES_PILIHAN) {
      return errorResponse(`Pilih minimal 1, maksimal ${MAX_SUBTES_PILIHAN} subtes.`, 400);
    }
    resolvedSubtesIds = requested;
    // Hanya kelas paket ONLINE (kondisi SAMA dengan UI: isPaket = !isOffline && subtes > 1).
    // Kelas offline: mentor dipilih siswa per jarak (getOfflineMentorOptions), bukan pasangan subtes.
    if (kelas.modePembelajaran !== "offline") {
      // Subtes tanpa mentor aktif tidak boleh dijual: aturan SAMA dengan UI checkout
      // (lib/kelas/subtesTersedia.ts), dihitung ulang di server.
      const ketersediaan = await getKetersediaanSubtes(kelasId, subtesPool);
      if (!ketersediaan) {
        // fail-closed: ketersediaan tidak bisa dipastikan -> jangan jual
        return errorResponse("Gagal memeriksa ketersediaan subtes. Coba lagi nanti.", 500);
      }
      if (!ketersediaan.kelasBisaDibeli) {
        return errorResponse("Kelas ini belum bisa didaftar karena belum ada mentor untuk subtesnya.", 409);
      }
      const cek = cekSubtesDipilihTersedia(ketersediaan, resolvedSubtesIds);
      if (!cek.ok) {
        return errorResponse(cek.error, 409);
      }
    }
  } else {
    // Kelas tunggal/tanpa subtes — otomatis, tidak minta siswa pilih apa pun.
    resolvedSubtesIds = subtesPool.map((s) => s.id);
  }

  // Kelas offline: mentor TIDAK ditentukan di muka waktu bikin kelas —
  // otomatis di-assign berdasar jarak terdekat, tapi siswa yang pilih dari
  // daftar (bukan dipaksa otomatis yang paling dekat). Validasi ulang di sini
  // (bukan cuma percaya /api/payment/offline-mentors yang dipanggil sebelumnya)
  // supaya mentorId yang tersimpan benar-benar qualified.
  let mentorOfflineId: string | null = null;
  let lokasiSiswaLat: number | null = null;
  let lokasiSiswaLng: number | null = null;
  if (kelas.modePembelajaran === "offline") {
    const lat = Number(body.lokasiSiswaLat);
    const lng = Number(body.lokasiSiswaLng);
    if (!body.mentorOfflineId || typeof body.mentorOfflineId !== "string") {
      return errorResponse("Pilih mentor tatap muka dulu sebelum checkout.", 400);
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return errorResponse("Lokasi kamu tidak valid. Izinkan akses lokasi lalu coba lagi.", 400);
    }
    const subtesIdForMatching = subtesPool[0]?.id;
    if (!subtesIdForMatching) {
      return errorResponse("Kelas ini belum punya Subtes yang diatur. Hubungi Admin.", 400);
    }
    const qualifiedMentors = await getOfflineMentorOptions(subtesIdForMatching, lat, lng);
    const isQualified = qualifiedMentors.some((m) => m.mentorId === body.mentorOfflineId);
    if (!isQualified) {
      return errorResponse(
        "Belum ada mentor tatap muka tersedia untuk mapel ini di area kamu, atau mentor yang dipilih sudah tidak tersedia.",
        409,
      );
    }
    mentorOfflineId = body.mentorOfflineId;
    lokasiSiswaLat = lat;
    lokasiSiswaLng = lng;
  }

  const jadwalPilihanResult = validateJadwalPilihan(body.jadwalPilihan, kelas);
  if (!jadwalPilihanResult.ok) {
    return errorResponse(jadwalPilihanResult.error, 400);
  }

  // Ketersediaan jadwal & kapasitas (lib/shared/slotTerisi.ts + kapasitasKelas.ts): slot penuh / kelas penuh /
  // gagal baca ditolak DI SINI — sebelum promo, invoice gateway, dan INSERT payments (fail-closed).
  const penolakan = cekKetersediaanCheckout(await getKetersediaanKelas(kelasId), jadwalPilihanResult.value);
  if (penolakan) return errorResponse(penolakan.error, penolakan.status);

  const hitung = await hitungCheckout({
    kelas,
    jumlahSubtes: Math.max(1, resolvedSubtesIds.length),
    kodePromo: typeof body.kodePromo === "string" ? body.kodePromo : undefined,
    jumlahSesiTotal: body.jumlahSesiTotal,
  });
  if (!hitung.ok) {
    return errorResponse(hitung.error, hitung.status);
  }
  const kodePromoId: string | null = hitung.data.promo?.promoId ?? null;
  const total = hitung.data.total;
  const sesiPilihan = hitung.data.sesiPilihan;

  let sebaranSesi: { subtesId: string; jumlahSesi: number }[] = [];
  if (sesiPilihan) {
    const sebaran = validasiSebaranSesi({
      subtesIds: resolvedSubtesIds,
      sesiTotal: sesiPilihan.sesiTotal,
      sesiPerSubtes: body.sesiPerSubtes,
    });
    if (!sebaran.ok) return errorResponse(sebaran.error, 400);
    sebaranSesi = sebaran.perSubtes;
  }

  const { data: user, error: userError } = await supabaseServer
    .from("users")
    .select("email")
    .eq("id", session.userId)
    .maybeSingle();

  if (userError || !user) {
    console.error("[payment/create] query user failed:", userError);
    return errorResponse("Gagal memuat data akun. Coba lagi nanti.", 500);
  }

  const tagihan = computeTagihan(total);
  if (parseFeeBorneByCustomer(process.env.PAYMENT_FEE_BORNE_BY_CUSTOMER)) {
    // Request Payment Mayar tidak mendukung biaya ditanggung pembeli — tagihan
    // tetap harga final. Lihat docs/Checklist_Fitur_Dimentoring.md.
    console.warn("[payment/create] PAYMENT_FEE_BORNE_BY_CUSTOMER=true diabaikan: tidak didukung Request Payment Mayar.");
  }
  const appBaseUrl = resolveAppBaseUrl(process.env.APP_BASE_URL, request.nextUrl.origin);
  const provider = getPaymentProvider();

  let paymentId: string | null = null;
  let orderId: string | null = null;
  let paymentUrl: string | null = null;

  for (let attempt = 0; attempt < MAX_ORDER_ID_ATTEMPTS; attempt++) {
    const candidateOrderId = generateOrderId();

    let gateway;
    try {
      gateway = await provider.createPayment({
        orderId: candidateOrderId,
        amount: tagihan,
        title: kelas.nama,
        email: (user.email as string | null) ?? null,
        description: `Dimentoring ${candidateOrderId}`,
        redirectUrl: `${appBaseUrl}/payment-status/${candidateOrderId}`,
        expiredAt: computeExpiredAt(new Date()),
      });
    } catch (gatewayError) {
      console.error(`[payment/create] ${provider.name} createPayment failed:`, (gatewayError as Error).message);
      // Mayar menolak create dengan isi sama (email + nominal) dalam 1 menit.
      if (gatewayError instanceof MayarError && gatewayError.httpStatus === 429) {
        return errorResponse("Permintaan pembayaran terlalu cepat. Tunggu 1 menit lalu coba lagi.", 429);
      }
      return errorResponse("Gagal membuat transaksi pembayaran ke gateway. Coba lagi nanti.", 502);
    }

    const { data: inserted, error: insertError } = await supabaseServer
      .from("payments")
      .insert({
        user_id: session.userId,
        item_type: "kelas",
        item_id: kelasId,
        jumlah_sebelum_diskon: hitung.data.hargaSebelumPromo,
        jumlah: tagihan,
        status: "menunggu",
        kode_promo_id: kodePromoId,
        order_id: candidateOrderId,
        gateway_reference: gateway.gatewayReference,
        mentor_offline_id: mentorOfflineId,
        lokasi_siswa_lat: lokasiSiswaLat,
        lokasi_siswa_lng: lokasiSiswaLng,
        jadwal_pilihan: jadwalPilihanResult.value,
        // Kolom sesi pilihan HANYA ditulis bila siswa memilih jumlah sesi (saklar hidup); selain itu baris persis seperti dulu.
        ...(sesiPilihan
          ? {
              jumlah_sesi_dibeli: sesiPilihan.sesiTotal,
              sesi_tambahan: sesiPilihan.sesiTambahan,
              harga_per_sesi_tambahan: sesiPilihan.hargaPerSesiTambahan,
              biaya_sesi_tambahan: sesiPilihan.biayaSesiTambahan,
            }
          : {}),
      })
      .select("id, order_id")
      .single();

    if (!insertError) {
      paymentId = inserted.id as string;
      orderId = inserted.order_id as string;
      paymentUrl = gateway.paymentUrl;
      break;
    }

    // Payment request di gateway yang tidak tersimpan dibiarkan kedaluwarsa
    // sendiri (expiredAt) — tidak pernah bisa dicocokkan ke payments mana pun.
    const isOrderIdCollision = insertError.code === "23505" && insertError.message.includes("order_id");
    if (!isOrderIdCollision) {
      console.error("[payment/create] insert payments failed:", insertError);
      return errorResponse("Gagal membuat transaksi pembayaran. Coba lagi nanti.", 500);
    }
  }

  if (!paymentId || !orderId || !paymentUrl) {
    console.error("[payment/create] gagal generate order_id unik setelah beberapa percobaan.");
    return errorResponse("Gagal membuat transaksi pembayaran. Coba lagi nanti.", 500);
  }

  // Tampung pilihan Subtes di sini dulu (enrollments belum ada — baru dibuat
  // webhook kalau payment sukses) — dipindahkan ke enrollment_subtes oleh
  // webhook, lihat lib/payment/fulfillPayment.ts.
  if (resolvedSubtesIds.length > 0) {
    const { error: pilihanInsertError } = await supabaseServer
      .from("payment_subtes_pilihan")
      .insert(
        resolvedSubtesIds.map((subtesId) => {
          const jumlahSesi = sebaranSesi.find((s) => s.subtesId === subtesId)?.jumlahSesi;
          return { payment_id: paymentId, subtes_id: subtesId, ...(sesiPilihan && jumlahSesi ? { jumlah_sesi: jumlahSesi } : {}) };
        }),
      );
    if (pilihanInsertError) {
      console.error("[payment/create] insert payment_subtes_pilihan failed:", pilihanInsertError);
      await supabaseServer.from("payments").update({ status: "gagal" }).eq("id", paymentId);
      return errorResponse("Gagal menyimpan pilihan subtes. Coba lagi nanti.", 500);
    }
  }

  return NextResponse.json({ success: true, paymentUrl, orderId });
}
