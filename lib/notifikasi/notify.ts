import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { kabariMentorSiswaBaru, type MentorPenerima } from "@/lib/notifikasi/siswaBaru";
import { jalankanSetelahRespons } from "@/lib/notifikasi/setelahRespons";
import { statusPenerimaanSubtes } from "@/lib/shared/penerimaanSiswa";

/**
 * Helper INSERT notifikasi — dipanggil dari route yang memicu kejadian nyata
 * (PRD Bagian 8 BR-2/BR-31, Bagian 13: tabel `notifikasi`), bukan diinsert
 * langsung dari tiap route supaya bentuk baris konsisten di satu tempat.
 */

export type NotifikasiTipe = "approval_mentor" | "materi_baru" | "konten_review" | "sistem";

interface NotifikasiInsertRow {
  user_id: string;
  tipe: NotifikasiTipe;
  judul: string;
  pesan?: string | null;
  link_tujuan?: string | null;
}

/**
 * Siapa siswa barunya + id kejadiannya (payments.id untuk checkout,
 * enrollments.id untuk pendaftaran manual Admin). Dipakai kanal LUAR web
 * (email & WhatsApp) saja; lonceng di dalam web tetap tanpa nama siswa.
 */
export interface SiswaBaruInfo {
  kejadianId: string;
  siswaUserId: string;
}

/**
 * Email + WhatsApp untuk mentor, dijalankan SETELAH respons dikirim (webhook /
 * pendaftaran tidak menunggu, dan tidak pernah gagal gara-gara kanal ini).
 * Semua galat ditelan di dalam (hanya dicatat).
 */
async function kabariMentorLuarWeb(
  mentors: MentorPenerima[],
  kelasId: string,
  kelasNama: string,
  jadwalDisplay: string | null,
  siswa: SiswaBaruInfo,
) {
  await jalankanSetelahRespons("notifikasi-siswa-baru", async () => {
    const { data } = await supabaseServer.from("users").select("nama").eq("id", siswa.siswaUserId).maybeSingle();
    await kabariMentorSiswaBaru({
      kejadianId: siswa.kejadianId,
      kelasId,
      kelasNama,
      jadwalDisplay,
      siswaNama: (data?.nama as string | undefined) ?? null,
      mentors,
    });
  });
}

async function insertNotifikasi(rows: NotifikasiInsertRow[]) {
  if (rows.length === 0) return;
  const { error } = await supabaseServer.from("notifikasi").insert(rows);
  if (error) {
    // Kegagalan insert notifikasi TIDAK BOLEH menggagalkan aksi utama (approve
    // mentor, publish materi, dst.) — cukup log, caller tetap lanjut.
    console.error("[notifikasi] insert failed:", error);
  }
}

/** 2a: Approval Mentor — PRD 8 BR-2 ("Mentor menerima notifikasi approval"). */
export async function notifyApprovalMentor(
  mentorUserId: string,
  approved: boolean,
  alasanTolak: string | null,
) {
  await insertNotifikasi([
    {
      user_id: mentorUserId,
      tipe: "approval_mentor",
      judul: approved ? "Akun Mentor kamu disetujui!" : "Pengajuan Mentor kamu ditolak",
      pesan: approved ? null : alasanTolak,
      link_tujuan: approved ? "/dashboard/mentor" : null,
    },
  ]);
}

/** 2b: Materi Baru Published — notif ke semua siswa dengan enrollment
 * 'lunas' di kelas tsb. Dipanggil dari app/api/materi/route.ts (upload
 * manual, langsung published) dan app/api/review-konten/route.ts (Setujui
 * materi AI-generated). Skala masih kecil — tidak ada batching/optimasi
 * khusus untuk kelas dengan siswa sangat banyak. */
