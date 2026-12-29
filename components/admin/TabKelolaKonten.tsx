export type TabKonten = "info" | "review" | "reward" | "campaign";

const TABS: { key: TabKonten; label: string }[] = [
  { key: "info", label: "Info Beasiswa & Event" },
  { key: "review", label: "Review Konten AI" },
  { key: "reward", label: "Katalog Reward" },
  { key: "campaign", label: "Banner Campaign" },
];

/** Tab "Kelola Konten"; lencana di "Review Konten AI" = jumlah antrean, hanya bila ada. */
export default function TabKelolaKonten({
  aktif,
  antreanReview,
  onPilih,
}: {
  aktif: TabKonten;
  antreanReview: number;
  onPilih?: (tab: TabKonten) => void;
}) {
  return (
    <div className="flex w-full gap-2 overflow-x-auto border-b border-[#E3E3E3]">
      {TABS.map((t) => (
        <button
          key={t.key}
          type="button"
          onClick={() => onPilih?.(t.key)}
          className={`whitespace-nowrap px-4 py-2.5 text-sm font-medium transition-colors ${
            aktif === t.key ? "border-b-2 border-[#081EEA] text-[#081EEA]" : "text-[#7E7C7C] hover:text-black"
          }`}
        >
          {t.label}
          {t.key === "review" && antreanReview > 0 ? (
            <span className="ml-2 inline-flex min-w-5 items-center justify-center rounded-full bg-[#081EEA] px-1.5 text-xs font-semibold text-white">
              {antreanReview}
            </span>
          ) : null}
        </button>
      ))}
    </div>
  );
}
