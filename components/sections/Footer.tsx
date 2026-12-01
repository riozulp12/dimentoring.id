import Image from "next/image";
import Link from "next/link";
import Logo from "../ui/Logo";
import { HREF_KEBIJAKAN } from "@/lib/shared/kebijakan";
import { isLatihanSiswaAktif } from "@/lib/shared/latihanSiswaFlag";
import { PROGRAM_KATEGORI_LABEL, PROGRAM_KATEGORI_ORDER, PROGRAM_KATEGORI_SLUG } from "@/lib/shared/kelasLabels";

interface SocialLink {
  name: string;
  icon: string;
  width: number;
  height: number;
  href: string;
}

// WhatsApp pakai wa.me dari nomor kontak yang sama dengan bagian "Kontak" di
// bawah (082225982026) — bukan angka baru, cuma diformat ulang jadi link.
const SOCIAL_LINKS: SocialLink[] = [
  {
    name: "Instagram",
    icon: "/icons/footer-instagram.svg",
    width: 32,
    height: 32,
    href: "https://www.instagram.com/dimentoring.id",
  },
  {
    name: "WhatsApp",
    icon: "/icons/footer-whatsapp.svg",
    width: 32,
    height: 32,
    href: "https://wa.me/6282225982026",
  },
  {
    name: "TikTok",
    icon: "/icons/footer-tiktok.svg",
    width: 28,
    height: 32,
    href: "https://www.tiktok.com/@dimentoring.id",
  },
  {
    name: "YouTube",
    icon: "/icons/footer-youtube.svg",
    width: 46,
    height: 32,
    href: "https://www.youtube.com/@DimentoringBimbingKamuMasukPTN",
  },
];

interface FooterLink {
  label: string;
  href: string;
}

interface FooterColumn {
  title: string;
  titleHref?: string;
  links: FooterLink[];
}

// Kolom "Program" reuse PROGRAM_KATEGORI_ORDER/LABEL/SLUG yang sama dengan
// dropdown "Program" Navbar (components/ui/Navbar.tsx) — supaya keduanya
// selalu konsisten tanpa perlu disinkronkan manual dua tempat.
const FOOTER_COLUMNS: FooterColumn[] = [
  {
    title: "Program",
    titleHref: "/program",
    links: PROGRAM_KATEGORI_ORDER.map((kategori) => ({
      label: PROGRAM_KATEGORI_LABEL[kategori],
      href: `/program/${PROGRAM_KATEGORI_SLUG[kategori]}`,
    })),
  },
  {
    title: "Resource",
    links: [
      { label: "FAQ", href: "/#faq" },
      { label: "Panduan Pendaftaran", href: "/daftar" },
    ],
  },
];

interface ContactItem {
  icon: string;
  width: number;
  height: number;
  label: string;
}

const CONTACTS: ContactItem[] = [
  {
    icon: "/icons/footer-whatsapp.svg",
    width: 24,
    height: 24,
    label: "082225982026",
  },
  {
    icon: "/icons/footer-gmail.svg",
    width: 32,
    height: 24,
    label: "info.dimentoring.id@gmail.com",
  },
];

/** Footer = server component: tautan latihan mengikuti saklarnya. */
function kolomFooter(): FooterColumn[] {
  if (!isLatihanSiswaAktif()) return FOOTER_COLUMNS;
  return FOOTER_COLUMNS.map((k) =>
    k.title === "Resource" ? { ...k, links: [{ label: "Latihan Soal", href: "/latihan" }, ...k.links] } : k,
  );
}

export default function Footer() {
  return (
    <footer className="flex w-full flex-col gap-10 bg-[#F9F9F9] px-5 pt-12 pb-8 shadow-[0px_-2px_4px_0px_rgba(0,0,0,0.1)] sm:px-8 md:px-12 lg:px-20 lg:pt-20 lg:pb-10">
      <div className="flex w-full flex-col items-center gap-10 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex flex-col items-center gap-8 sm:gap-12 lg:gap-[75px]">
          <Link href="/" aria-label="Ke landing page" className="flex items-center">
            <Logo variant="primary" mark="full" className="h-12 w-auto sm:h-16 lg:h-[88px]" />
          </Link>
          <div className="flex flex-wrap items-center justify-center gap-6 sm:gap-8 lg:gap-12">
            {SOCIAL_LINKS.map((social) => (
              <a
                key={social.name}
                href={social.href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={social.name}
              >
                <Image
                  src={social.icon}
                  width={social.width}
                  height={social.height}
                  alt=""
                  className="h-4 w-auto sm:h-5 lg:h-6"
                />
              </a>
            ))}
          </div>
        </div>

        <div className="flex w-full flex-col items-center gap-10 sm:flex-row sm:flex-wrap sm:items-start sm:justify-center sm:gap-12 lg:w-auto lg:items-start lg:justify-start lg:gap-[91px]">
          {kolomFooter().map((column) => (
            <div key={column.title} className="flex flex-col items-center gap-4 sm:items-start sm:gap-6">
              {column.titleHref ? (
                <Link
                  href={column.titleHref}
                  className="text-lg leading-[1.5] font-semibold tracking-[-0.36px] text-black hover:text-[#081EEA]"
                >
                  {column.title}
                </Link>
              ) : (
                <p className="text-lg leading-[1.5] font-semibold tracking-[-0.36px] text-black">
                  {column.title}
                </p>
              )}
              <div className="flex flex-col items-center gap-3 sm:items-start sm:gap-[18px]">
                {column.links.map((link) => (
                  <Link
                    key={link.label}
                    href={link.href}
                    className="text-base leading-[1.5] tracking-[-0.36px] whitespace-nowrap text-black hover:text-[#081EEA]"
                  >
                    {link.label}
                  </Link>
                ))}
              </div>
            </div>
          ))}

          <div className="flex w-full flex-col items-center gap-4 sm:w-auto sm:items-start sm:gap-6 lg:w-[419px]">
            <p className="text-lg leading-[1.5] font-semibold tracking-[-0.36px] text-black">
              Kontak
            </p>
            <div className="flex w-full flex-col items-center gap-3 sm:items-start sm:gap-[18px]">
              {CONTACTS.map((contact) => (
                <div key={contact.label} className="flex items-center gap-4">
                  <Image
                    src={contact.icon}
                    width={contact.width}
                    height={contact.height}
                    alt=""
                    className="h-5 w-auto sm:h-6"
                  />
                  <p className="text-base leading-[1.5] tracking-[-0.36px] whitespace-nowrap text-black">
                    {contact.label}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="flex w-full flex-col items-center gap-2 sm:flex-row sm:justify-center sm:gap-4">
        <p className="text-center text-sm leading-[1.5] tracking-[-0.36px] text-[#979696]">
          Copyright @2026 dimentoring.id
        </p>
        <Link
          href={HREF_KEBIJAKAN}
          className="text-sm leading-[1.5] tracking-[-0.36px] text-[#979696] underline underline-offset-2 hover:text-black"
        >
          Kebijakan Privasi &amp; Refund
        </Link>
      </div>
    </footer>
  );
}