export async function notifyMateriBaruPublished(kelasId: string, materiJudul: string) {
  const { data: enrollments, error } = await supabaseServer
    .from("enrollments")
    .select("user_id")
    .eq("kelas_id", kelasId)
    .eq("status_pembayaran", "lunas");

  if (error) {
    console.error("[notifikasi] query enrollments (materi_baru) failed:", error);
    return;
  }

  const rows: NotifikasiInsertRow[] = (enrollments ?? []).map((row) => ({
    user_id: row.user_id as string,
    tipe: "materi_baru",
    judul: `Materi baru: ${materiJudul}`,
    link_tujuan: `/kelas/${kelasId}`,
  }));

  await insertNotifikasi(rows);
}

/** 2e: Permintaan Tukar Poin dibuat — PRD Bagian 7.2 (FR-G5), dipanggil dari
 * app/api/reward/tukar/route.ts tepat setelah reward_redemptions diinsert. */
export async function notifyRedemptionDiproses(userId: string, namaReward: string) {
  await insertNotifikasi([
    {
      user_id: userId,
      tipe: "sistem",
      judul: "Permintaan tukar poin kamu sedang diproses",
      pesan: `Penukaran untuk "${namaReward}" sedang diproses Admin.`,
    },
  ]);
}

/** 2d: Payment Berhasil — PRD Bagian 8 BR-6, dipanggil dari
 * app/api/payment/webhook/route.ts tepat setelah enrollments diupsert 'lunas'. */
export async function notifyPembayaranBerhasil(userId: string, kelasId: string, kelasNama: string) {
  await insertNotifikasi([
    {
      user_id: userId,
      tipe: "sistem",
      judul: "Pembayaran berhasil!",
      pesan: `Kelas ${kelasNama} sudah bisa diakses`,
      link_tujuan: `/kelas/${kelasId}`,
    },
  ]);
}

/** Paket Latihan lunas (PR 3b-1): pemberitahuan singkat di lonceng bahwa akses latihan sudah aktif. */
export async function notifyAksesLatihanAktif(userId: string) {
  await insertNotifikasi([
    {
      user_id: userId,
      tipe: "sistem",
      judul: "Paket Latihan aktif!",
      pesan: "Pembayaran berhasil. Akses latihan soalmu sudah aktif.",
      link_tujuan: "/latihan-soal",
    },
  ]);
}

/**
 * Siswa mengajukan refund (PR 3b-1): lonceng ke SEMUA Admin aktif, dasar antrean "Refund dan anomali pembayaran".
 * Tanpa nama siswa di lonceng (privasi anak), cukup jenis item dan tautan ke antreannya.
 */
export async function notifyAdminRefundDiajukan(jenisItem: "kelas" | "paket_latihan") {
  const { data: adminRows, error } = await supabaseServer
    .from("user_roles")
    .select("user_id")
    .eq("role_type", "admin")
    .eq("status", "active");

  if (error) {
    console.error("[notifikasi] query user_roles (refund_diajukan) failed:", error);
    return;
  }
  if (!adminRows || adminRows.length === 0) return;

  await insertNotifikasi(
    adminRows.map((row) => ({
      user_id: row.user_id as string,
      tipe: "sistem" as const,
      judul: "Ada permintaan refund baru",
      pesan: `Permintaan refund ${jenisItem === "kelas" ? "kelas" : "Paket Latihan"} menunggu dicek.`,
      link_tujuan: "/refund-pembayaran",
    })),
  );
}

/**
 * Penerimaan siswa per subtes (lib/shared/penerimaanSiswa.ts): untuk tiap mentor, nama
 * subtes (siswa ini) yang PERLU DITERIMA = dipegang >=2 mentor aktif. Hanya mengubah
 * ISI TEKS pemberitahuan. Tidak pernah melempar: gagal baca = peta kosong (teks biasa,
 * tanpa kata "menerima"); penjaga presensi di server tetap berlaku apa pun teksnya.
 */
