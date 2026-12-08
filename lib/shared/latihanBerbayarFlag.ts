/**
 * Saklar tampilan Paket Latihan: `NEXT_PUBLIC_LATIHAN_BERBAYAR_AKTIF`, menyala hanya kalau persis
 * "true". Hanya mengatur tampilan; bukan penentu hak akses.
 */
export function isLatihanBerbayarAktif(): boolean {
  return process.env.NEXT_PUBLIC_LATIHAN_BERBAYAR_AKTIF === "true";
}
