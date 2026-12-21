/**
 * Satu-satunya sumber rumus poin referral siswa (bertingkat menurut sesi yang dibeli yang diajak).
 * Penulisan poinnya terjadi di database: hitung_poin_referral (db/ubah_poin_referral_bertingkat.sql) MENIRU
 * rumus ini; tests/referral-poin-bertingkat.test.ts memastikan keduanya identik.
 */
export const POIN_MAKS_REFERRER = 500;
export const POIN_MAKS_REFEREE = 200;
export const SESI_POIN_PENUH = 10;

export function hitungPoinReferral(sesiDibeli: number): { referrer: number; referee: number } {
  if (!Number.isInteger(sesiDibeli) || sesiDibeli < 1) {
    throw new RangeError(`jumlah sesi dibeli tidak valid: ${sesiDibeli}`);
  }
  const sesi = Math.min(sesiDibeli, SESI_POIN_PENUH);
  // Kali dulu baru bagi, supaya hasilnya bulat tepat.
  return {
    referrer: (POIN_MAKS_REFERRER * sesi) / SESI_POIN_PENUH,
    referee: (POIN_MAKS_REFEREE * sesi) / SESI_POIN_PENUH,
  };
}

export const ATURAN_POIN_REFERRAL =
  `Kamu dapat hingga ${POIN_MAKS_REFERRER} poin dan temanmu hingga ${POIN_MAKS_REFEREE} poin. ` +
  `${POIN_MAKS_REFERRER} poin jika temanmu membeli kelas minimal ${SESI_POIN_PENUH} sesi; ` +
  "kurang dari itu poinnya menyesuaikan jumlah sesi.";