async function hitungSubtesKlaimPerMentor(
  pairs: { subtesId: string; mentorId: string; subtesNama: string }[],
): Promise<Map<string, string>> {
  const hasil = new Map<string, string>();
  if (pairs.length === 0) return hasil;
  try {
    const mentorIds = Array.from(new Set(pairs.map((p) => p.mentorId)));
    const { data, error } = await supabaseServer
      .from("user_roles")
      .select("user_id")
      .in("user_id", mentorIds)
      .eq("role_type", "mentor")
      .eq("status", "active");
    if (error) {
      console.error("[notifikasi] query user_roles (klaim siswa_baru) failed:", error);
      return hasil;
    }
    const aktif = new Set((data ?? []).map((row) => row.user_id as string));
    const namaPerMentor = new Map<string, string[]>();
    for (const subtesId of Array.from(new Set(pairs.map((p) => p.subtesId)))) {
      const pemegang = pairs.filter((p) => p.subtesId === subtesId && aktif.has(p.mentorId));
      const mentorAktifSubtes = Array.from(new Set(pemegang.map((p) => p.mentorId)));
      // Pendaftaran BARU (sekarang), belum ada penerima.
      const status = statusPenerimaanSubtes({ mentorIdPenerima: null, mentorAktifSubtes, tanggalDaftar: new Date() });
      if (status !== "menunggu") continue;
      const nama = pairs.find((p) => p.subtesId === subtesId)?.subtesNama || "subtes";
      for (const mentorId of mentorAktifSubtes) namaPerMentor.set(mentorId, [...(namaPerMentor.get(mentorId) ?? []), nama]);
    }
    for (const [mentorId, nama] of namaPerMentor) hasil.set(mentorId, Array.from(new Set(nama)).sort((a, b) => a.localeCompare(b, "id")).join(", "));
  } catch (error) {
    console.error("[notifikasi] hitung subtes klaim (siswa_baru) failed:", error);
    hasil.clear();
  }
  return hasil;
}

/**
 * 2f: Siswa Baru Daftar (Payment Berhasil) — notif bell + email + WhatsApp ke
 * mentor yang RELEVAN (PRD Bagian 7.5, Bagian 13 kelas_subtes_mentor — BARU).
 * Bell tetap TANPA nama siswa; email memuat nama siswa; WhatsApp hanya nama
 * kelas (lib/notifikasi/siswaBaru.ts).
 * Dipanggil dari lib/payment/fulfillPayment.ts SETELAH enrollments
 * di-upsert 'lunas' & enrollment_subtes diisi. Lonceng TANPA nama siswa
 * (privasi anak, PRD Bagian 8 Data & Privasi) — cukup info kelas & jadwal.
 *
 * `subtesIds` = pilihan siswa ini (enrollment_subtes) untuk kelas paket —
 * kalau terisi, CUMA mentor yang dipasangkan ke subtes yang DIPILIH siswa
 * (kelas_subtes_mentor) yang dapat notifikasi, bukan semua mentor kelas ini.
 * Kalau kosong (kelas tanpa subtes tertentu, mis. Konsultasi/Pendampingan
 * Mahasiswa), fallback ke kelas_mentor (daftar mentor generik, behavior lama).
 */
