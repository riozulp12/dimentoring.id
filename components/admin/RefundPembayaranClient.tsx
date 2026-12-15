"use client";

import { useState } from "react";
import Button from "@/components/ui/Button";
import Modal from "@/components/ui/Modal";
import { formatRupiah } from "@/lib/shared/paymentLabels";
import {
  CATATAN_ADMIN_MAKS,
  LABEL_ITEM_REFUND,
  LABEL_JENIS_ANOMALI,
  type AnomaliItem,
  type JenisRefund,
  type PermintaanRefundItem,
} from "@/lib/shared/refund";

/**
 * "Refund dan anomali pembayaran" (Admin). Alur refund: siswa mengajukan -> Admin mengecek di sini -> Admin mentransfer
 * MANUAL di luar aplikasi (Mayar tidak punya fitur refund) -> Admin menandai selesai. Aplikasi hanya mencatat keputusan
 * dan status transfer; untuk Paket Latihan, persetujuan langsung mencabut aksesnya.
 */

const fmtTanggal = (iso: string) =>
  new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });

const LABEL_STATUS: Record<string, string> = {
  diajukan: "Menunggu dicek",
  disetujui: "Disetujui, menunggu transfer",
  ditolak: "Ditolak",
  selesai: "Selesai",
};

type Dialog =
  | { tipe: "putuskan"; item: PermintaanRefundItem }
  | { tipe: "selesai"; item: PermintaanRefundItem }
  | { tipe: "anomali"; item: AnomaliItem }
  | null;

async function kirim(isi: Record<string, unknown>): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const res = await fetch("/api/admin/refund-pembayaran", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(isi),
    });
    const json = (await res.json().catch(() => null)) as { success?: boolean; error?: string } | null;
    if (res.ok && json?.success) return { ok: true };
    return { ok: false, error: json?.error ?? "Gagal menyimpan. Coba lagi nanti." };
  } catch {
    return { ok: false, error: "Gagal menyimpan. Coba lagi nanti." };
  }
}

