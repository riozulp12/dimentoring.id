"use client";

import { NAV_ITEMS, type NavItemKey } from "@/components/ui/navbarConfig";
import { AKSI, kunciNav } from "@/lib/analytics/kunciMenu";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import Button from "./Button";
import Dropdown from "./Dropdown";
import Logo from "./Logo";
import AccountMenu, { OnReviewBadge, type AccountMenuItem } from "@/components/dashboard/AccountMenu";
import { PROGRAM_KATEGORI_LABEL, PROGRAM_KATEGORI_ORDER, PROGRAM_KATEGORI_SLUG } from "@/lib/shared/kelasLabels";

export type { NavItemKey };

export interface NavbarProps {
  activeItem?: NavItemKey;
  isLoggedIn?: boolean;
  firstName?: string;
  fullName?: string;
  avatarUrl?: string | null;
  menuItems?: AccountMenuItem[];
  /** BR-27 / PRD Bagian 12.2: badge "On Review" untuk Mentor status UserRole.status = 'pending'. */
  mentorStatus?: "pending";
  /** Level gamifikasi referral (mis. "Rookie Referrer") — ditampilkan di item "Profil" dropdown akun. */
  referralLevel?: string | null;
  onLoginClick?: () => void;
  onRegisterClick?: () => void;
  /** Geser Navbar (dan spacer-nya) turun sejumlah px ini — dipakai
   * CampaignChrome (landing page) supaya CampaignBanner bisa "menempel di
   * atas Navbar" (PRD Bagian 13 landing_campaign — BARU) tanpa menutupi
   * Navbar. Default 0 (posisi normal, semua halaman lain). */
  topOffsetPx?: number;
}

/** Section id landing page yang punya nav item terkait — dipakai scroll-spy
 * di bawah supaya nav item aktif otomatis ikut section yang lagi kelihatan
 * pas scroll (bukan cuma statis "home" terus). Hanya jalan kalau section-nya
 * memang ada di DOM (halaman "/"); di halaman lain (mis. /assessment) tidak
 * ada efek karena getElementById selalu null. */
const SCROLL_SPY_SECTIONS: { id: string; key: NavItemKey }[] = [
  { id: "program", key: "program" },
  { id: "testimonial", key: "testimonial" },
  { id: "mentor", key: "mentor" },
  { id: "faq", key: "faq" },
];

function NavLink({
  label,
  href,
  isActive,
  activeColor = "#081EEA",
  onNavigate,
  menuKey,
}: {
  menuKey: string;
  label: string;
  href: string;
  isActive: boolean;
  activeColor?: string;
  onNavigate?: () => void;
}) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      data-menu-key={menuKey}
      data-active={isActive}
      style={{ "--nav-active-color": activeColor } as CSSProperties}
      className="group flex flex-col items-center gap-1 whitespace-nowrap text-base leading-[1.5] tracking-[-0.36px] text-[#7E7C7C] transition-colors duration-150 data-[active=true]:text-[color:var(--nav-active-color)]"
    >
      <span className="font-normal group-data-[active=true]:font-semibold">{label}</span>
      <Image
        src="/icons/navbar-active-underline.svg"
        width={43}
        height={9}
        alt=""
        className="h-[6px] w-11 opacity-0 transition-opacity duration-150 group-data-[active=true]:opacity-100"
      />
    </Link>
  );
}

/** Dropdown "Program" — pola visual sama dengan dropdown akun (panel rounded
 * card + baris hover). Item-nya mengarah ke halaman /program sungguhan (PRD
 * 7.5.4), BUKAN lagi anchor scroll ke section landing lama. */