export async function notifyMentorsSiswaBaruDaftar(
  kelasId: string,
  kelasNama: string,
  jadwalDisplay: string | null,
  subtesIds: string[] = [],
  siswa: SiswaBaruInfo,
) {
  type MentorUserJoin = { id: string; nama: string; email: string } | { id: string; nama: string; email: string }[] | null;

  let mentors: MentorPenerima[];
  const pairsKlaim: { subtesId: string; mentorId: string; subtesNama: string }[] = [];

  if (subtesIds.length > 0) {
    const { data: pairRows, error } = await supabaseServer
      .from("kelas_subtes_mentor")
      .select("subtes_id, mentor_id, subtes:subtes_id(nama), users:mentor_id(id, nama, email)")
      .eq("kelas_id", kelasId)
      .in("subtes_id", subtesIds);

    if (error) {
      console.error("[notifikasi] query kelas_subtes_mentor (siswa_baru) failed:", error);
      return;
    }

    type PairRow = {
      subtes_id?: string;
      mentor_id?: string;
      subtes?: { nama: string } | { nama: string }[] | null;
      users: MentorUserJoin;
    };
    const byId = new Map<string, MentorPenerima>();
    for (const row of (pairRows ?? []) as unknown as PairRow[]) {
      const u = Array.isArray(row.users) ? (row.users[0] ?? null) : row.users;
      if (!u) continue;
      byId.set(u.id, u);
      if (row.subtes_id) {
        const subtesRow = Array.isArray(row.subtes) ? (row.subtes[0] ?? null) : (row.subtes ?? null);
        pairsKlaim.push({ subtesId: row.subtes_id, mentorId: row.mentor_id ?? u.id, subtesNama: subtesRow?.nama ?? "" });
      }
    }
    mentors = Array.from(byId.values());
  } else {
    const { data: mentorRows, error } = await supabaseServer
      .from("kelas_mentor")
      .select("users:mentor_id(id, nama, email)")
      .eq("kelas_id", kelasId);

    if (error) {
      console.error("[notifikasi] query kelas_mentor (siswa_baru) failed:", error);
      return;
    }

    mentors = ((mentorRows ?? []) as unknown as { users: MentorUserJoin }[])
      .map((row) => (Array.isArray(row.users) ? (row.users[0] ?? null) : row.users))
      .filter((u): u is { id: string; nama: string; email: string } => Boolean(u));
  }

  if (mentors.length === 0) return;

  // Teks khusus bagi mentor yang subtesnya perlu diterima (>=2 pemegang aktif).
  const klaimPerMentor = await hitungSubtesKlaimPerMentor(pairsKlaim);
  mentors = mentors.map((mentor) => ({ ...mentor, subtesKlaim: klaimPerMentor.get(mentor.id) ?? null }));

  const jadwalText = jadwalDisplay ?? "Belum diatur";
  const pesan = `Siswa baru mendaftar di kelas ${kelasNama}! Jadwal: ${jadwalText}`;

  await insertNotifikasi(
    mentors.map((mentor) => ({
      user_id: mentor.id,
      tipe: "sistem",
      judul: "Siswa baru mendaftar",
      pesan: mentor.subtesKlaim
        ? `Siswa baru di kelas ${kelasNama} (subtes ${mentor.subtesKlaim}). Siapa yang menerima lebih dulu akan mengajar siswa ini. Jadwal: ${jadwalText}`
        : pesan,
      link_tujuan: `/kelas-saya/${kelasId}`,
    })),
  );

  await kabariMentorLuarWeb(mentors, kelasId, kelasNama, jadwalDisplay, siswa);
}

/**
 * 2g: Siswa Baru Daftar Kelas OFFLINE — notif bell + email + WhatsApp HANYA ke
 * satu mentor (mentor_offline_id) yang DIPILIH siswa saat checkout (matching
 * jarak terdekat, lihat lib/payment/getOfflineMentorOptions.ts), lewat jalur
 * yang sama dengan kelas online (kabariMentorSiswaBaru).
 * Dipanggil dari lib/payment/fulfillPayment.ts SETELAH enrollments
 * di-upsert 'lunas' untuk kelas mode_pembelajaran='offline'.
 */
export async function notifyMentorOfflineSiswaBaruDaftar(
  mentorUserId: string,
  kelasId: string,
  kelasNama: string,
  jadwalDisplay: string | null,
  siswa: SiswaBaruInfo,
) {
  const { data: mentor, error } = await supabaseServer
    .from("users")
    .select("id, nama, email")
    .eq("id", mentorUserId)
    .maybeSingle();

  if (error) {
    console.error("[notifikasi] query users (mentor_offline) failed:", error);
    return;
  }
  if (!mentor) return;

  const jadwalText = jadwalDisplay ?? "Belum diatur";
  const pesan = `Siswa baru mendaftar kelas tatap muka ${kelasNama}! Jadwal: ${jadwalText}`;

  await insertNotifikasi([
    {
      user_id: mentor.id as string,
      tipe: "sistem",
      judul: "Siswa baru mendaftar",
      pesan,
      link_tujuan: `/kelas-saya/${kelasId}`,
    },
  ]);

  await kabariMentorLuarWeb(
    [{ id: mentor.id as string, nama: mentor.nama as string, email: mentor.email as string }],
    kelasId,
    kelasNama,
    jadwalDisplay,
    siswa,
  );
}