export default function RefundPembayaranClient({
  refund,
  anomali,
}: {
  refund: PermintaanRefundItem[] | null;
  anomali: AnomaliItem[] | null;
}) {
  const [tab, setTab] = useState<"refund" | "anomali">("refund");
  const [daftarRefund, setDaftarRefund] = useState<PermintaanRefundItem[]>(refund ?? []);
  const [daftarAnomali, setDaftarAnomali] = useState<AnomaliItem[]>(anomali ?? []);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [setujui, setSetujui] = useState(true);
  const [jenis, setJenis] = useState<JenisRefund>("kesalahan_kami");
  const [jumlah, setJumlah] = useState("");
  const [catatan, setCatatan] = useState("");
  const [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);

  const perluTindakan = daftarRefund.filter((r) => r.status === "diajukan" || r.status === "disetujui").length;
  const anomaliTerbuka = daftarAnomali.filter((a) => a.selesaiPada === null).length;

  function bukaDialog(d: Exclude<Dialog, null>) {
    setDialog(d);
    setGalat(null);
    setCatatan("");
    setSetujui(true);
    setJenis("kesalahan_kami");
    setJumlah(d.tipe === "putuskan" ? String(d.item.jumlahBayar) : "");
  }

  async function simpan() {
    if (!dialog) return;
    setSibuk(true);
    setGalat(null);
    let hasil;
    if (dialog.tipe === "putuskan") {
      hasil = await kirim(
        setujui
          ? { aksi: "putuskan", permintaanId: dialog.item.id, setujui: true, jenis, jumlahDana: Number(jumlah), catatan }
          : { aksi: "putuskan", permintaanId: dialog.item.id, setujui: false, catatan },
      );
    } else if (dialog.tipe === "selesai") {
      hasil = await kirim({ aksi: "selesai", permintaanId: dialog.item.id, catatan });
    } else {
      hasil = await kirim({ aksi: "anomali_selesai", anomaliId: dialog.item.id, catatan });
    }
    setSibuk(false);
    if (!hasil.ok) {
      setGalat(hasil.error);
      return;
    }
    const sekarang = new Date().toISOString();
    if (dialog.tipe === "putuskan") {
      const id = dialog.item.id;
      setDaftarRefund((prev) =>
        prev.map((r) =>
          r.id !== id
            ? r
            : setujui
              ? {
                  ...r,
                  status: "disetujui",
                  jenisRefund: jenis,
                  jumlahDana: Number(jumlah),
                  alasanAdmin: catatan.trim() || null,
                  eksekusiManualDiperlukan: r.itemType === "kelas",
                }
              : { ...r, status: "ditolak", alasanAdmin: catatan.trim() || null },
        ),
      );
    } else if (dialog.tipe === "selesai") {
      const id = dialog.item.id;
      setDaftarRefund((prev) => prev.map((r) => (r.id === id ? { ...r, status: "selesai", transferCatatan: catatan.trim() || null } : r)));
    } else {
      const id = dialog.item.id;
      setDaftarAnomali((prev) => prev.map((a) => (a.id === id ? { ...a, selesaiPada: sekarang, catatanSelesai: catatan.trim() || null } : a)));
    }
    setDialog(null);
  }

  const kelasPerluManual = daftarRefund.filter((r) => r.status === "disetujui" && r.itemType === "kelas").length;

  return (
    <div className="flex flex-col gap-4">
      <div role="tablist" className="flex gap-2">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "refund"}
          onClick={() => setTab("refund")}
          className={`rounded-full px-4 py-1.5 text-sm font-medium ${tab === "refund" ? "bg-[#081EEA] text-white" : "bg-gray-100 text-black"}`}
        >
          Permintaan refund ({perluTindakan})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "anomali"}
          onClick={() => setTab("anomali")}
          className={`rounded-full px-4 py-1.5 text-sm font-medium ${tab === "anomali" ? "bg-[#081EEA] text-white" : "bg-gray-100 text-black"}`}
        >
          Anomali pembayaran ({anomaliTerbuka})
        </button>
      </div>

      {tab === "refund" && (
        <section aria-label="Permintaan refund" className="flex flex-col gap-3">
          <p className="rounded-[12px] bg-amber-50 px-4 py-3 text-sm text-amber-800">
            Uang dikembalikan lewat transfer manual di luar aplikasi (Mayar tidak punya fitur refund). Aplikasi hanya mencatat. Pembayaran
            Paket Latihan yang disetujui langsung mencabut aksesnya.
          </p>
          {kelasPerluManual > 0 && (
            <p role="alert" className="rounded-[12px] bg-[#FFEBEB] px-4 py-3 text-sm text-[#E70A0A]">
              Pembatalan kelas dikerjakan manual (SQL): {kelasPerluManual} permintaan kelas sudah disetujui tetapi pendaftarannya belum
              dibatalkan oleh aplikasi.
            </p>
          )}
          {refund === null && (
            <p role="alert" className="text-sm text-[#E70A0A]">
              Gagal memuat antrean refund. Muat ulang halaman ini.
            </p>
          )}
          {refund !== null && daftarRefund.length === 0 && (
            <div className="rounded-[20px] border-[0.8px] border-[#E3E3E3] bg-white px-5 py-12 text-center text-base text-[#7E7C7C]">
              Belum ada permintaan refund.
            </div>
          )}
          {daftarRefund.map((r) => (
            <article key={r.id} className="flex flex-col gap-2 rounded-[20px] border-[0.8px] border-[#E3E3E3] bg-white px-5 py-4 sm:px-6">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-base font-semibold text-black">
                    {r.namaSiswa} · {r.namaItem}
                  </p>
                  <p className="text-sm text-[#7E7C7C]">
                    {LABEL_ITEM_REFUND[r.itemType]} · {formatRupiah(r.jumlahBayar)} · diajukan {fmtTanggal(r.dibuatPada)} · order {r.orderId || "-"}
                  </p>
                </div>
                <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-black">{LABEL_STATUS[r.status]}</span>
              </div>
              <p className="text-sm text-black">Alasan siswa: {r.alasanSiswa}</p>
              {r.status !== "diajukan" && (
                <p className="text-sm text-[#7E7C7C]">
                  {r.status === "ditolak"
                    ? `Alasan penolakan: ${r.alasanAdmin ?? "-"}`
                    : `${r.jenisRefund === "kesalahan_kami" ? "Kesalahan kami" : "Lainnya"} · dana ${formatRupiah(r.jumlahDana ?? 0)}${r.alasanAdmin ? ` · ${r.alasanAdmin}` : ""}${r.transferCatatan ? ` · transfer: ${r.transferCatatan}` : ""}`}
                </p>
              )}
              {r.status === "disetujui" && r.itemType === "kelas" && (
                <p className="text-sm font-medium text-[#E70A0A]">Pembatalan kelas dikerjakan manual (SQL).</p>
              )}
              {r.status === "diajukan" && (
                <div>
                  <Button size="sm" onClick={() => bukaDialog({ tipe: "putuskan", item: r })}>
                    Putuskan
                  </Button>
                </div>
              )}
              {r.status === "disetujui" && (
                <div>
                  <Button size="sm" onClick={() => bukaDialog({ tipe: "selesai", item: r })}>
                    Tandai selesai transfer
                  </Button>
                </div>
              )}
            </article>
          ))}
        </section>
      )}

      {tab === "anomali" && (
        <section aria-label="Anomali pembayaran" className="flex flex-col gap-3">
          {anomali === null && (
            <p role="alert" className="text-sm text-[#E70A0A]">
              Gagal memuat anomali pembayaran. Muat ulang halaman ini.
            </p>
          )}
          {anomali !== null && daftarAnomali.length === 0 && (
            <div className="rounded-[20px] border-[0.8px] border-[#E3E3E3] bg-white px-5 py-12 text-center text-base text-[#7E7C7C]">
              Tidak ada anomali pembayaran.
            </div>
          )}
          {daftarAnomali.map((a) => (
            <article key={a.id} className="flex flex-col gap-2 rounded-[20px] border-[0.8px] border-[#E3E3E3] bg-white px-5 py-4 sm:px-6">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="text-base font-semibold text-black">{LABEL_JENIS_ANOMALI[a.jenis] ?? a.jenis}</p>
                <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-black">
                  {a.selesaiPada ? "Selesai" : "Perlu dicek"}
                </span>
              </div>
              <p className="text-sm text-[#7E7C7C]">
                Order {a.orderId || "-"} · tercatat {fmtTanggal(a.dibuatPada)}
              </p>
              {a.catatan && <p className="text-sm text-black">{a.catatan}</p>}
              {a.selesaiPada && <p className="text-sm text-[#7E7C7C]">Catatan penyelesaian: {a.catatanSelesai ?? "-"}</p>}
              {!a.selesaiPada && (
                <div>
                  <Button size="sm" variant="secondary" onClick={() => bukaDialog({ tipe: "anomali", item: a })}>
                    Tandai selesai
                  </Button>
                </div>
              )}
            </article>
          ))}
        </section>
      )}

      <Modal open={dialog !== null} onClose={() => (sibuk ? undefined : setDialog(null))} labelledBy="judul-dialog-refund">
        {dialog && (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void simpan();
            }}
          >
            <h2 id="judul-dialog-refund" className="text-lg font-semibold text-black">
              {dialog.tipe === "putuskan" ? "Putuskan permintaan refund" : dialog.tipe === "selesai" ? "Tandai selesai transfer" : "Tandai anomali selesai"}
            </h2>
            {dialog.tipe === "putuskan" && (
              <>
                <fieldset className="flex gap-4 text-sm">
                  <label className="flex items-center gap-1.5">
                    <input type="radio" name="keputusan" checked={setujui} onChange={() => setSetujui(true)} /> Setujui
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input type="radio" name="keputusan" checked={!setujui} onChange={() => setSetujui(false)} /> Tolak
                  </label>
                </fieldset>
                {setujui && (
                  <>
                    <label className="flex flex-col gap-1 text-sm font-medium text-black">
                      Jenis refund
                      <select
                        value={jenis}
                        onChange={(e) => setJenis(e.target.value as JenisRefund)}
                        className="rounded-[12px] border-[0.8px] border-[#E3E3E3] px-3 py-2 text-sm font-normal"
                      >
                        <option value="kesalahan_kami">Kesalahan kami / bayar ganda (refund penuh)</option>
                        <option value="lainnya">Lainnya</option>
                      </select>
                    </label>
                    <label className="flex flex-col gap-1 text-sm font-medium text-black">
                      Jumlah dana yang ditransfer (Rp)
                      <input
                        type="number"
                        min={1}
                        max={dialog.item.jumlahBayar}
                        value={jumlah}
                        onChange={(e) => setJumlah(e.target.value)}
                        className="rounded-[12px] border-[0.8px] border-[#E3E3E3] px-3 py-2 text-sm font-normal"
                      />
                      <span className="text-xs font-normal text-[#7E7C7C]">Dibayar {formatRupiah(dialog.item.jumlahBayar)}.</span>
                    </label>
                    {dialog.item.itemType === "kelas" && (
                      <p className="text-xs text-[#E70A0A]">Pembatalan kelas dikerjakan manual (SQL); menyetujui di sini tidak membatalkan pendaftaran.</p>
                    )}
                  </>
                )}
              </>
            )}
            <label className="flex flex-col gap-1 text-sm font-medium text-black">
              {dialog.tipe === "putuskan" && !setujui ? "Alasan penolakan (wajib, dibaca siswa)" : "Catatan"}
              <textarea
                value={catatan}
                maxLength={CATATAN_ADMIN_MAKS}
                rows={3}
                onChange={(e) => setCatatan(e.target.value)}
                className="rounded-[12px] border-[0.8px] border-[#E3E3E3] px-3 py-2 text-sm font-normal"
              />
            </label>
            {galat && (
              <p role="alert" className="text-sm text-[#E70A0A]">
                {galat}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" disabled={sibuk} onClick={() => setDialog(null)}>
                Batal
              </Button>
              <Button type="submit" size="sm" disabled={
                  sibuk ||
                  (dialog.tipe === "putuskan" && !setujui && catatan.trim() === "") ||
                  (dialog.tipe === "putuskan" && setujui && !(Math.round(Number(jumlah) * 100) / 100 >= 1))
                }>
                {sibuk ? "Menyimpan..." : "Simpan"}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
