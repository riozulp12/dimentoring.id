/** Kapan popover ditutup: Esc, atau tekan di luar wadah (tombol ada di dalam wadah, jadi ketuk lagi lewat onClick). */
export const harusTutup = (e: { type: string; key?: string }, diDalam: boolean) =>
  e.type === "keydown" ? e.key === "Escape" : !diDalam;