/**
 * 2k: Link Meet siswa (kelas private) sudah diisi mentor — bell ke SISWA ybs. Hanya info ringan,
 * tanpa tautan Meet di isi notifikasi (link dibuka dari halaman kelas). Tidak pernah melempar
 * galat ke pemanggil beyond insertNotifikasi (yang hanya me-log).
 */
export async function notifyLinkMeetSiswa(siswaUserId: string, kelasId: string, kelasNama: string) {
  await insertNotifikasi([
    {
      user_id: siswaUserId,
      tipe: "sistem",
      judul: "Link Meet kamu sudah tersedia",
      pesan: `Mentor kelas ${kelasNama} sudah mengisi link Meet untukmu. Buka halaman kelas untuk bergabung.`,
      link_tujuan: `/kelas/${kelasId}`,
    },
  ]);
}

/**
 * 2i: Siswa DITERIMA mentor (penerimaan siswa per subtes) — bell ke penerima
 * (konfirmasi) dan ke pemegang aktif LAIN subtes itu (info "sudah diterima mentor
 * lain"). Dipanggil dari app/api/mentor/terima-siswa/route.ts SETELAH klaim sukses.
 * Lonceng TANPA nama siswa (privasi anak, sama dengan notifikasi siswa baru).
 * Tidak pernah melempar: gagal baca/kirim hanya di-log dan TIDAK membatalkan klaim.
 */
export async function notifyPenerimaanSiswa(enrollmentSubtesId: string, penerimaId: string): Promise<void> {
  try {
    const { data: baris, error: barisError } = await supabaseServer
      .from("enrollment_subtes")
      .select("enrollment_id, subtes_id")
      .eq("id", enrollmentSubtesId)
      .maybeSingle();
    if (barisError || !baris) {
      if (barisError) console.error("[notifikasi] query enrollment_subtes (penerimaan) failed:", barisError);
      return;
    }
    const { data: enrollment, error: enrollmentError } = await supabaseServer
      .from("enrollments")
      .select("kelas_id")
      .eq("id", baris.enrollment_id as string)
      .maybeSingle();
    if (enrollmentError || !enrollment) {
      if (enrollmentError) console.error("[notifikasi] query enrollments (penerimaan) failed:", enrollmentError);
      return;
    }
    const kelasId = enrollment.kelas_id as string;
    const subtesId = baris.subtes_id as string;

    const [kelasRes, subtesRes, pemegangRes] = await Promise.all([
      supabaseServer.from("kelas").select("nama").eq("id", kelasId).maybeSingle(),
      supabaseServer.from("subtes").select("nama").eq("id", subtesId).maybeSingle(),
      supabaseServer.from("kelas_subtes_mentor").select("mentor_id").eq("kelas_id", kelasId).eq("subtes_id", subtesId),
    ]);
    if (pemegangRes.error) {
      console.error("[notifikasi] query kelas_subtes_mentor (penerimaan) failed:", pemegangRes.error);
      return;
    }
    const kelasNama = (kelasRes.data?.nama as string | undefined) ?? "kelas";
    const subtesNama = (subtesRes.data?.nama as string | undefined) ?? "subtes";

    const pemegangIds = Array.from(new Set((pemegangRes.data ?? []).map((row) => row.mentor_id as string)));
    const { data: roleRows, error: roleError } = await supabaseServer
      .from("user_roles")
      .select("user_id")
      .in("user_id", pemegangIds)
      .eq("role_type", "mentor")
      .eq("status", "active");
    if (roleError) {
      console.error("[notifikasi] query user_roles (penerimaan) failed:", roleError);
      return;
    }
    const aktifLain = Array.from(new Set((roleRows ?? []).map((row) => row.user_id as string))).filter((id) => id !== penerimaId);

    const link = `/kelas-saya/${kelasId}`;
    await insertNotifikasi([
      {
        user_id: penerimaId,
        tipe: "sistem",
        judul: "Siswa baru kamu terima",
        pesan: `Kamu menerima siswa baru untuk subtes ${subtesNama} di kelas ${kelasNama}.`,
        link_tujuan: link,
      },
      ...aktifLain.map((mentorId) => ({
        user_id: mentorId,
        tipe: "sistem" as const,
        judul: "Siswa sudah diterima mentor lain",
        pesan: `Siswa baru untuk subtes ${subtesNama} di kelas ${kelasNama} sudah diterima mentor lain.`,
        link_tujuan: link,
      })),
    ]);
  } catch (error) {
    console.error("[notifikasi] notifyPenerimaanSiswa failed:", error);
  }
}

