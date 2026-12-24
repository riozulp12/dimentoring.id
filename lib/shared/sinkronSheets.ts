/**
 * Sinkron data siswa ke Google Sheets (PRD 7.5.x) — logika murni: daftar tab, klasifikasi, pemetaan kolom.
 * File kerja manual tim ada di spreadsheet yang sama: HANYA empat tab di TAB_SINKRON yang boleh disentuh.
 */
import { AKHIRAN_AKUN_UJI, nomorWa } from "@/lib/shared/pendaftaranBelumLengkap";

export const TAB_SINKRON = ["Aktif", "Pembeli Latihan", "Belum Bayar", "Belum Lengkap"] as const;
export type TabSinkron = (typeof TAB_SINKRON)[number];

export const TAB_PER_SPREADSHEET = {
  SHEETS_ID_LEADS: ["Belum Bayar", "Belum Lengkap"],
  SHEETS_ID_SISWA: ["Aktif", "Pembeli Latihan"],
} as const satisfies Record<string, readonly TabSinkron[]>;

export function pastikanTabSinkron(nama: string): TabSinkron {
  if (!(TAB_SINKRON as readonly string[]).includes(nama)) {
    throw new Error(`Tab "${nama}" bukan tab sinkron — tidak boleh disentuh.`);
  }
  return nama as TabSinkron;
}

const KOLOM_UMUM = [
  "Email",
  "Nama",
  "No WA",
  "Jenjang",
  "Tanggal Daftar",
  "Kode Referral Milik Akun",
  "Diajak Oleh (Kode Referral)",
  "UTM Source",
  "UTM Medium",
  "UTM Content",
  "Sudah Isi Asesmen",
  "Persetujuan Dihubungi",
  "Diperbarui",
];
const KOLOM_BAYAR = ["Kelas / Paket Terakhir", "Tanggal Bayar Pertama", "Total Dibayar"];

export const KOLOM_TAB: Record<TabSinkron, string[]> = {
  Aktif: [...KOLOM_UMUM, ...KOLOM_BAYAR, "Mentor"],
  "Pembeli Latihan": [...KOLOM_UMUM, ...KOLOM_BAYAR],
  "Belum Bayar": KOLOM_UMUM,
  "Belum Lengkap": KOLOM_UMUM,
};

export interface DataSinkron {
  users: {
    id: string;
    email: string;
    nama: string | null;
    no_wa: string | null;
    tingkat_kelas: string | null;
    sub_status: string | null;
    created_at: string;
    kode_referral: string | null;
    utm_source: string | null;
    dianonimkan_pada?: string | null;
  }[];
  peran: { user_id: string; role_type: string; status: string }[];
  /** HANYA yang status = 'berhasil'. */
  pembayaran: {
    user_id: string;
    item_type: string;
    item_id: string;
    jumlah: number | string;
    tanggal_lunas: string | null;
    dibuat_pada: string;
  }[];
  /** HANYA yang status_pembayaran = 'lunas'. */
  enrollment: {
    id: string;
    user_id: string;
    kelas_id: string;
    tanggal_daftar: string;
    sumber: string | null;
    nominal_dibayar: number | null;
    alasan_keluar: string | null;
    tanggal_keluar: string | null;
  }[];
  kelas: { id: string; nama: string }[];
  paket: { id: string; nama: string }[];
  leads: {
    user_id: string | null;
    no_wa: string;
    utm_source: string | null;
    utm_medium: string | null;
    utm_content: string | null;
    consent_wa: boolean;
  }[];
  asesmen: { user_id: string; utm_medium: string | null }[];
  mentor: { mentorId: string; enrollmentId: string }[];
  referral: { referrer_id: string; referee_id: string }[];
}

/** Akun yang perlu dicek manual; hanya jumlah, tidak ditulis ke sheet. */
export interface TidakMasuk {
  hanyaTryout: number;
  kelasTanpaEnrollment: number;
}

export type Sel = string | number;

const WIB = 7 * 3_600_000;
const isoWib = (iso: string | number | Date) => new Date(new Date(iso).getTime() + WIB).toISOString();
export const tanggalWib = (iso: string | null | undefined) => (iso ? isoWib(iso).slice(0, 10) : "");
export const waktuSinkron = (kini: Date) => `${isoWib(kini).slice(0, 16).replace("T", " ")} WIB`;

const JENJANG: Record<string, string> = {
  kelas_10: "Kelas 10",
  kelas_11: "Kelas 11",
  kelas_12: "Kelas 12",
  gap_year: "Gap Year",
  mahasiswa: "Mahasiswa",
};

function perKunci<T>(daftar: T[], kunci: (x: T) => string | null | undefined): Map<string, T[]> {
  const peta = new Map<string, T[]>();
  for (const x of daftar) {
    const k = kunci(x);
    if (!k) continue;
    const isi = peta.get(k);
    if (isi) isi.push(x);
    else peta.set(k, [x]);
  }
  return peta;
}

