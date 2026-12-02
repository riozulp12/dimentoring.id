import { NOMOR_WA_TAMPIL, renderEmailLayout, satuBaris, TAUTAN_WA, type BarisKartu } from "./layoutEmail";

/**
 * Isi email per event, di atas layout bersama (layoutEmail.ts). Hanya
 * TAMPILAN/isi — kapan email dikirim dan lewat apa tetap urusan file
 * kirimEmail*.ts / lib/notifikasi. Bebas "server-only" supaya bisa dipakai tes
 * dan skrip pratinjau.
 */

export interface HasilEmail {
  subjek: string;
  html: string;
  teks: string;
}

export interface OpsiTampilanEmail {
  /** Dasar gambar logo/ikon; bawaan produksi. Pratinjau lokal boleh menimpa. */
  asetBaseUrl?: string;
}

// ---- Siswa baru -> Mentor ---------------------------------------------------

export interface IsiEmailSiswaBaru {
  namaMentor: string;
  namaSiswa: string;
  kelasNama: string;
  /** null = jadwal belum diatur -> baris jadwal tidak ditampilkan. */
  jadwalDisplay: string | null;
  tautan: string;
  /**
   * Nama subtes yang perlu DITERIMA (siswa baru, >=2 mentor aktif memegangnya). Terisi =
   * teks "siapa yang menerima lebih dulu"; kosong = teks biasa TANPA kata menerima.
   */
  subtesKlaim?: string | null;
}

export function buatSubjekSiswaBaru(kelasNama: string): string {
  return `Ada siswa baru di kelas ${satuBaris(kelasNama, 100)}`;
}

export function buatEmailSiswaBaru(isi: IsiEmailSiswaBaru, opsi: OpsiTampilanEmail = {}): HasilEmail {
  const baris: BarisKartu[] = [
    { label: "Siswa", nilai: isi.namaSiswa },
    { label: "Kelas", nilai: isi.kelasNama },
    ...(isi.jadwalDisplay ? [{ label: "Jadwal", nilai: isi.jadwalDisplay }] : []),
  ];
  const subtesKlaim = isi.subtesKlaim ? satuBaris(isi.subtesKlaim, 120) : "";
  const { html, teks } = renderEmailLayout({
    namaEvent: "Siswa Baru di Kelasmu",
    paragrafPendukung: subtesKlaim
      ? "Ada siswa baru yang menunggu mentor yang menerimanya."
      : "Ada siswa yang baru saja bergabung dan menunggu sambutan hangat darimu.",
    namaPenerima: isi.namaMentor,
    pembuka: subtesKlaim
      ? `Ada siswa baru di kelas ${satuBaris(isi.kelasNama, 100)} (subtes ${subtesKlaim}). Siapa yang menerima lebih dulu akan mengajar siswa ini.`
      : "Kabar baik! Ada siswa baru yang bergabung di kelas yang kamu ampu. Berikut ringkasannya.",
    isi: baris,
    tombol: { label: subtesKlaim ? "Terima Siswa" : "Lihat Detail Kelas", url: isi.tautan },
    catatan: subtesKlaim ? "Buka tombol di atas untuk menerima." : "Buka tombol di atas untuk melihat kelas dan siswa barumu.",
    asetBaseUrl: opsi.asetBaseUrl,
  });
  return { subjek: buatSubjekSiswaBaru(isi.kelasNama), html, teks };
}

// ---- Reset password ---------------------------------------------------------

export interface IsiEmailResetPassword {
  nama: string;
  resetLink: string;
}

export const SUBJEK_RESET_PASSWORD = "Reset Password Dimentoring";

export function buatEmailResetPassword(isi: IsiEmailResetPassword, opsi: OpsiTampilanEmail = {}): HasilEmail {
  const { html, teks } = renderEmailLayout({
    namaEvent: "Reset Password",
    paragrafPendukung: "Atur ulang password akun Dimentoring kamu dengan aman.",
    namaPenerima: isi.nama,
    pembuka:
      "Kami menerima permintaan untuk mengatur ulang password akun Dimentoring kamu. Klik tombol di bawah untuk membuat password baru.",
    isi: [{ label: "Masa berlaku tautan", nilai: "30 menit" }],
    tombol: { label: "Buat Password Baru", url: isi.resetLink },
    catatan:
      "Kalau kamu tidak merasa meminta reset password, abaikan saja email ini. Password akun kamu tetap aman dan tidak berubah.",
    asetBaseUrl: opsi.asetBaseUrl,
  });
  return { subjek: SUBJEK_RESET_PASSWORD, html, teks };
}

// ---- Buat password (akun Google) --------------------------------------------
// Tautannya tautan reset yang sama (app/(auth)/reset-password), hanya teksnya beda.

export const SUBJEK_BUAT_PASSWORD = "Buat password untuk akun Dimentoring-mu";

export function buatEmailBuatPassword(isi: IsiEmailResetPassword, opsi: OpsiTampilanEmail = {}): HasilEmail {
  const { html, teks } = renderEmailLayout({
    namaEvent: "Buat Password",
    paragrafPendukung: "Supaya kamu juga bisa masuk lewat email dan password.",
    namaPenerima: isi.nama,
    pembuka:
      "Kamu meminta membuat password untuk akun Dimentoring-mu. Klik tombol di bawah untuk membuatnya. Setelah itu kamu bisa masuk lewat email dan password, selain lewat Google.",
    isi: [{ label: "Masa berlaku tautan", nilai: "30 menit" }],
    tombol: { label: "Buat Password", url: isi.resetLink },
    catatan:
      "Kalau kamu tidak merasa memintanya, abaikan saja email ini. Akunmu tetap aman dan tidak berubah.",
    asetBaseUrl: opsi.asetBaseUrl,
  });
  return { subjek: SUBJEK_BUAT_PASSWORD, html, teks };
}