/**
 * 2c: Konten Menunggu Review — notif ke semua Mentor berstatus Active yang
 * Subtes yang Diampu-nya cocok dengan subtes_id konten baru (soal_ai/materi
 * yang baru masuk status 'draft'). Cuma Mentor Active yang relevan — Mentor
 * Pending tidak bisa buka /review-konten sama sekali (BR-27).
 *
 * CATATAN: belum ada endpoint generate soal/materi AI di codebase ini
 * (fitur AI Pembuat Soal/Materi, PRD Bagian 7.7, belum dibangun) — belum ada
 * pemanggil nyata untuk fungsi ini. Panggil `notifyMentorsKontenMenungguReview`
 * dari endpoint tsb begitu dibuat, tepat setelah INSERT baris soal_ai/materi
 * baru berstatus 'draft'.
 */
export async function notifyMentorsKontenMenungguReview(subtesId: string | null) {
  if (!subtesId) return; // tidak bisa cocokkan mentor tanpa subtes_id konten

  const { data: mentorSubtesRows, error: mentorSubtesError } = await supabaseServer
    .from("mentor_subtes_diampu")
    .select("mentor_profiles:mentor_profile_id(user_id)")
    .eq("subtes_id", subtesId);

  if (mentorSubtesError) {
    console.error("[notifikasi] query mentor_subtes_diampu (konten_review) failed:", mentorSubtesError);
    return;
  }

  type ProfileJoin = { user_id: string } | { user_id: string }[] | null;
  const candidateUserIds = Array.from(
    new Set(
      ((mentorSubtesRows ?? []) as unknown as { mentor_profiles: ProfileJoin }[])
        .map((row) => (Array.isArray(row.mentor_profiles) ? row.mentor_profiles[0] : row.mentor_profiles))
        .filter((p): p is { user_id: string } => Boolean(p))
        .map((p) => p.user_id),
    ),
  );

  if (candidateUserIds.length === 0) return;

  const { data: activeRoleRows, error: activeRoleError } = await supabaseServer
    .from("user_roles")
    .select("user_id")
    .eq("role_type", "mentor")
    .eq("status", "active")
    .in("user_id", candidateUserIds);

  if (activeRoleError) {
    console.error("[notifikasi] query user_roles (konten_review) failed:", activeRoleError);
    return;
  }

  const rows: NotifikasiInsertRow[] = (activeRoleRows ?? []).map((row) => ({
    user_id: row.user_id as string,
    tipe: "konten_review",
    judul: "Ada konten baru menunggu review",
    link_tujuan: "/review-konten",
  }));

  await insertNotifikasi(rows);
}

/**
 * 2h: Mentor Menandai Sesi Selesai (Absensi, PRD 7.5.5) — notif bell ke
 * SISWA ybs (bukan email, cukup ringan) begitu mentor checklist "Sudah
 * Mengajar" untuk satu sesi. Dipanggil dari app/api/mentor/sesi/route.ts
 * tepat setelah sesi_kelas.dikonfirmasi_mentor diupdate jadi true.
 * `mentorLabel` = "Nama Mentor — Mapel" (lib/shared/statusSesi.ts) — null
 * kalau tidak ada, dan bagian itu dilewati (tanpa label kosong).
 */
