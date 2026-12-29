import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { semua } from "@/lib/sinkron/bacaData";
import { normalisasiNoWa } from "@/lib/shared/noWa";
import { NAMA_AKUN_DIHAPUS } from "@/lib/shared/akunDihapus";
import {
  alasanTakBisaHubungi,
  isiTemplat,
  samarkanNoWa,
  urlWa,
  type BarisCrm,
  type Segmen,
  type StatusKontak,
  type TemplatWa,
} from "@/lib/shared/crmLead";

/**
 * Data layer Analytics > Leads. Otorisasi di pemanggil (requireAdminAktif) DAN di
 * database (db/leads_crm.sql). Isi jawaban asesmen (input_data) tidak pernah dibaca.
 */

export const PER_HALAMAN = 25;
const HARI_BARU = 14;

type User = { id: string; nama: string | null; nama_panggilan: string | null; no_wa: string | null; notif_wa: boolean | null; created_at: string };
type Lead = { id: string; no_wa: string; nama: string | null; user_id: string | null; assessment_id: string | null; status: string; created_at: string };
type Asesmen = { id: string; user_id: string | null; jalur: string; nilai_akhir_label: string | null; created_at: string };
type Daftar = { user_id: string; kelas_id: string; status_pembayaran: string; tanggal_daftar: string };
type Bayar = { user_id: string; item_type: string; item_id: string; status: string; dibuat_pada: string };
type Kontak = { user_id: string | null; lead_id: string | null; status_kontak: StatusKontak; catatan: string | null; dihubungi_terakhir: string | null };

export interface Orang extends BarisCrm {
  userId: string | null;
  leadId: string | null;
  noWa: string | null;
  sapaan: string;
  kelas: { id: string; nama: string } | null;
  dibuat: string;
  punyaAsesmen: boolean;
  sudahBeli: boolean;
}

const terbaru = <T>(daftar: T[], waktu: (t: T) => string): T | undefined =>
  daftar.reduce<T | undefined>((a, b) => (!a || Date.parse(waktu(b)) > Date.parse(waktu(a)) ? b : a), undefined);

function kelompokkan<T>(daftar: T[], kunci: (t: T) => string | null): Map<string, T[]> {
  const hasil = new Map<string, T[]>();
  for (const t of daftar) {
    const k = kunci(t);
    if (!k) continue;
    const isi = hasil.get(k);
    if (isi) isi.push(t);
    else hasil.set(k, [t]);
  }
  return hasil;
}

const STATUS_LEAD_LAMA: Record<string, StatusKontak> = { dihubungi: "sudah_dihubungi", tidak_tertarik: "tidak_tertarik" };

