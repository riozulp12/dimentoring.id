/**
 * bacaSesi (lib/auth/sesiAktif.ts) menolak sesi akun yang barisnya tidak ada di
 * tabel users. Tiruan Supabase di tes lama tidak punya tabel users (mereka menguji
 * hal lain), jadi bantu di sini: bila kueri baca sesi_valid_sejak tidak menemukan
 * baris, anggap akun ada tanpa batas sesi. Hasil dari tiruan yang MEMANG punya
 * baris (atau galat) dipakai apa adanya. Pasang SEBELUM tes memasang `from`-nya.
 * Tes yang menguji perilaku "akun tidak ada" (tests/sesi-dan-reset.test.ts) tidak memakai ini.
 */
type Rantai = { eq: (kolom: string, nilai: unknown) => { maybeSingle: () => Promise<{ data: unknown; error: unknown }> } };
type Dari = (tabel: string) => Record<string, unknown> & { select: (...a: unknown[]) => unknown };

export function izinkanSesiUji(klien: object): void {
  let asli = (klien as { from: Dari }).from;
  Object.defineProperty(klien, "from", {
    configurable: true,
    get: () => (tabel: string) => {
      const q = asli.call(klien, tabel);
      if (tabel !== "users" || typeof q?.select !== "function") return q;
      const selectAsli = q.select.bind(q);
      q.select = (...args: unknown[]) => {
        const hasil = selectAsli(...args);
        if (args[0] !== "sesi_valid_sejak") return hasil;
        return {
          eq: (kolom: string, nilai: unknown) => ({
            maybeSingle: async () => {
              const r = await (hasil as Rantai).eq(kolom, nilai).maybeSingle();
              return !r.data && !r.error ? { data: { sesi_valid_sejak: null }, error: null } : r;
            },
          }),
        };
      };
      return q;
    },
    set: (nilai: Dari) => {
      asli = nilai;
    },
  });
}