function ProgramDropdown({ isActive, onNavigate }: { isActive: boolean; onNavigate?: () => void }) {
  const [open, setOpen] = useState(false);

  function closeAndNavigate() {
    setOpen(false);
    onNavigate?.();
  }

  return (
    <Dropdown
      open={open}
      onOpenChange={setOpen}
      align="center"
      panelClassName="w-72"
      trigger={
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-haspopup="menu"
          aria-expanded={open}
          data-active={isActive}
          style={{ "--nav-active-color": "#081EEA" } as CSSProperties}
          className="group flex flex-col items-center gap-1 whitespace-nowrap text-base leading-[1.5] tracking-[-0.36px] text-[#7E7C7C] transition-colors duration-150 data-[active=true]:text-[color:var(--nav-active-color)]"
        >
          <span className="flex items-center gap-1.5 font-normal group-data-[active=true]:font-semibold">
            Program
            <Image
              src="/icons/navbar-chevron-down.svg"
              width={24}
              height={24}
              alt=""
              className={`transition-transform duration-150 ${open ? "rotate-180" : ""}`}
            />
          </span>
          <Image
            src="/icons/navbar-active-underline.svg"
            width={43}
            height={9}
            alt=""
            className="h-[6px] w-11 opacity-0 transition-opacity duration-150 group-data-[active=true]:opacity-100"
          />
        </button>
      }
    >
      <Link
        href="/program"
        data-menu-key={kunciNav("program")}
        role="menuitem"
        onClick={closeAndNavigate}
        className="block border-b border-[#E3E3E3] px-4 py-2.5 text-sm font-semibold text-[#081EEA] transition-colors hover:bg-gray-50"
      >
        Semua Program
      </Link>
      {PROGRAM_KATEGORI_ORDER.map((kategori) => (
        <Link
          key={kategori}
          href={`/program/${PROGRAM_KATEGORI_SLUG[kategori]}`}
          data-menu-key={kunciNav(`program_${PROGRAM_KATEGORI_SLUG[kategori]}`)}
          role="menuitem"
          onClick={closeAndNavigate}
          className="block px-4 py-2.5 text-sm font-medium text-black transition-colors hover:bg-gray-50"
        >
          {PROGRAM_KATEGORI_LABEL[kategori]}
        </Link>
      ))}
    </Dropdown>
  );
}

function MenuIcon({ open }: { open: boolean }) {
  return (
    <span className="relative block h-4 w-6">
      <span
        className={`absolute left-0 top-0 block h-0.5 w-6 rounded-full bg-black transition-transform duration-200 ${
          open ? "translate-y-[7px] rotate-45" : ""
        }`}
      />
      <span
        className={`absolute left-0 top-[7px] block h-0.5 w-6 rounded-full bg-black transition-opacity duration-200 ${
          open ? "opacity-0" : ""
        }`}
      />
      <span
        className={`absolute left-0 top-[14px] block h-0.5 w-6 rounded-full bg-black transition-transform duration-200 ${
          open ? "-translate-y-[7px] -rotate-45" : ""
        }`}
      />
    </span>
  );
}

