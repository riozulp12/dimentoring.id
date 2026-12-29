import Link from "next/link";

const TAB = [
  { key: "kelompok", label: "Kelompok Prodi" },
  { key: "pemetaan", label: "Pemetaan Prodi" },
] as const;

/** Tab halaman Admin "Prodi". */
export default function TabProdi({ aktif }: { aktif: (typeof TAB)[number]["key"] }) {
  return (
    <nav aria-label="Prodi" className="flex max-w-full gap-1 overflow-x-auto border-b border-line">
      {TAB.map((t) => (
        <Link
          key={t.key}
          href={`/prodi?tab=${t.key}`}
          aria-current={t.key === aktif ? "page" : undefined}
          className={[
            "-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm",
            t.key === aktif ? "border-primary font-semibold text-primary" : "border-transparent text-muted hover:text-black",
          ].join(" ")}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