/** Satu orang paling banyak di satu tab: Aktif > Pembeli Latihan > Belum Bayar > Belum Lengkap. */
export function susunTab(data: DataSinkron, kini: Date): { tab: Record<TabSinkron, Sel[][]>; tidakMasuk: TidakMasuk } {
  const peran = perKunci(data.peran, (p) => p.user_id);
  const bayar = perKunci(data.pembayaran, (p) => p.user_id);
  const enrollment = perKunci(data.enrollment, (e) => e.user_id);
  const leadUser = perKunci(data.leads, (l) => l.user_id);
  const leadWa = perKunci(data.leads, (l) => nomorWa(l.no_wa));
  const asesmen = perKunci(data.asesmen, (a) => a.user_id);
  const mentor = perKunci(data.mentor, (m) => m.enrollmentId);
  const namaKelas = new Map(data.kelas.map((k) => [k.id, k.nama]));
  const namaPaket = new Map(data.paket.map((p) => [p.id, p.nama]));
  const namaUser = new Map(data.users.map((u) => [u.id, u.nama ?? ""]));
  const kodeUser = new Map(data.users.map((u) => [u.id, u.kode_referral ?? ""]));
  const pengajak = new Map(data.referral.map((r) => [r.referee_id, r.referrer_id]));
  const diperbarui = waktuSinkron(kini);
  const tidakMasuk: TidakMasuk = { hanyaTryout: 0, kelasTanpaEnrollment: 0 };

  const hasil: Record<TabSinkron, Sel[][]> = { Aktif: [], "Pembeli Latihan": [], "Belum Bayar": [], "Belum Lengkap": [] };

  for (const u of [...data.users].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))) {
    const email = u.email.toLowerCase();
    if (u.dianonimkan_pada || email.endsWith(AKHIRAN_AKUN_UJI) || email.endsWith("@anonim.invalid")) continue;
    const milik = peran.get(u.id) ?? [];
    if (milik.some((p) => p.role_type === "admin" || (p.role_type === "mentor" && p.status !== "rejected"))) continue;

    const lunas = bayar.get(u.id) ?? [];
    const adaBayarKelas = lunas.some((p) => p.item_type === "kelas");
    // Daftar manual (dibayar di luar website) tidak punya baris payments.
    const kelasBayar = (enrollment.get(u.id) ?? []).filter(
      (e) => e.alasan_keluar !== "refund" && (e.sumber === "manual" || adaBayarKelas),
    );

    if (adaBayarKelas && !enrollment.has(u.id)) tidakMasuk.kelasTanpaEnrollment++;

    let tab: TabSinkron;
    if (kelasBayar.length > 0) tab = "Aktif";
    else if (lunas.some((p) => p.item_type === "paket_latihan")) tab = "Pembeli Latihan";
    else if (lunas.length > 0) {
      // Ada pembayaran berhasil lain (tryout, atau kelas tanpa enrollment): bukan "belum bayar".
      if (lunas.every((p) => p.item_type === "tryout")) tidakMasuk.hanyaTryout++;
      continue;
    }
    else if (milik.length === 0) tab = "Belum Lengkap";
    else if (milik.some((p) => p.role_type === "student")) tab = "Belum Bayar";
    else continue;

    const wa = nomorWa(u.no_wa);
    const leads = [...(leadUser.get(u.id) ?? []), ...(wa ? (leadWa.get(wa) ?? []) : [])];
    const dariLead = (k: "utm_source" | "utm_medium" | "utm_content") => leads.find((l) => l[k])?.[k] ?? "";
    const isian = asesmen.get(u.id) ?? [];

    const baris: Sel[] = [
      u.email,
      u.nama ?? "",
      u.no_wa ?? "",
      JENJANG[u.tingkat_kelas ?? ""] ?? JENJANG[u.sub_status ?? ""] ?? "",
      tanggalWib(u.created_at),
      u.kode_referral ?? "",
      kodeUser.get(pengajak.get(u.id) ?? "") ?? "",
      u.utm_source || dariLead("utm_source"),
      dariLead("utm_medium") || (isian.find((a) => a.utm_medium)?.utm_medium ?? ""),
      dariLead("utm_content"),
      isian.length > 0 ? "Ya" : "Tidak",
      leads.some((l) => l.consent_wa) ? "Ya" : "Belum dicatat",
      diperbarui,
    ];

    if (tab === "Aktif" || tab === "Pembeli Latihan") {
      const manual = tab === "Aktif" ? kelasBayar.filter((e) => e.sumber === "manual") : [];
      const riwayat = [
        ...(tab === "Aktif" ? kelasBayar : []).map((e) => ({ pada: e.tanggal_daftar, nama: namaKelas.get(e.kelas_id) })),
        ...lunas
          .filter((p) => p.item_type === "paket_latihan")
          .map((p) => ({ pada: p.tanggal_lunas ?? p.dibuat_pada, nama: namaPaket.get(p.item_id) })),
      ].sort((a, b) => Date.parse(b.pada) - Date.parse(a.pada));
      const tanggalBayar = [
        ...lunas.map((p) => p.tanggal_lunas ?? p.dibuat_pada),
        ...manual.map((e) => e.tanggal_daftar),
      ].sort((a, b) => Date.parse(a) - Date.parse(b));
      const total =
        lunas.reduce((n, p) => n + Number(p.jumlah), 0) + manual.reduce((n, e) => n + (e.nominal_dibayar ?? 0), 0);
      baris.push(riwayat[0]?.nama ?? "", tanggalWib(tanggalBayar[0]), total);
    }

    if (tab === "Aktif") {
      const ids = kelasBayar
        .filter((e) => !e.tanggal_keluar)
        .flatMap((e) => (mentor.get(e.id) ?? []).map((m) => m.mentorId));
      baris.push([...new Set(ids)].map((id) => namaUser.get(id)).filter(Boolean).join(", "));
    }

    hasil[tab].push(baris);
  }
  return { tab: hasil, tidakMasuk };
}
