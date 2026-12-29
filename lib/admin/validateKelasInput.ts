import "server-only";
import { hargaCoretTampil } from "@/lib/shared/hargaCoret";
import { supabaseServer } from "@/lib/supabase/server";
import { PROGRAM_KATEGORI_ORDER } from "@/lib/shared/kelasLabels";
import { hitungHargaSetelahDiskon } from "@/lib/shared/kelasDiskon";
import { cekDiskonAman } from "@/lib/shared/marginKelas";

/**
 * Validasi body request Tambah/Edit Kelas — dipakai bersama oleh
 * app/api/kelola-kelas/route.ts (POST) dan
 * app/api/kelola-kelas/[kelasId]/route.ts (PATCH) supaya aturan sama persis
 * di kedua jalur, tidak duplikasi logic.
 */

const VALID_TINGKAT_KELAS = ["kelas_10", "kelas_11", "kelas_12", "gap_year"];
const VALID_TIPE_KELAS = ["private", "semi_private", "grouping"];
const VALID_HARI = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"];
const VALID_PROGRAM_KATEGORI: readonly string[] = PROGRAM_KATEGORI_ORDER;
const VALID_MODE_PEMBELAJARAN = ["online", "offline"];
const TIME_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

function isValidUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export interface JadwalEntryInput {
  hari?: string;
  jamMulai?: string;
}

export interface SubtesMentorPairInput {
  subtesId?: string;
  mentorId?: string;
}

export interface KelasInputBody {
  nama?: string;
  programKategori?: string;
  tingkatKelas?: string;
  tipeKelas?: string;
  /** BARU — 'online' (default) atau 'offline' (mentor tatap muka, otomatis
   * di-assign berdasar jarak terdekat saat checkout, bukan ditentukan di muka). */
  modePembelajaran?: string;
  /** BARU — default OTOMATIS 10 (online)/8 (offline) diisi di client, TETAP
   * bisa diubah manual Admin (jangan di-lock di sini). */
  jumlahSesi?: number | string;
  /** WAJIB kalau modePembelajaran='offline' — SATU Subtes (bukan paket, belum
   * perlu multi-subtes untuk offline), TANPA mentor (mentor ditentukan
   * otomatis nanti saat checkout). subtesMentorPairs/mentorIds diabaikan
   * total kalau field ini terisi. */
  offlineSubtesId?: string;
  /** Pasangan Subtes-Mentor eksplisit (kelas_subtes_mentor) — SATU ATAU LEBIH
   * mentor per Subtes terpilih (satu subtes boleh muncul di beberapa pasangan,
   * asal mentornya berbeda). Kosongkan (array kosong) untuk kelas tanpa subtes
   * tertentu (mis. Konsultasi/Pendampingan Mahasiswa), lalu pakai mentorIds.
   * CUMA relevan untuk modePembelajaran='online'. */
  subtesMentorPairs?: SubtesMentorPairInput[];
  /** Mentor generik TANPA subtes tertentu — CUMA dipakai kalau subtesMentorPairs
   * kosong (kelas Konsultasi/Pendampingan Mahasiswa). Diabaikan kalau
   * subtesMentorPairs terisi atau modePembelajaran='offline'. */
  mentorIds?: string[];
  /** OPSIONAL: kosong/null/"" = ikut otomatis (private-online-saklar-1subtes) atau tanpa batas (kelas lain). */
  kapasitas?: number | string | null;
  harga?: number | string;
  /** BARU — diskon yang melekat ke kelas, 0-100 (%). Opsional; kosong/undefined
   * dianggap 0 (tanpa diskon). Lihat db/add_kelas_diskon.sql. */
  diskonPersen?: number | string;
  /** Opsional; "" atau null = kosongkan. */
  hargaCoret?: number | string | null;
  jadwalEntries?: JadwalEntryInput[];
  /** Saklar "Siswa memilih jadwal (maks. 2)" — PRD 7.5.8. Hanya `true` persis
   * yang dianggap menyala. */
  jadwalPilihSiswa?: boolean;
  /** Saklar "Tampilkan di katalog" — PRD Bagian 13 (kelas.tampil_di_katalog).
   * Tidak dikirim = menyala (default); kalau dikirim WAJIB boolean. */
  tampilDiKatalog?: boolean;
  /** Saklar "Tutup pendaftaran" (kelas.pendaftaran_ditutup). Tidak dikirim = kolom TIDAK diubah; kalau dikirim WAJIB boolean. */
  pendaftaranDitutup?: boolean;
  linkMeet?: string;
  linkLynkid?: string;
  deskripsi?: string;
}