// ---- Password diganti (pemberitahuan keamanan) ------------------------------
// Tanpa tautan sensitif: tombol hanya membuka WhatsApp Tim Dimentoring.

export interface IsiEmailPasswordDiganti {
  nama: string;
}

export const SUBJEK_PASSWORD_DIGANTI = "Passwordmu baru saja diganti";

export function buatEmailPasswordDiganti(isi: IsiEmailPasswordDiganti, opsi: OpsiTampilanEmail = {}): HasilEmail {
  const { html, teks } = renderEmailLayout({
    namaEvent: "Password Diganti",
    paragrafPendukung: "Pemberitahuan keamanan untuk akun Dimentoring kamu.",
    namaPenerima: isi.nama,
    pembuka:
      "Passwordmu baru saja diganti. Perangkat lain yang sedang masuk ke akunmu sudah dikeluarkan otomatis.",
    tombol: { label: "Hubungi Kami via WhatsApp", url: TAUTAN_WA },
    catatan: `Kalau ini memang kamu, tidak perlu melakukan apa pun. Kalau BUKAN kamu, segera hubungi Tim Dimentoring lewat WhatsApp di ${NOMOR_WA_TAMPIL} supaya akunmu bisa diamankan.`,
    asetBaseUrl: opsi.asetBaseUrl,
  });
  return { subjek: SUBJEK_PASSWORD_DIGANTI, html, teks };
}

// ---- Verifikasi email pendaftaran -------------------------------------------

export interface IsiEmailVerifikasi {
  nama: string;
  tautan: string;
}

export const SUBJEK_VERIFIKASI = "Verifikasi email Dimentoring";

export function buatEmailVerifikasi(isi: IsiEmailVerifikasi, opsi: OpsiTampilanEmail = {}): HasilEmail {
  const { html, teks } = renderEmailLayout({
    namaEvent: "Verifikasi Email",
    paragrafPendukung: "Satu langkah lagi sebelum akunmu siap dipakai.",
    namaPenerima: isi.nama,
    pembuka: "Klik tombol di bawah untuk memastikan email ini memang milikmu.",
    isi: [{ label: "Masa berlaku tautan", nilai: "24 jam" }],
    tombol: { label: "Verifikasi Email", url: isi.tautan },
    catatan: "Kalau kamu tidak mendaftar di Dimentoring, abaikan saja email ini dan jangan klik tombolnya.",
    asetBaseUrl: opsi.asetBaseUrl,
  });
  return { subjek: SUBJEK_VERIFIKASI, html, teks };
}

// ---- Pembayaran berhasil -> Siswa (bukti pembayaran) ------------------------
// Dikirim dari lib/email/kirimEmailPembayaranBerhasil.ts lewat
// lib/notifikasi/pembayaranBerhasil.ts, hanya pada eksekusi PERTAMA setelah lunas.

export interface IsiEmailPembayaranBerhasil {
  namaSiswa: string;
  kelasNama: string;
  /** null = kelas belum punya mentor -> baris Mentor tidak ditampilkan. */
  namaMentor: string | null;
  /** null = jadwal belum diatur -> baris jadwal tidak ditampilkan. */
  jadwalDisplay: string | null;
  /** Sudah terformat untuk tampilan, mis. "Rp90.000". */
  jumlahDibayar: string;
  /** null = tanpa kode promo -> baris Kode promo tidak ditampilkan. */
  kodePromo: string | null;
  /** Sudah terformat untuk tampilan, mis. "14 November 2026 01.44 WIB". */
  tanggalPembayaran: string;
  nomorPesanan: string;
  tautan: string;
}

export function buatSubjekPembayaranBerhasil(kelasNama: string): string {
  return `Pembayaran berhasil: ${satuBaris(kelasNama, 100)}`;
}

export function buatEmailPembayaranBerhasil(isi: IsiEmailPembayaranBerhasil, opsi: OpsiTampilanEmail = {}): HasilEmail {
  const baris: BarisKartu[] = [
    { label: "Kelas", nilai: isi.kelasNama },
    ...(isi.namaMentor ? [{ label: "Mentor", nilai: isi.namaMentor }] : []),
    ...(isi.jadwalDisplay ? [{ label: "Jadwal", nilai: isi.jadwalDisplay }] : []),
    { label: "Jumlah dibayar", nilai: isi.jumlahDibayar },
    ...(isi.kodePromo ? [{ label: "Kode promo", nilai: isi.kodePromo }] : []),
    { label: "Tanggal pembayaran", nilai: isi.tanggalPembayaran },
    { label: "Nomor pesanan", nilai: isi.nomorPesanan },
  ];
  const { html, teks } = renderEmailLayout({
    namaEvent: "Pembayaran Berhasil",
    paragrafPendukung: "Terima kasih, pembayaran kamu sudah kami terima.",
    namaPenerima: isi.namaSiswa,
    pembuka: "Pembayaran kamu sudah kami konfirmasi dan kamu resmi terdaftar di kelas berikut. Simpan email ini sebagai bukti pembayaran. Selamat belajar, kami dampingi sampai berhasil!",
    isi: baris,
    tombol: { label: "Buka Kelas Saya", url: isi.tautan },
    asetBaseUrl: opsi.asetBaseUrl,
  });
  return { subjek: buatSubjekPembayaranBerhasil(isi.kelasNama), html, teks };
}