export default function Navbar({
  activeItem,
  isLoggedIn = false,
  firstName = "Pengguna",
  fullName,
  avatarUrl = null,
  menuItems = [],
  mentorStatus,
  referralLevel,
  onLoginClick,
  onRegisterClick,
  topOffsetPx = 0,
}: NavbarProps) {
  const router = useRouter();
  const handleLoginClick = onLoginClick ?? (() => router.push("/login"));
  const handleRegisterClick = onRegisterClick ?? (() => router.push("/daftar"));
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);
  const [spacerHeight, setSpacerHeight] = useState(80);

  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;

    const observer = new ResizeObserver(([entry]) => {
      setSpacerHeight(entry.contentRect.height);
    });
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);

  // Scroll-spy: nav item aktif otomatis ikut section landing page yang lagi
  // kelihatan pas scroll. Kalau section-nya nggak ada di DOM (bukan halaman
  // "/"), `sections` kosong dan effect ini no-op — activeItem dari prop
  // (server-computed, per halaman) yang dipakai apa adanya.
  const [scrollActiveItem, setScrollActiveItem] = useState<NavItemKey | undefined>(undefined);

  useEffect(() => {
    const sections = SCROLL_SPY_SECTIONS.map(({ id, key }) => ({
      el: document.getElementById(id),
      key,
    })).filter((section): section is { el: HTMLElement; key: NavItemKey } => section.el !== null);

    if (sections.length === 0) return;

    setScrollActiveItem("home");

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);

        if (visible.length > 0) {
          const match = sections.find((section) => section.el === visible[0].target);
          if (match) setScrollActiveItem(match.key);
          return;
        }

        const firstSectionTop = sections[0].el.getBoundingClientRect().top;
        if (firstSectionTop > 0) setScrollActiveItem("home");
      },
      { rootMargin: "-40% 0px -55% 0px", threshold: 0 },
    );

    sections.forEach((section) => observer.observe(section.el));
    return () => observer.disconnect();
  }, []);

  const effectiveActiveItem = scrollActiveItem ?? activeItem;

  const [homeItem, cekPeluangItem, testimonialItem, mentorItem, faqItem] = NAV_ITEMS;

  return (
    <>
      <nav
        className="fixed inset-x-0 top-0 z-50 bg-white shadow-[1px_2px_8px_0px_rgba(0,0,0,0.1)]"
        style={{ top: topOffsetPx }}
      >
        <div
          ref={barRef}
          className="flex w-full flex-nowrap items-center justify-between gap-x-2 gap-y-3 px-4 py-3 min-[360px]:gap-x-4 min-[360px]:px-5 min-[360px]:py-4 sm:px-8 md:px-12 lg:gap-4 lg:px-20 lg:py-5 xl:gap-8 xl:px-8 nav-lega:gap-12 nav-lega:px-10 min-[1440px]:py-8 2xl:gap-12 2xl:px-20"
        >
          <Link href="/" aria-label="Ke landing page" className="flex shrink-0 items-center">
            {/* Lebar < 340px: cuma mark "d" (varian icon) supaya bilah atas muat;
                >= 340px: logo lengkap seperti biasa. Tepat salah satunya yang tampil. */}
            <Logo
              variant="primary"
              mark="full"
              priority
              className="h-6 w-auto max-[339px]:hidden min-[360px]:h-7 sm:h-8 lg:h-9 min-[1440px]:h-10"
            />
            <Logo variant="primary" mark="icon" className="hidden h-7 w-auto max-[339px]:block" />
          </Link>

          <div className="hidden shrink-0 items-center xl:flex xl:gap-6 nav-lega:gap-8 2xl:gap-10">
            <NavLink
              menuKey={kunciNav(homeItem.key)}
              label={homeItem.label}
              href={homeItem.href}
              isActive={effectiveActiveItem === homeItem.key}
            />
            <ProgramDropdown isActive={effectiveActiveItem === "program"} />
            <NavLink
              menuKey={kunciNav(cekPeluangItem.key)}
              label={cekPeluangItem.label}
              href={cekPeluangItem.href}
              isActive={effectiveActiveItem === cekPeluangItem.key}
            />
            <NavLink
              menuKey={kunciNav(testimonialItem.key)}
              label={testimonialItem.label}
              href={testimonialItem.href}
              isActive={effectiveActiveItem === testimonialItem.key}
            />
            <NavLink
              menuKey={kunciNav(mentorItem.key)}
              label={mentorItem.label}
              href={mentorItem.href}
              isActive={effectiveActiveItem === mentorItem.key}
            />
            <NavLink
              menuKey={kunciNav(faqItem.key)}
              label={faqItem.label}
              href={faqItem.href}
              activeColor={faqItem.activeColor}
              isActive={effectiveActiveItem === faqItem.key}
            />
          </div>

          {/* Aksi akun: SATU kelompok di kanan bilah atas di semua breakpoint
              (mobile: [aksi][hamburger]; desktop: hanya aksi). AccountMenu
              dirender sekali saja (tidak ada duplikat fetch notifikasi). */}
          <div className="flex min-w-0 items-center gap-1 sm:gap-2 lg:gap-3 xl:shrink-0 xl:gap-4">
            {isLoggedIn ? (
              // Interaksi di lonceng/avatar menutup menu hamburger (dan sebaliknya:
              // klik hamburger = mousedown di luar AccountMenu → Dropdown menutup panelnya).
              <div onPointerDownCapture={() => setIsMenuOpen(false)}>
                <AccountMenu
                  firstName={firstName}
                  fullName={fullName ?? firstName}
                  avatarUrl={avatarUrl}
                  menuItems={menuItems}
                  mentorStatus={mentorStatus}
                  referralLevel={referralLevel}
                  mobileBar
                />
              </div>
            ) : (
              <>
                {/* Mobile: SATU tombol Daftar (terisi). Login pindah ke paling atas
                    menu hamburger supaya bilah atas lebih lega. */}
                <div className="flex items-center xl:hidden">
                  <span className="contents" data-menu-key={AKSI.daftarAkun}>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={handleRegisterClick}
                      className="min-h-10 !px-4 !text-sm"
                    >
                      Daftar
                    </Button>
                  </span>
                </div>
                {/* Desktop: tidak berubah (Login primary, Daftar secondary). */}
                <div className="hidden xl:flex xl:items-center xl:gap-4">
                  <span className="contents" data-menu-key={AKSI.login}>
                    <Button variant="primary" size="md" onClick={handleLoginClick} className="whitespace-nowrap">
                      Login
                    </Button>
                  </span>
                  <span className="contents" data-menu-key={AKSI.daftarAkun}>
                    <Button variant="secondary" size="md" onClick={handleRegisterClick} className="whitespace-nowrap">
                      Daftar
                    </Button>
                  </span>
                </div>
              </>
            )}

            <button
              type="button"
              onClick={() => setIsMenuOpen((prev) => !prev)}
              aria-label={isMenuOpen ? "Tutup menu" : "Buka menu"}
              aria-expanded={isMenuOpen}
              aria-controls="navbar-mobile-menu"
              className="flex size-10 shrink-0 items-center justify-center rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#081EEA] xl:hidden"
            >
              <MenuIcon open={isMenuOpen} />
            </button>
          </div>
        </div>

        {isMenuOpen ? (
          <div
            id="navbar-mobile-menu"
            className="flex w-full flex-col items-center gap-6 border-t border-[#E3E3E3] px-5 pt-5 pb-5 sm:px-8 md:px-12 xl:hidden"
          >
            {/* Sebelum login: Login (outline) paling atas di menu, dengan teks
                kecil "Sudah punya akun?" di atasnya. */}
            {!isLoggedIn ? (
              <div className="flex w-full max-w-xs flex-col items-center gap-1.5">
                <span className="text-xs text-[#7E7C7C]">Sudah punya akun?</span>
                <span className="contents" data-menu-key={AKSI.login}>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setIsMenuOpen(false);
                      handleLoginClick();
                    }}
                    className="min-h-10 w-full !text-sm"
                  >
                    Login
                  </Button>
                </span>
              </div>
            ) : null}

            <div className="flex w-full flex-col items-center gap-5">
              <NavLink
                menuKey={kunciNav(homeItem.key)}
                label={homeItem.label}
                href={homeItem.href}
                isActive={effectiveActiveItem === homeItem.key}
                onNavigate={() => setIsMenuOpen(false)}
              />
              <ProgramDropdown isActive={effectiveActiveItem === "program"} onNavigate={() => setIsMenuOpen(false)} />
              <NavLink
                menuKey={kunciNav(cekPeluangItem.key)}
                label={cekPeluangItem.label}
                href={cekPeluangItem.href}
                isActive={effectiveActiveItem === cekPeluangItem.key}
                onNavigate={() => setIsMenuOpen(false)}
              />
              <NavLink
                menuKey={kunciNav(testimonialItem.key)}
                label={testimonialItem.label}
                href={testimonialItem.href}
                isActive={effectiveActiveItem === testimonialItem.key}
                onNavigate={() => setIsMenuOpen(false)}
              />
              <NavLink
                menuKey={kunciNav(mentorItem.key)}
                label={mentorItem.label}
                href={mentorItem.href}
                isActive={effectiveActiveItem === mentorItem.key}
                onNavigate={() => setIsMenuOpen(false)}
              />
              <NavLink
                menuKey={kunciNav(faqItem.key)}
                label={faqItem.label}
                href={faqItem.href}
                activeColor={faqItem.activeColor}
                isActive={effectiveActiveItem === faqItem.key}
                onNavigate={() => setIsMenuOpen(false)}
              />
            </div>

            {/* Layar <360px: badge "On Review" tidak muat di bilah atas, tampil di sini. */}
            {isLoggedIn && mentorStatus === "pending" ? (
              <OnReviewBadge className="min-[360px]:hidden" />
            ) : null}
          </div>
        ) : null}
      </nav>
      <div style={{ height: spacerHeight + topOffsetPx }} aria-hidden="true" />
    </>
  );
}