export interface ValidatedSubtesMentorPair {
  subtes_id: string;
  mentor_id: string;
}

export interface ValidatedKelasInput {
  nama: string;
  program_kategori: string;
  tingkat_kelas: string;
  tipe_kelas: string;
  mode_pembelajaran: string;
  jumlah_sesi: number;
  /** DEPRECATED, dipertahankan untuk kompatibilitas lama — diisi Subtes
   * PERTAMA dari subtesMentorPairs. Sumber utama tetap kelas_subtes. */
  subtes_id: string | null;
  /** DEPRECATED, dipertahankan untuk kompatibilitas lama — diisi mentor
   * PERTAMA yang dipilih. Sumber utama tetap kelas_mentor (mentor_ids). */
  mentor_id: string | null;
  /** Dipakai caller (route POST/PATCH) untuk replace penuh baris kelas_mentor —
   * union semua mentor dari subtes_mentor_pairs + mentor_ids generik. */
  mentor_ids: string[];
  /** Dipakai caller untuk replace penuh baris kelas_subtes. */
  subtes_ids: string[];
  /** Dipakai caller untuk replace penuh baris kelas_subtes_mentor. */
  subtes_mentor_pairs: ValidatedSubtesMentorPair[];
  /** null = kosong (opsional) — lihat lib/shared/kapasitasKelas.ts. */
  kapasitas: number | null;
  harga: number;
  /** 0-100 (%) — 0 berarti kelas ini tidak sedang diskon. */
  diskon_persen: number;
  /** Tampilan pemasaran saja. Hanya ada bila dikirim (tidak ada = kolom tidak diubah). */
  harga_coret?: number | null;
  /** Array {hari, jam_mulai} — bisa lebih dari satu slot per minggu, null kalau belum diisi. */
  jadwal: { hari: string; jam_mulai: string }[] | null;
  /** PRD 7.5.8 — kalau true, slot di `jadwal` = opsi yang dipilih siswa saat checkout. */
  jadwal_pilih_siswa: boolean;
  /** false = disembunyikan dari katalog, rekomendasi & checkout (kelas yang
   * sudah diikuti tidak terpengaruh). */
  tampil_di_katalog: boolean;
  /** Hanya ada bila dikirim; tidak ada = tidak mengubah kolom (PATCH tidak menimpa, INSERT memakai default false). */
  pendaftaran_ditutup?: boolean;
  link_meet: string | null;
  /** SEMENTARA (PRD 7.5) — link pendaftaran/checkout eksternal (TIDAK harus
   * lynk.id; label UI-nya sekarang "Input Link Pendaftaran"). Nama kolom tetap
   * `link_lynkid` supaya tidak perlu migration rename yang berisiko. Terisi ->
   * tombol Daftar Sekarang ke link ini; kosong -> checkout Dimentoring (aturan
   * lengkap di lib/shared/kelasDaftarTarget.ts). Wajib http/https (isValidUrl). */
  link_lynkid: string | null;
  deskripsi: string | null;
}

export type ValidateKelasResult =
  | { ok: true; data: ValidatedKelasInput }
  | { ok: false; error: string };