/** Semua siswa (akun) plus lead yang belum punya akun, terbaru duluan. */
export async function muatOrang(): Promise<Orang[]> {
  const [users, peran, leads, asesmen, daftar, bayar, kelas, kontak] = await Promise.all([
    semua<User>("users", "id, nama, nama_panggilan, no_wa, notif_wa, created_at"),
    semua<{ user_id: string; role_type: string }>("user_roles", "user_id, role_type"),
    semua<Lead>("leads", "id, no_wa, nama, user_id, assessment_id, status, created_at"),
    semua<Asesmen>("assessments", "id, user_id, jalur, nilai_akhir_label, created_at"),
    semua<Daftar>("enrollments", "user_id, kelas_id, status_pembayaran, tanggal_daftar"),
    semua<Bayar>("payments", "user_id, item_type, item_id, status, dibuat_pada"),
    semua<{ id: string; nama: string }>("kelas", "id, nama"),
    semua<Kontak>("kontak_lead", "user_id, lead_id, status_kontak, catatan, dihubungi_terakhir"),
  ]);

  const peranUser = kelompokkan(peran, (p) => p.user_id);
  const asesmenUser = kelompokkan(asesmen, (a) => a.user_id);
  const asesmenId = new Map(asesmen.map((a) => [a.id, a]));
  const daftarUser = kelompokkan(daftar, (d) => d.user_id);
  const bayarUser = kelompokkan(bayar, (b) => b.user_id);
  const namaKelas = new Map(kelas.map((k) => [k.id, k.nama]));
  const kontakUser = new Map(kontak.filter((k) => k.user_id).map((k) => [k.user_id!, k]));
  const kontakLead = new Map(kontak.filter((k) => k.lead_id).map((k) => [k.lead_id!, k]));

  // Lead digabung ke akun lewat user_id, lalu nomor. Akun admin/mentor tanpa peran siswa ikut menelan leadnya.
  const userPerNomor = new Map<string, string>();
  for (const u of users) {
    const no = normalisasiNoWa(u.no_wa);
    if (no) userPerNomor.set(no, u.id);
  }
  const idUser = new Set(users.map((u) => u.id));
  const leadUser = kelompokkan(leads, (l) => (l.user_id && idUser.has(l.user_id) ? l.user_id : (userPerNomor.get(l.no_wa) ?? null)));
  const leadTerpakai = new Set([...leadUser.values()].flat().map((l) => l.id));

  const susun = (p: {
    user: User | null;
    milik: Lead[];
    nama: string;
    noWa: string | null;
    dibuat: string;
    asesmen: Asesmen[];
  }): Orang => {
    const id = p.user?.id ?? "";
    const catatanKontak = [kontakUser.get(id), ...p.milik.map((l) => kontakLead.get(l.id))].filter((k): k is Kontak => !!k);
    const utama = catatanKontak[0];
    const berhenti = catatanKontak.some((k) => k.status_kontak === "minta_berhenti");
    const leadLama = terbaru(p.milik, (l) => l.created_at);
    const hasil = terbaru(p.asesmen, (a) => a.created_at);
    const daftarnya = daftarUser.get(id) ?? [];
    const bayarnya = bayarUser.get(id) ?? [];
    // {kelas}: pembayaran kelas yang menunggu dulu, lalu pendaftaran terakhir.
    const kelasId =
      terbaru(bayarnya.filter((b) => b.item_type === "kelas" && b.status === "menunggu"), (b) => b.dibuat_pada)?.item_id ??
      terbaru(daftarnya, (d) => d.tanggal_daftar)?.kelas_id;
    const notifWaMati = p.user?.notif_wa === false;
    return {
      kunci: p.user ? `u:${p.user.id}` : `l:${p.milik[0].id}`,
      userId: p.user?.id ?? null,
      leadId: p.user ? null : p.milik[0].id,
      nama: p.nama,
      sapaan: p.user?.nama_panggilan?.trim() || p.nama.split(/\s+/)[0] || "kak",
      noWa: p.noWa,
      noWaSamar: p.noWa ? samarkanNoWa(p.noWa) : null,
      jalur: hasil?.jalur.toUpperCase() ?? null,
      labelHasil: hasil?.nilai_akhir_label ?? null,
      status: berhenti
        ? "minta_berhenti"
        : (utama?.status_kontak ?? STATUS_LEAD_LAMA[leadLama?.status ?? ""] ?? "belum_dihubungi"),
      catatan: utama?.catatan ?? null,
      dihubungiTerakhir: utama?.dihubungi_terakhir ?? null,
      notifWaMati,
      kelas: kelasId && namaKelas.has(kelasId) ? { id: kelasId, nama: namaKelas.get(kelasId)! } : null,
      dibuat: p.dibuat,
      punyaAsesmen: p.asesmen.length > 0,
      sudahBeli: daftarnya.some((d) => d.status_pembayaran === "lunas") || bayarnya.some((b) => b.status === "berhasil"),
    };
  };

  const asesmenLead = (milik: Lead[]) =>
    milik.flatMap((l) => (l.assessment_id && asesmenId.has(l.assessment_id) ? [asesmenId.get(l.assessment_id)!] : []));

  const dariAkun = users
    .filter((u) => {
      const r = (peranUser.get(u.id) ?? []).map((p) => p.role_type);
      return u.nama !== NAMA_AKUN_DIHAPUS && (r.length === 0 || r.includes("student"));
    })
    .map((u) => {
      const milik = leadUser.get(u.id) ?? [];
      return susun({
        user: u,
        milik,
        nama: u.nama?.trim() || "",
        noWa: normalisasiNoWa(u.no_wa),
        dibuat: u.created_at,
        asesmen: [...(asesmenUser.get(u.id) ?? []), ...asesmenLead(milik)],
      });
    });
  const dariLead = leads
    .filter((l) => !leadTerpakai.has(l.id) && l.nama !== NAMA_AKUN_DIHAPUS)
    .map((l) =>
      susun({ user: null, milik: [l], nama: l.nama?.trim() || "", noWa: normalisasiNoWa(l.no_wa), dibuat: l.created_at, asesmen: asesmenLead([l]) }),
    );

  return [...dariAkun, ...dariLead].sort((a, b) => Date.parse(b.dibuat) - Date.parse(a.dibuat));
}

const cocokSegmen: Record<Segmen, (o: Orang) => boolean> = {
  semua: () => true,
  belum_lengkap: (o) => o.userId !== null && !o.noWa,
  baru: (o) => Date.now() - Date.parse(o.dibuat) <= HARI_BARU * 86_400_000,
  asesmen: (o) => o.punyaAsesmen,
  beli: (o) => o.sudahBeli,
};