export async function notifySesiDitandaiMentor(
  siswaUserId: string,
  kelasId: string,
  kelasNama: string,
  nomorSesi: number,
  mentorLabel: string | null = null,
) {
  await insertNotifikasi([
    {
      user_id: siswaUserId,
      tipe: "sistem",
      judul: `Mentor menandai sesi ke-${nomorSesi} sudah selesai`,
      pesan: `Konfirmasi kehadiran sesi ke-${nomorSesi} kelas ${kelasNama}${mentorLabel ? ` (${mentorLabel})` : ""} ya. Sesi ini akan terkonfirmasi otomatis dalam 24 jam jika tidak ada respons.`,
      link_tujuan: `/kelas/${kelasId}`,
    },
  ]);
}

/**
 * 2i: Siswa Menyangkal Sesi (Absensi, PRD 7.5.5, BR-34) — notif bell ke
 * SEMUA Admin aktif, dasar antrian "Sesi Perlu Ditinjau". Dipanggil dari
 * app/api/siswa/sesi/route.ts tepat setelah sesi_kelas.status_siswa diupdate
 * jadi 'disangkal' dan perlu_review_admin jadi true.
 */
export async function notifyAdminSesiDisangkal(kelasNama: string, nomorSesi: number) {
  const { data: adminRows, error } = await supabaseServer
    .from("user_roles")
    .select("user_id")
    .eq("role_type", "admin")
    .eq("status", "active");

  if (error) {
    console.error("[notifikasi] query user_roles (sesi_disangkal) failed:", error);
    return;
  }
  if (!adminRows || adminRows.length === 0) return;

  const pesan = `Sesi ke-${nomorSesi} kelas ${kelasNama} disangkal siswa, perlu ditinjau.`;

  await insertNotifikasi(
    adminRows.map((row) => ({
      user_id: row.user_id as string,
      tipe: "sistem",
      judul: "Sesi disangkal siswa, perlu ditinjau",
      pesan,
      link_tujuan: "/sesi-review",
    })),
  );
}

/**
 * 2j: Admin Menetapkan Jadwal (Pilihan Jadwal Siswa, PRD 7.5.8) — notif bell
 * ke SISWA ybs. Dipanggil dari
 * app/api/kelola-kelas/[kelasId]/pendaftar/[enrollmentId]/jadwal/route.ts
 * tepat setelah enrollments.jadwal_ditetapkan diupdate.
 */
export async function notifyJadwalDitetapkan(
  siswaUserId: string,
  kelasId: string,
  kelasNama: string,
  jadwalDisplay: string,
) {
  await insertNotifikasi([
    {
      user_id: siswaUserId,
      tipe: "sistem",
      judul: "Jadwal kelas kamu sudah ditetapkan",
      pesan: `Kelas ${kelasNama}: ${jadwalDisplay}.`,
      link_tujuan: `/kelas/${kelasId}`,
    },
  ]);
}

/**
 * Pendaftaran manual oleh Admin (PRD 7.5.10) — dipanggil
 * app/api/admin/enrollment-manual SETELAH daftar_siswa_manual sukses.
 */
export async function notifySiswaDidaftarkanAdmin(siswaUserId: string, kelasId: string, kelasNama: string) {
  await insertNotifikasi([
    {
      user_id: siswaUserId,
      tipe: "sistem",
      judul: "Kamu sudah terdaftar di kelas baru",
      pesan: `Kamu telah didaftarkan ke kelas ${kelasNama} oleh Admin.`,
      link_tujuan: `/kelas/${kelasId}`,
    },
  ]);
}

/**
 * Mentor tatap muka satu siswa diganti Admin (PRD 7.5.10) — bell ke mentor
 * BARU saja. TANPA nama siswa (privasi anak), sama seperti notif siswa baru.
 */
export async function notifyMentorOfflineDitugaskanAdmin(mentorUserId: string, kelasId: string, kelasNama: string) {
  await insertNotifikasi([
    {
      user_id: mentorUserId,
      tipe: "sistem",
      judul: "Kamu ditugaskan ke siswa baru",
      pesan: `Admin menugaskan kamu sebagai mentor tatap muka untuk satu siswa di kelas ${kelasNama}.`,
      link_tujuan: `/kelas-saya/${kelasId}`,
    },
  ]);
}