export async function validateKelasInput(body: KelasInputBody): Promise<ValidateKelasResult> {
  const nama = typeof body.nama === "string" ? body.nama.trim() : "";
  if (!nama) return { ok: false, error: "Nama kelas wajib diisi." };

  if (!body.programKategori || !VALID_PROGRAM_KATEGORI.includes(body.programKategori)) {
    return { ok: false, error: "Kategori Program wajib dipilih." };
  }
  if (!body.tingkatKelas || !VALID_TINGKAT_KELAS.includes(body.tingkatKelas)) {
    return { ok: false, error: "Tingkat kelas tidak valid." };
  }
  if (!body.tipeKelas || !VALID_TIPE_KELAS.includes(body.tipeKelas)) {
    return { ok: false, error: "Tipe kelas tidak valid." };
  }

  const modePembelajaran = body.modePembelajaran ?? "online";
  if (!VALID_MODE_PEMBELAJARAN.includes(modePembelajaran)) {
    return { ok: false, error: "Mode Pembelajaran tidak valid." };
  }

  const jumlahSesi = Number(body.jumlahSesi);
  if (!Number.isInteger(jumlahSesi) || jumlahSesi <= 0) {
    return { ok: false, error: "Jumlah Sesi harus angka bulat lebih dari 0." };
  }

  // Kapasitas OPSIONAL: kosong/null/"" = tidak diisi (null). Terisi harus angka bulat > 0.
  let kapasitas: number | null = null;
  const kapasitasMentah = body.kapasitas;
  if (kapasitasMentah !== undefined && kapasitasMentah !== null && String(kapasitasMentah).trim() !== "") {
    const angka = Number(kapasitasMentah);
    if (!Number.isInteger(angka) || angka <= 0) {
      return { ok: false, error: "Kapasitas harus angka bulat lebih dari 0, atau kosongkan." };
    }
    kapasitas = angka;
  }

  const harga = Number(body.harga);
  if (!Number.isFinite(harga) || harga < 0) {
    return { ok: false, error: "Harga tidak valid." };
  }

  // Diskon OPSIONAL — kosong/null/"" dianggap 0 (tanpa diskon), bukan error.
  const diskonRaw = body.diskonPersen;
  const diskonPersen =
    diskonRaw === undefined || diskonRaw === null || diskonRaw === "" ? 0 : Number(diskonRaw);
  if (!Number.isInteger(diskonPersen) || diskonPersen < 0 || diskonPersen > 100) {
    return { ok: false, error: "Diskon harus angka bulat 0-100." };
  }

  // Pagar margin (hanya kelas private online): diskon kelas tidak boleh membuat sisa Dimentoring di bawah
  // batas minimal setelah honor mentor. Hanya diperiksa saat ada diskon, supaya edit lain tidak ikut terblokir.
  if (diskonPersen > 0 && harga > 0) {
    // Dasar pagar = kelas.harga apa adanya (harga tercantum, diketik admin), sama dengan dasar honor.
    const cek = cekDiskonAman({
      tipeKelas: body.tipeKelas,
      modeKelas: modePembelajaran,
      hargaNormal: harga,
      jumlahSesiKelas: jumlahSesi,
      hargaSetelahDiskonKelas: hitungHargaSetelahDiskon(harga, diskonPersen),
    });
    if (cek.berlaku && !cek.aman) return { ok: false, error: cek.pesan };
  }

  let hargaCoret: number | null = null;
  if (body.hargaCoret !== undefined && body.hargaCoret !== null && String(body.hargaCoret).trim() !== "") {
    hargaCoret = Number(body.hargaCoret);
    const setelah = hitungHargaSetelahDiskon(harga, diskonPersen);
    const tampil = hargaCoretTampil({
      hargaCoret,
      mulaiDari: true,
      tipeKelas: body.tipeKelas,
      modeKelas: modePembelajaran,
      harga,
      hargaSetelahDiskon: setelah,
      jumlahSesi,
    });
    if (tampil === null || hargaCoret <= setelah) {
      return { ok: false, error: "Harga coret harus angka bulat yang lebih besar dari harga yang ditampilkan ke siswa, atau kosongkan." };
    }
  }

  // Cross-check "mentor mengampu subtes ini" — cocok lewat mapel_dasar (mapel
  // serumpun) kalau subtes ini sudah dikelompokkan; fallback ke subtes_id
  // persis sama kalau belum (mapel_dasar NULL). Harus SAMA dengan logic filter
  // di client (KelolaKelasForm.tsx) supaya tidak saling menolak.
  async function mentorCocokSubtes(candidateMentorId: string, subtesMapelDasar: string | null, targetSubtesId: string) {
    const { data: profile, error: profileError } = await supabaseServer
      .from("mentor_profiles")
      .select("mentor_subtes_diampu(subtes_id, subtes:subtes_id(mapel_dasar))")
      .eq("user_id", candidateMentorId)
      .maybeSingle();
    if (profileError) {
      console.error("[validateKelasInput] query mentor_profiles failed:", profileError);
      return { ok: false as const, error: "Gagal memvalidasi subtes mentor. Coba lagi nanti." };
    }
    const diampu = (profile?.mentor_subtes_diampu ?? []) as {
      subtes_id: string;
      subtes: { mapel_dasar: string | null } | { mapel_dasar: string | null }[] | null;
    }[];
    const cocok = subtesMapelDasar
      ? diampu.some((r) => {
          const s = Array.isArray(r.subtes) ? (r.subtes[0] ?? null) : r.subtes;
          return s?.mapel_dasar === subtesMapelDasar;
        })
      : diampu.some((r) => r.subtes_id === targetSubtesId);
    return { ok: true as const, cocok };
  }

  async function validateMentorAktif(candidateMentorId: string) {
    const { data: mentorRole, error: mentorRoleError } = await supabaseServer
      .from("user_roles")
      .select("user_id")
      .eq("user_id", candidateMentorId)
      .eq("role_type", "mentor")
      .eq("status", "active")
      .maybeSingle();
    if (mentorRoleError) {
      console.error("[validateKelasInput] query mentor role failed:", mentorRoleError);
      return { ok: false as const, error: "Gagal memvalidasi mentor. Coba lagi nanti." };
    }
    if (!mentorRole) {
      return { ok: false as const, error: "Salah satu mentor yang dipilih tidak ditemukan atau belum aktif." };
    }
    return { ok: true as const };
  }

  const subtesMentorPairs: ValidatedSubtesMentorPair[] = [];
  let subtesIds: string[] = [];
  let generalMentorIds: string[] = [];

  if (modePembelajaran === "offline") {
    // Offline: TIDAK ada pairing Mentor di muka (mentor otomatis di-assign
    // berdasar jarak terdekat waktu checkout, lihat
    // lib/payment/getOfflineMentorOptions.ts) — subtesMentorPairs/mentorIds
    // dari body diabaikan total. Subtes tetap WAJIB satu (belum perlu paket
    // multi-subtes untuk offline).
    const offlineSubtesId = typeof body.offlineSubtesId === "string" ? body.offlineSubtesId : "";
    if (!offlineSubtesId) {
      return { ok: false, error: "Pilih Subtes untuk kelas offline ini." };
    }
    const { data: subtes, error: subtesError } = await supabaseServer
      .from("subtes")
      .select("id")
      .eq("id", offlineSubtesId)
      .maybeSingle();
    if (subtesError) {
      console.error("[validateKelasInput] query subtes (offline) failed:", subtesError);
      return { ok: false, error: "Gagal memvalidasi subtes. Coba lagi nanti." };
    }
    if (!subtes) return { ok: false, error: "Subtes yang dipilih tidak ditemukan." };
    subtesIds = [offlineSubtesId];
  } else {
    // Online: subtesMentorPairs = satu ATAU LEBIH Mentor per Subtes terpilih
    // (kelas_subtes_mentor; kunci utamanya (kelas, subtes, mentor), jadi satu
    // subtes boleh punya beberapa mentor). Kosong = kelas tanpa subtes tertentu
    // (Konsultasi/Pendampingan Mahasiswa), pakai mentorIds generik sebagai
    // gantinya (behavior lama, tanpa cross-check subtes karena memang tidak
    // ada subtes untuk dicocokkan).
    const rawPairs = Array.isArray(body.subtesMentorPairs) ? body.subtesMentorPairs : [];
    const cleanedPairs: { subtesId: string; mentorId: string }[] = [];
    const seenPairs = new Set<string>();
    for (const pair of rawPairs) {
      const pairSubtesId = typeof pair?.subtesId === "string" ? pair.subtesId : "";
      const pairMentorId = typeof pair?.mentorId === "string" ? pair.mentorId : "";
      if (!pairSubtesId || !pairMentorId) {
        return { ok: false, error: "Tiap Subtes yang dipilih wajib dipasangkan dengan minimal satu Mentor." };
      }
      // Satu subtes BOLEH punya beberapa mentor; yang dilarang hanya pasangan (subtes, mentor) kembar.
      const kunci = `${pairSubtesId}|${pairMentorId}`;
      if (seenPairs.has(kunci)) {
        return { ok: false, error: "Mentor yang sama tidak boleh dipilih dua kali pada satu Subtes." };
      }
      seenPairs.add(kunci);
      cleanedPairs.push({ subtesId: pairSubtesId, mentorId: pairMentorId });
    }

    // Subtes divalidasi SEKALI per subtes unik (bukan per pasangan); tiap PASANGAN
    // tetap divalidasi terhadap profil mentornya (aktif + mengampu subtes itu).
    const subtesCache = new Map<string, { id: string; mapel_dasar: string | null }>();
    for (const pair of cleanedPairs) {
      let subtes = subtesCache.get(pair.subtesId);
      if (!subtes) {
        const { data, error: subtesError } = await supabaseServer
          .from("subtes")
          .select("id, mapel_dasar")
          .eq("id", pair.subtesId)
          .maybeSingle();
        if (subtesError) {
          console.error("[validateKelasInput] query subtes failed:", subtesError);
          return { ok: false, error: "Gagal memvalidasi subtes. Coba lagi nanti." };
        }
        if (!data) return { ok: false, error: "Salah satu Subtes yang dipilih tidak ditemukan." };
        subtes = data as { id: string; mapel_dasar: string | null };
        subtesCache.set(pair.subtesId, subtes);
      }

      const aktifCheck = await validateMentorAktif(pair.mentorId);
      if (!aktifCheck.ok) return { ok: false, error: aktifCheck.error };

      const cocokCheck = await mentorCocokSubtes(pair.mentorId, subtes.mapel_dasar, pair.subtesId);
      if (!cocokCheck.ok) return { ok: false, error: cocokCheck.error };
      if (!cocokCheck.cocok) {
        return { ok: false, error: "Salah satu Mentor yang dipasangkan tidak mengampu Subtes tersebut." };
      }

      subtesMentorPairs.push({ subtes_id: pair.subtesId, mentor_id: pair.mentorId });
    }

    // Subtes unik (urutan kemunculan pertama): satu subtes dengan banyak mentor
    // tetap SATU baris kelas_subtes (PK kelas_id+subtes_id).
    subtesIds = Array.from(new Set(subtesMentorPairs.map((p) => p.subtes_id)));

    // mentorIds generik — CUMA dipakai/divalidasi kalau tidak ada subtesMentorPairs
    // (kelas tanpa subtes tertentu). Kalau subtesMentorPairs terisi, field ini
    // diabaikan total (mentor sudah eksplisit lewat pairing).
    if (subtesMentorPairs.length === 0) {
      generalMentorIds = Array.isArray(body.mentorIds)
        ? Array.from(new Set(body.mentorIds.filter((id): id is string => typeof id === "string" && id.length > 0)))
        : [];
      for (const candidateMentorId of generalMentorIds) {
        const aktifCheck = await validateMentorAktif(candidateMentorId);
        if (!aktifCheck.ok) return { ok: false, error: aktifCheck.error };
      }
    }
  }

  // kelas.subtes_id & kelas.mentor_id (kolom lama, DEPRECATED) diisi entri
  // PERTAMA demi kompatibilitas kode lama — kelas_subtes/kelas_mentor tetap
  // sumber utama.
  const subtesId = subtesIds[0] ?? null;
  const mentorIds = Array.from(new Set([...subtesMentorPairs.map((p) => p.mentor_id), ...generalMentorIds]));
  const mentorId = mentorIds[0] ?? null;

  let jadwal: { hari: string; jam_mulai: string }[] | null = null;
  if (Array.isArray(body.jadwalEntries) && body.jadwalEntries.length > 0) {
    const cleaned: { hari: string; jam_mulai: string }[] = [];
    for (const entry of body.jadwalEntries) {
      const hari = typeof entry?.hari === "string" ? entry.hari.trim() : "";
      const jamMulai = typeof entry?.jamMulai === "string" ? entry.jamMulai.trim() : "";
      if (!VALID_HARI.includes(hari)) {
        return { ok: false, error: "Hari jadwal tidak valid." };
      }
      if (!TIME_REGEX.test(jamMulai)) {
        return { ok: false, error: "Jam jadwal tidak valid." };
      }
      cleaned.push({ hari, jam_mulai: jamMulai });
    }
    jadwal = cleaned;
  }

  // Saklar Pilihan Jadwal (PRD 7.5.8): slot jadi OPSI siswa, jadi wajib ada
  // minimal 1 slot, tidak boleh dobel (siswa tidak bisa membedakannya), dan
  // kelas offline belum mendapat fitur ini di v1.
  const jadwalPilihSiswa = body.jadwalPilihSiswa === true;
  if (jadwalPilihSiswa) {
    if (modePembelajaran === "offline") {
      return { ok: false, error: "Pilihan jadwal oleh siswa belum tersedia untuk kelas offline." };
    }
    if (!jadwal || jadwal.length === 0) {
      return { ok: false, error: "Tambahkan minimal 1 slot jadwal kalau siswa memilih jadwal." };
    }
    const keys = new Set(jadwal.map((j) => `${j.hari}|${j.jam_mulai}`));
    if (keys.size !== jadwal.length) {
      return { ok: false, error: "Ada slot jadwal yang sama persis. Hapus salah satunya." };
    }
  }

  // Saklar katalog: default MENYALA. Nilai non-boolean ditolak (bukan
  // ditebak) supaya kelas tidak tersembunyi/tertampil tanpa sengaja.
  if (body.tampilDiKatalog !== undefined && typeof body.tampilDiKatalog !== "boolean") {
    return { ok: false, error: "Nilai 'Tampilkan di katalog' tidak valid." };
  }
  const tampilDiKatalog = body.tampilDiKatalog ?? true;

  if (body.pendaftaranDitutup !== undefined && typeof body.pendaftaranDitutup !== "boolean") {
    return { ok: false, error: "Nilai 'Tutup pendaftaran' tidak valid." };
  }

  let linkMeet: string | null = null;
  if (typeof body.linkMeet === "string" && body.linkMeet.trim()) {
    const trimmed = body.linkMeet.trim();
    if (!isValidUrl(trimmed)) {
      return { ok: false, error: "Link Meet harus berupa URL yang valid." };
    }
    linkMeet = trimmed;
  }

  let linkLynkid: string | null = null;
  if (typeof body.linkLynkid === "string" && body.linkLynkid.trim()) {
    const trimmed = body.linkLynkid.trim();
    if (!isValidUrl(trimmed)) {
      return { ok: false, error: "Link Pendaftaran harus berupa URL yang valid." };
    }
    linkLynkid = trimmed;
  }

  const deskripsi = typeof body.deskripsi === "string" && body.deskripsi.trim() ? body.deskripsi.trim() : null;

  return {
    ok: true,
    data: {
      nama,
      program_kategori: body.programKategori,
      tingkat_kelas: body.tingkatKelas,
      tipe_kelas: body.tipeKelas,
      mode_pembelajaran: modePembelajaran,
      jumlah_sesi: jumlahSesi,
      subtes_id: subtesId,
      mentor_id: mentorId,
      mentor_ids: mentorIds,
      subtes_ids: subtesIds,
      subtes_mentor_pairs: subtesMentorPairs,
      kapasitas,
      harga,
      diskon_persen: diskonPersen,
      ...(body.hargaCoret !== undefined ? { harga_coret: hargaCoret } : {}),
      jadwal,
      jadwal_pilih_siswa: jadwalPilihSiswa,
      tampil_di_katalog: tampilDiKatalog,
      ...(body.pendaftaranDitutup !== undefined ? { pendaftaran_ditutup: body.pendaftaranDitutup } : {}),
      link_meet: linkMeet,
      link_lynkid: linkLynkid,
      deskripsi,
    },
  };
}