const keBaris = (o: Orang): BarisCrm => ({
  kunci: o.kunci,
  nama: o.nama,
  noWaSamar: o.noWaSamar,
  jalur: o.jalur,
  labelHasil: o.labelHasil,
  status: o.status,
  catatan: o.catatan,
  dihubungiTerakhir: o.dihubungiTerakhir,
  notifWaMati: o.notifWaMati,
});

export async function daftarCrm(filter: { segmen: Segmen; status: StatusKontak | null; q: string; halaman: number }) {
  const q = filter.q.trim().toLowerCase();
  const cocok = (await muatOrang()).filter(
    (o) => cocokSegmen[filter.segmen](o) && (!filter.status || o.status === filter.status) && (!q || o.nama.toLowerCase().includes(q)),
  );
  const jumlahHalaman = Math.max(1, Math.ceil(cocok.length / PER_HALAMAN));
  const halaman = Math.min(Math.max(1, filter.halaman), jumlahHalaman);
  return {
    items: cocok.slice((halaman - 1) * PER_HALAMAN, halaman * PER_HALAMAN).map(keBaris),
    total: cocok.length,
    halaman,
    jumlahHalaman,
  };
}

export async function daftarTemplat(): Promise<TemplatWa[]> {
  const { data, error } = await supabaseServer.from("templat_wa").select("kode, nama, isi, aktif, urutan").order("urutan").order("kode");
  if (error) throw new Error(`Baca templat_wa gagal: ${error.code}`);
  return (data ?? []) as TemplatWa[];
}

function tautanUntuk(kode: string, o: Orang): string {
  const dasar = (process.env.APP_BASE_URL || "https://dimentoring.id").replace(/\/$/, "");
  if (kode === "belum_lengkap") return `${dasar}/lengkapi-profil`;
  if (kode === "belum_bayar") return o.kelas ? `${dasar}/program/kelas/${o.kelas.id}` : `${dasar}/dashboard`;
  return dasar;
}

type Hasil<T> = ({ ok: true } & T) | { ok: false; status: number; error: string };

export async function ubahKontak(
  adminId: string,
  aksi: "hubungi" | "ubah",
  orang: { userId: string | null; leadId: string | null },
  perubahan: { status?: StatusKontak; catatan?: string } = {},
): Promise<Hasil<{ statusKontak: StatusKontak }>> {
  const { data, error } = await supabaseServer.rpc("kontak_lead_ubah", {
    p_admin: adminId,
    p_aksi: aksi,
    p_user: orang.userId,
    p_lead: orang.leadId,
    p_status: perubahan.status ?? null,
    p_catatan: perubahan.catatan ?? null,
  });
  if (error) {
    console.error("[crm] kontak_lead_ubah gagal:", error);
    return { ok: false, status: error.code === "42501" ? 403 : 500, error: "Gagal menyimpan. Coba lagi nanti." };
  }
  const r = data as { hasil: string; status?: StatusKontak };
  if (r.hasil === "berhenti") return { ok: false, status: 409, error: "Siswa ini tidak boleh dihubungi." };
  if (r.hasil !== "ok") return { ok: false, status: 404, error: "Data tidak ditemukan." };
  return { ok: true, statusKontak: r.status! };
}

/** Susun tautan wa.me untuk satu orang; status dicatat dulu, tautan diberikan hanya bila berhasil. */
export async function hubungi(adminId: string, kunci: string, kode: string): Promise<Hasil<{ url: string; statusKontak: StatusKontak }>> {
  const [orang, templat] = await Promise.all([muatOrang(), daftarTemplat()]);
  const o = orang.find((x) => x.kunci === kunci);
  const t = templat.find((x) => x.kode === kode && x.aktif);
  if (!o) return { ok: false, status: 404, error: "Data tidak ditemukan." };
  if (!t) return { ok: false, status: 400, error: "Templat tidak ditemukan atau nonaktif." };
  const alasan = alasanTakBisaHubungi(o);
  if (alasan) return { ok: false, status: 409, error: alasan };

  const pesan = isiTemplat(t.isi, { nama: o.sapaan, kelas: o.kelas?.nama ?? "kelas bimbingan", tautan: tautanUntuk(kode, o) });
  const catat = await ubahKontak(adminId, "hubungi", o);
  if (!catat.ok) return catat;
  return { ok: true, url: urlWa(o.noWa!, pesan), statusKontak: catat.statusKontak };
}
