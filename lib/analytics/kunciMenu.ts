/**
 * Daftar putih kunci klik menu (Analytics "Klik menu"). Dibangun dari konfigurasi
 * menu, jadi item baru di sidebar siswa atau navbar otomatis masuk. Kunci berasal
 * dari alamat/key, bukan label, supaya ganti nama menu tidak memutus hitungan.
 * Dipakai server (validasi) dan klien (atribut data-menu-key).
 */
import { sidebarBottomMenus, sidebarMenus } from "@/components/dashboard/sidebarMenuConfig";
import { NAV_ITEMS } from "@/components/ui/navbarConfig";
import { PROGRAM_KATEGORI_LABEL, PROGRAM_KATEGORI_ORDER, PROGRAM_KATEGORI_SLUG } from "@/lib/shared/kelasLabels";

export const kunciSidebar = (href: string) => `siswa.${href.replace(/^\//, "").replaceAll("/", "_")}`;
export const kunciNav = (key: string) => `nav.${key}`;

/** Tombol aksi kunci: satu-satunya bagian yang ditulis tangan. */
export const AKSI = {
  cekPeluang: "aksi.cek_peluang",
  daftarAkun: "aksi.daftar_akun",
  login: "aksi.login",
  daftarKelas: "aksi.daftar_kelas",
} as const;

/** kunci → label untuk tabel admin. */
export const DAFTAR_KUNCI: ReadonlyMap<string, string> = new Map<string, string>([
  ...[...sidebarMenus.siswa.flatMap((g) => g.items), ...sidebarBottomMenus.siswa].map(
    (i) => [kunciSidebar(i.href), `Sidebar siswa: ${i.label}`] as const,
  ),
  ...NAV_ITEMS.map((i) => [kunciNav(i.key), `Navbar: ${i.label}`] as const),
  [kunciNav("program"), "Navbar: Semua Program"] as const,
  ...PROGRAM_KATEGORI_ORDER.map(
    (k) => [kunciNav(`program_${PROGRAM_KATEGORI_SLUG[k]}`), `Navbar: ${PROGRAM_KATEGORI_LABEL[k]}`] as const,
  ),
  [AKSI.cekPeluang, "Tombol Cek Peluang PTN"],
  [AKSI.daftarAkun, "Tombol Daftar akun"],
  [AKSI.login, "Tombol Login"],
  [AKSI.daftarKelas, "Tombol Daftar kelas"],
]);

export const MAKS_PER_KUNCI = 5;
export const MAKS_KUNCI = 30;
