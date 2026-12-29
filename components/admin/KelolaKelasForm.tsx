"use client";

import { useCallback, useState, type FormEvent } from "react";
import InputField from "@/components/ui/InputField";
import Button from "@/components/ui/Button";
import type { JadwalEntry, KelasListItem, MentorOption, SubtesOption } from "@/lib/admin/getKelolaKelasData";
import { hitungKapasitasKelas } from "@/lib/shared/kapasitasKelas";
import {
  PROGRAM_KATEGORI_LABEL,
  PROGRAM_KATEGORI_ORDER,
  MODE_PEMBELAJARAN_LABEL,
  JUMLAH_SESI_DEFAULT,
} from "@/lib/shared/kelasLabels";
import { formatRupiah, hitungHargaSetelahDiskon } from "@/lib/shared/kelasDiskon";
import { cekDiskonAman } from "@/lib/shared/marginKelas";
import { teksPratinjauHargaKartu } from "@/lib/shared/pratinjauHargaKelas";
import {
  petaMentorPerSubtes,
  subtesTanpaMentor,
  subtesUnikDariPasangan,
  susunPasangan,
} from "@/lib/shared/mentorPerSubtes";

/**
 * Form Tambah/Edit Kelas — SATU komponen dipakai kedua mode (initialKelas
 * ada = edit, tidak ada = tambah), PRD Bagian 7.5/7.5.3/7.5.4. Subtes
 * multi-select (checklist) — tiap Subtes yang dicentang WAJIB dipasangkan
 * minimal SATU Mentor spesifik, dan boleh BEBERAPA (chip + "+ Tambah mentor" di
 * baris yang sama, kelas_subtes_mentor); pilihan mentor difilter dinamis (cuma
 * mentor aktif yang mapel_dasar/subtes-nya cocok dengan Subtes baris itu). Kalau TIDAK ADA Subtes dicentang sama sekali
 * (kelas Konsultasi/Pendampingan Mahasiswa yang tidak terikat mapel), fallback
 * ke checklist Mentor generik (semua mentor aktif, tanpa cross-check subtes).
 * Jadwal bisa lebih dari satu slot (hari + jam masing-masing lewat picker).
 */

const PROGRAM_KATEGORI_OPTIONS = PROGRAM_KATEGORI_ORDER.map((value) => ({
  label: PROGRAM_KATEGORI_LABEL[value],
  value,
}));

const TINGKAT_KELAS_OPTIONS = [
  { label: "Kelas 10", value: "kelas_10" },
  { label: "Kelas 11", value: "kelas_11" },
  { label: "Kelas 12", value: "kelas_12" },
  { label: "Gap Year", value: "gap_year" },
];

const TIPE_KELAS_OPTIONS = [
  { label: "Private", value: "private" },
  { label: "Semi-Private", value: "semi_private" },
  { label: "Grouping", value: "grouping" },
];

const MODE_PEMBELAJARAN_OPTIONS = [
  { label: MODE_PEMBELAJARAN_LABEL.online, value: "online" },
  { label: MODE_PEMBELAJARAN_LABEL.offline, value: "offline" },
];

const HARI_OPTIONS = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"].map((h) => ({
  label: h,
  value: h,
}));

function isValidUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export default function KelolaKelasForm({
  subtesOptions,
  mentorOptions,
  initialKelas,
  onSuccess,
  onCancel,
}: {
  subtesOptions: SubtesOption[];
  mentorOptions: MentorOption[];
  initialKelas?: KelasListItem;
  onSuccess: (kelas: KelasListItem) => void;
  onCancel: () => void;
}) {
  const [nama, setNama] = useState(initialKelas?.nama ?? "");
  const [programKategori, setProgramKategori] = useState(initialKelas?.programKategori ?? "");
  const [tingkatKelas, setTingkatKelas] = useState(initialKelas?.tingkatKelas ?? "");
  const [tipeKelas, setTipeKelas] = useState(initialKelas?.tipeKelas ?? "");
  const [modePembelajaran, setModePembelajaran] = useState(initialKelas?.modePembelajaran ?? "online");
  const [jumlahSesi, setJumlahSesi] = useState(
    initialKelas ? String(initialKelas.jumlahSesi) : String(JUMLAH_SESI_DEFAULT.online),
  );
  // Sekali Admin ubah manual, berhenti auto-switch default Jumlah Sesi tiap
  // ganti Mode Pembelajaran (instruksi: "TETAP BISA diubah manual, jangan di-lock").
  const [jumlahSesiTouched, setJumlahSesiTouched] = useState(false);
  // Offline: SATU Subtes saja (tanpa pairing Mentor, mentor otomatis
  // di-assign berdasar jarak terdekat waktu checkout) — prefill dari
  // kelas.subtes_id lama kalau kelas ini memang offline (subtesMentorPairs
  // pasti kosong untuk kelas offline).
  const [offlineSubtesId, setOfflineSubtesId] = useState(
    initialKelas?.modePembelajaran === "offline" ? (initialKelas?.subtesId ?? "") : "",
  );
  const [selectedSubtesIds, setSelectedSubtesIds] = useState<string[]>(
    subtesUnikDariPasangan(initialKelas?.subtesMentorPairs ?? []),
  );
  // subtesId -> SEMUA mentor tersimpan (kelas_subtes_mentor boleh >1 baris per kelas+subtes).
  const [subtesMentorMap, setSubtesMentorMap] = useState<Record<string, string[]>>(
    petaMentorPerSubtes(initialKelas?.subtesMentorPairs ?? []),
  );
  // Nama mentor tersimpan tetap tampil di chip walau sudah tidak ada di daftar pilihan
  // (mis. nonaktif / tidak lagi mengampu subtes itu) — jangan jadi "-".
  const namaMentorTersimpan = new Map((initialKelas?.subtesMentorPairs ?? []).map((p) => [p.mentorId, p.mentorNama]));
  const namaMentor = (id: string) => mentorOptions.find((m) => m.id === id)?.nama ?? namaMentorTersimpan.get(id) ?? "-";
  // Fallback TANPA subtes tertentu (Konsultasi/Pendampingan Mahasiswa) — cuma
  // relevan kalau selectedSubtesIds kosong, prefill dari mentorIds lama HANYA
  // kalau kelas ini memang tidak punya pairing (edit kelas lama).
  const [generalMentorIds, setGeneralMentorIds] = useState<string[]>(
    (initialKelas?.subtesMentorPairs.length ?? 0) === 0 ? (initialKelas?.mentorIds ?? []) : [],
  );
  const [kapasitas, setKapasitas] = useState(initialKelas && initialKelas.kapasitas !== null ? String(initialKelas.kapasitas) : "");
  const [harga, setHarga] = useState(initialKelas ? String(initialKelas.harga) : "");
  // Diskon OPSIONAL (0-100%) — kosong = tanpa diskon, tampilan harga publik
  // tetap seperti biasa (lihat components/program/KelasCardMeta.tsx).
  const [diskonPersen, setDiskonPersen] = useState(
    initialKelas && initialKelas.diskonPersen > 0 ? String(initialKelas.diskonPersen) : "",
  );
  const [hargaCoret, setHargaCoret] = useState(initialKelas?.hargaCoret ? String(initialKelas.hargaCoret) : "");
  const [diskonError, setDiskonError] = useState<string | null>(null);
  const [jadwalEntries, setJadwalEntries] = useState<JadwalEntry[]>(initialKelas?.jadwalEntries ?? []);
  const [jadwalPilihSiswa, setJadwalPilihSiswa] = useState(initialKelas?.jadwalPilihSiswa ?? false);
  const [tampilDiKatalog, setTampilDiKatalog] = useState(initialKelas?.tampilDiKatalog ?? true);
  const [pendaftaranDitutup, setPendaftaranDitutup] = useState(initialKelas?.pendaftaranDitutup ?? false);
  const [linkMeet, setLinkMeet] = useState(initialKelas?.linkMeet ?? "");
  const [linkMeetError, setLinkMeetError] = useState<string | null>(null);
  const [linkLynkid, setLinkLynkid] = useState(initialKelas?.linkLynkid ?? "");
  const [linkLynkidError, setLinkLynkidError] = useState<string | null>(null);
  const [deskripsi, setDeskripsi] = useState(initialKelas?.deskripsi ?? "");
  const [isGeneratingDeskripsi, setIsGeneratingDeskripsi] = useState(false);
  const [deskripsiError, setDeskripsiError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Cocokkan mentor lewat mapel_dasar (mapel serumpun, mis. Literasi B.
  // Indonesia <-> B. Indonesia) kalau Subtes yang dipilih punya mapel_dasar;
  // fallback ke subtes_id persis sama kalau subtes itu belum dikelompokkan
  // (mapel_dasar NULL) — lihat CLAUDE.md/PRD Bagian 13 (subtes.mapel_dasar).
  const mentorCocokSubtes = useCallback(
    (mentor: MentorOption, targetSubtesId: string): boolean => {
      const targetMapelDasar = subtesOptions.find((s) => s.id === targetSubtesId)?.mapelDasar ?? null;
      if (targetMapelDasar) return mentor.mapelDasarList.includes(targetMapelDasar);
      return mentor.subtesIds.includes(targetSubtesId);
    },
    [subtesOptions],
  );

  const mentorOptionsBySubtes = useCallback(
    (targetSubtesId: string) =>
      mentorOptions
        .filter((m) => mentorCocokSubtes(m, targetSubtesId))
        .map((m) => ({ label: m.nama, value: m.id })),
    [mentorOptions, mentorCocokSubtes],
  );

  function handleModePembelajaranChange(value: string) {
    setModePembelajaran(value);
    // Kelas offline belum mendapat Pilihan Jadwal (PRD 7.5.8, v1).
    if (value === "offline") setJadwalPilihSiswa(false);
    if (!jumlahSesiTouched) {
      setJumlahSesi(String(JUMLAH_SESI_DEFAULT[value] ?? JUMLAH_SESI_DEFAULT.online));
    }
  }

  function toggleSubtes(subtesIdValue: string) {
    setSelectedSubtesIds((prev) =>
      prev.includes(subtesIdValue) ? prev.filter((id) => id !== subtesIdValue) : [...prev, subtesIdValue],
    );
    // Buang pasangan mentornya juga begitu Subtes di-uncheck — kalau di-check
    // ulang nanti, Admin pilih lagi mentornya dari awal (baris kosong).
    setSubtesMentorMap((prev) => {
      if (!(subtesIdValue in prev)) return prev;
      const next = { ...prev };
      delete next[subtesIdValue];
      return next;
    });
  }

  function tambahMentorSubtes(subtesIdValue: string, mentorIdValue: string) {
    if (!mentorIdValue) return;
    setSubtesMentorMap((prev) => {
      const daftar = prev[subtesIdValue] ?? [];
      if (daftar.includes(mentorIdValue)) return prev; // tanpa duplikat
      return { ...prev, [subtesIdValue]: [...daftar, mentorIdValue] };
    });
  }

  function lepasMentorSubtes(subtesIdValue: string, mentorIdValue: string) {
    setSubtesMentorMap((prev) => ({
      ...prev,
      [subtesIdValue]: (prev[subtesIdValue] ?? []).filter((id) => id !== mentorIdValue),
    }));
  }

  function toggleGeneralMentor(mentorIdValue: string) {
    setGeneralMentorIds((prev) =>
      prev.includes(mentorIdValue) ? prev.filter((id) => id !== mentorIdValue) : [...prev, mentorIdValue],
    );
  }

  function addJadwalEntry() {
    setJadwalEntries((prev) => [...prev, { hari: "", jamMulai: "" }]);
  }

  function updateJadwalEntry(index: number, patch: Partial<JadwalEntry>) {
    setJadwalEntries((prev) => prev.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)));
  }

  function removeJadwalEntry(index: number) {
    setJadwalEntries((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleGenerateDeskripsi() {
    setDeskripsiError(null);
    if (!nama.trim() || !programKategori || !tingkatKelas || !tipeKelas) {
      setDeskripsiError("Isi Nama Kelas, Kategori Program, Tingkat, dan Tipe dulu sebelum generate deskripsi.");
      return;
    }

    setIsGeneratingDeskripsi(true);
    try {
      const response = await fetch("/api/kelola-kelas/generate-deskripsi", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          namaKelas: nama.trim(),
          programKategori,
          tingkatKelas,
          tipeKelas,
          subtesId: selectedSubtesIds[0] || undefined,
        }),
      });
      const json = await response.json();
      if (!response.ok || !json.success) {
        setDeskripsiError(json.error ?? "Gagal generate deskripsi. Coba lagi atau isi manual.");
        setIsGeneratingDeskripsi(false);
        return;
      }
      setDeskripsi(json.deskripsi);
      setIsGeneratingDeskripsi(false);
    } catch {
      setDeskripsiError("Gagal terhubung ke server. Periksa koneksi internet kamu.");
      setIsGeneratingDeskripsi(false);
    }
  }

  // Preview harga coret untuk Admin — pakai rumus yang SAMA dengan tampilan
  // publik (lib/shared/kelasDiskon.ts), jangan dihitung ulang terpisah.
  const diskonPreviewValue = diskonPersen.trim() === "" ? 0 : Number(diskonPersen);
  const hargaPreviewValue = Number(harga);
  const hargaPreview =
    diskonPreviewValue > 0 && diskonPreviewValue <= 100 && Number.isFinite(hargaPreviewValue) && hargaPreviewValue > 0
      ? {
          asli: formatRupiah(hargaPreviewValue),
          setelah: formatRupiah(hitungHargaSetelahDiskon(hargaPreviewValue, diskonPreviewValue)),
        }
      : null;

  // Pagar margin (kelas private online) — fungsi murni yang SAMA dengan yang dipakai server saat menyimpan.
  const pesanMarginDiskon = (() => {
    if (!(diskonPreviewValue > 0 && diskonPreviewValue <= 100) || !(hargaPreviewValue > 0)) return null;
    const cek = cekDiskonAman({
      tipeKelas,
      modeKelas: modePembelajaran,
      hargaNormal: hargaPreviewValue,
      jumlahSesiKelas: Number(jumlahSesi),
      hargaSetelahDiskonKelas: hitungHargaSetelahDiskon(hargaPreviewValue, diskonPreviewValue),
    });
    return cek.berlaku && !cek.aman ? cek.pesan : null;
  })();

  // Pratinjau kartu siswa (private online) — fungsi murni yang memakai lib/shared/hargaSesi.ts.
  const pratinjauHargaKartu = teksPratinjauHargaKartu({
    tipeKelas,
    modeKelas: modePembelajaran,
    harga,
    diskonPersen,
    jumlahSesi,
  });

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError(null);
    setLinkMeetError(null);
    setLinkLynkidError(null);
    setDiskonError(null);

    const trimmedLinkMeet = linkMeet.trim();
    if (trimmedLinkMeet && !isValidUrl(trimmedLinkMeet)) {
      setLinkMeetError("Isi dengan link yang valid (harus diawali http:// atau https://).");
      return;
    }

    const trimmedLinkLynkid = linkLynkid.trim();
    if (trimmedLinkLynkid && !isValidUrl(trimmedLinkLynkid)) {
      setLinkLynkidError("Isi dengan link yang valid (harus diawali http:// atau https://).");
      return;
    }

    const diskonValue = diskonPersen.trim() === "" ? 0 : Number(diskonPersen);
    if (!Number.isInteger(diskonValue) || diskonValue < 0 || diskonValue > 100) {
      setDiskonError("Diskon harus angka bulat 0-100.");
      return;
    }
    if (pesanMarginDiskon) {
      setDiskonError(pesanMarginDiskon);
      return;
    }

    if (modePembelajaran === "offline") {
      if (!offlineSubtesId) {
        setSubmitError("Pilih Subtes untuk kelas offline ini.");
        return;
      }
    } else {
      // Tiap Subtes yang dicentang wajib punya pasangan Mentor — cek di sini
      // dulu supaya errornya jelas per-baris, bukan cuma pesan generik dari API.
      const missingMentorFor = subtesTanpaMentor(selectedSubtesIds, subtesMentorMap)[0];
      if (missingMentorFor) {
        const subtesNamaMissing = subtesOptions.find((s) => s.id === missingMentorFor)?.nama ?? "Subtes ini";
        setSubmitError(`Pilih minimal satu Mentor untuk "${subtesNamaMissing}" sebelum menyimpan.`);
        return;
      }
    }

    const completeJadwalEntries = jadwalEntries.filter((entry) => entry.hari && entry.jamMulai);
    if (jadwalPilihSiswa) {
      if (modePembelajaran === "offline") {
        setSubmitError("Pilihan jadwal oleh siswa belum tersedia untuk kelas offline.");
        return;
      }
      if (completeJadwalEntries.length === 0) {
        setSubmitError("Tambahkan minimal 1 slot jadwal kalau siswa memilih jadwal.");
        return;
      }
    }
    const subtesMentorPairs = modePembelajaran === "offline" ? [] : susunPasangan(selectedSubtesIds, subtesMentorMap);

    setIsSubmitting(true);
    const payload = {
      nama,
      programKategori,
      tingkatKelas,
      tipeKelas,
      modePembelajaran,
      jumlahSesi: Number(jumlahSesi),
      offlineSubtesId: modePembelajaran === "offline" ? offlineSubtesId : undefined,
      subtesMentorPairs,
      mentorIds: modePembelajaran === "offline" ? [] : generalMentorIds,
      kapasitas: kapasitas.trim() === "" ? null : Number(kapasitas),
      harga: Number(harga),
      diskonPersen: diskonValue,
      hargaCoret: hargaCoret === "" ? null : Number(hargaCoret),
      jadwalEntries: completeJadwalEntries,
      jadwalPilihSiswa,
      tampilDiKatalog,
      pendaftaranDitutup,
      linkMeet: trimmedLinkMeet || undefined,
      linkLynkid: trimmedLinkLynkid || undefined,
      deskripsi: deskripsi.trim() || undefined,
    };

    try {
      const url = initialKelas ? `/api/kelola-kelas/${initialKelas.id}` : "/api/kelola-kelas";
      const method = initialKelas ? "PATCH" : "POST";
      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await response.json();
      if (!response.ok || !json.success) {
        setSubmitError(json.error ?? "Gagal menyimpan kelas. Coba lagi nanti.");
        setIsSubmitting(false);
        return;
      }

      const resolvedSubtesMentorPairs = subtesMentorPairs.map((pair) => ({
        subtesId: pair.subtesId,
        subtesNama: subtesOptions.find((s) => s.id === pair.subtesId)?.nama ?? "-",
        mentorId: pair.mentorId,
        mentorNama: namaMentor(pair.mentorId),
      }));
      const offlineSubtesNama = subtesOptions.find((s) => s.id === offlineSubtesId)?.nama ?? "-";
      const subtesNama =
        modePembelajaran === "offline"
          ? offlineSubtesNama
          : resolvedSubtesMentorPairs.length > 0
            ? Array.from(new Set(resolvedSubtesMentorPairs.map((p) => p.subtesNama))).join(", ")
            : "-";
      const mentorIds =
        modePembelajaran === "offline"
          ? []
          : Array.from(new Set([...resolvedSubtesMentorPairs.map((p) => p.mentorId), ...generalMentorIds]));
      const mentorNamaList = mentorIds
        .map((id) => mentorOptions.find((m) => m.id === id)?.nama)
        .filter((nama): nama is string => Boolean(nama));
      const jadwalDisplay =
        completeJadwalEntries.length > 0
          ? completeJadwalEntries.map((e) => `${e.hari}, ${e.jamMulai} WIB`).join(" & ")
          : "Jadwal belum diatur";

      const itemBaru: Omit<KelasListItem, "kapasitasEfektif" | "slotTerisi"> = {
        id: initialKelas?.id ?? (json.id as string),
        nama,
        programKategori,
        tingkatKelas,
        tipeKelas,
        modePembelajaran,
        jumlahSesi: Number(jumlahSesi),
        subtesId: modePembelajaran === "offline" ? offlineSubtesId : (resolvedSubtesMentorPairs[0]?.subtesId ?? null),
        subtesNama,
        mentorId: mentorIds[0] ?? null,
        mentorNama: mentorNamaList[0] ?? null,
        mentorIds,
        mentorNamaList,
        subtesMentorPairs: resolvedSubtesMentorPairs,
        kapasitas: kapasitas.trim() === "" ? null : Number(kapasitas),
        jumlahSiswa: initialKelas?.jumlahSiswa ?? 0,
        harga: Number(harga),
        diskonPersen: diskonValue,
        hargaCoret: hargaCoret === "" ? null : Number(hargaCoret),
        jadwalEntries: completeJadwalEntries,
        jadwalDisplay,
        jadwalPilihSiswa,
        tampilDiKatalog,
        pendaftaranDitutup,
        linkMeet: trimmedLinkMeet || null,
        linkLynkid: trimmedLinkLynkid || null,
        deskripsi: deskripsi.trim() || null,
      };
      onSuccess({
        ...itemBaru,
        // Sementara (hanya kapasitas manual) — daftar kelas di-refresh dari server sesudah simpan, yang
        // membawa kapasitas EFEKTIF (slot × mentor) yang benar.
        kapasitasEfektif: hitungKapasitasKelas({ kapasitasManual: itemBaru.kapasitas, lunas: itemBaru.jumlahSiswa, otomatis: null }),
        slotTerisi: initialKelas?.slotTerisi ?? null,
      });
      setIsSubmitting(false);
    } catch {
      setSubmitError("Gagal terhubung ke server. Periksa koneksi internet kamu.");
      setIsSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold text-black">{initialKelas ? "Edit Kelas" : "Tambah Kelas"}</h2>

      <div className="flex flex-col gap-1.5">
        <label className="text-sm font-medium text-black">Nama Kelas</label>
        <InputField
          type="text"
          size="md"
          required
          value={nama}
          onChange={(e) => setNama(e.target.value)}
          placeholder="Nama kelas"
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-sm font-medium text-black">Kategori Program</label>
        <InputField
          type="dropdown"
          size="md"
          placeholder="Pilih kategori program"
          required
          value={programKategori}
          onChange={(e) => setProgramKategori(e.target.value)}
          options={PROGRAM_KATEGORI_OPTIONS}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-black">Tingkat Kelas</label>
          <InputField
            type="dropdown"
            size="md"
            placeholder="Pilih tingkat"
            required
            value={tingkatKelas}
            onChange={(e) => setTingkatKelas(e.target.value)}
            options={TINGKAT_KELAS_OPTIONS}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-black">Tipe Kelas</label>
          <InputField
            type="dropdown"
            size="md"
            placeholder="Pilih tipe"
            required
            value={tipeKelas}
            onChange={(e) => setTipeKelas(e.target.value)}
            options={TIPE_KELAS_OPTIONS}
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-black">Mode Pembelajaran</label>
          <InputField
            type="dropdown"
            size="md"
            required
            value={modePembelajaran}
            onChange={(e) => handleModePembelajaranChange(e.target.value)}
            options={MODE_PEMBELAJARAN_OPTIONS}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-black">Jumlah Sesi</label>
          <InputField
            type="text"
            size="md"
            inputMode="numeric"
            required
            value={jumlahSesi}
            onChange={(e) => {
              setJumlahSesi(e.target.value.replace(/[^0-9]/g, ""));
              setJumlahSesiTouched(true);
            }}
          />
        </div>
      </div>

      {modePembelajaran === "offline" ? (
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-black">Subtes</label>
          <InputField
            type="dropdown"
            size="md"
            placeholder="Pilih subtes"
            required
            value={offlineSubtesId}
            onChange={(e) => setOfflineSubtesId(e.target.value)}
            options={subtesOptions.map((s) => ({ label: s.nama, value: s.id }))}
          />
          <p className="text-xs text-[#7E7C7C]">
            Kelas offline belum mendukung paket multi-subtes. Mentor TIDAK dipilih di sini — otomatis
            di-assign berdasar jarak terdekat ke siswa saat checkout.
          </p>
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium text-black">Subtes (bisa pilih lebih dari satu — paket)</label>
            {subtesOptions.length === 0 ? (
              <p className="text-sm text-[#7E7C7C]">Belum ada subtes yang ditawarkan.</p>
            ) : (
              <div className="modal-content-scrollable flex max-h-40 flex-col gap-1.5 overflow-y-auto rounded-[12px] border border-[#AFAFAF] p-2.5">
                {subtesOptions.map((subtes) => (
                  <label
                    key={subtes.id}
                    className="flex items-center gap-2 rounded-[8px] px-1.5 py-1 text-sm text-black hover:bg-gray-50"
                  >
                    <input
                      type="checkbox"
                      checked={selectedSubtesIds.includes(subtes.id)}
                      onChange={() => toggleSubtes(subtes.id)}
                      className="size-4 accent-[#081EEA]"
                    />
                    {subtes.nama}
                  </label>
                ))}
              </div>
            )}
            <p className="text-xs text-[#7E7C7C]">
              Boleh dikosongkan sama sekali khusus untuk kategori Konsultasi & Pendampingan Mahasiswa.
            </p>
          </div>

          {selectedSubtesIds.length > 0 ? (
            <div className="flex flex-col gap-2">
              <label className="text-sm font-medium text-black">Mentor per Subtes</label>
              <div className="flex flex-col gap-2">
                {selectedSubtesIds.map((subtesIdValue) => {
                  const subtesNamaValue = subtesOptions.find((s) => s.id === subtesIdValue)?.nama ?? "-";
                  const terpilih = subtesMentorMap[subtesIdValue] ?? [];
                  const options = mentorOptionsBySubtes(subtesIdValue).filter((o) => !terpilih.includes(o.value));
                  const adaPilihan = mentorOptionsBySubtes(subtesIdValue).length > 0;
                  return (
                    <div key={subtesIdValue} className="flex items-start gap-3">
                      <span className="w-1/3 shrink-0 truncate pt-2 text-sm text-black" title={subtesNamaValue}>
                        {subtesNamaValue}
                      </span>
                      <div className="flex flex-1 flex-col gap-2">
                        {terpilih.length > 0 ? (
                          <div className="flex flex-wrap gap-2">
                            {terpilih.map((mentorIdValue) => (
                              <span
                                key={mentorIdValue}
                                className="inline-flex items-center gap-1.5 rounded-full border border-[#E3E3E3] bg-[#F9F9F9] px-3 py-1 text-sm text-black"
                              >
                                {namaMentor(mentorIdValue)}
                                <button
                                  type="button"
                                  aria-label={`Lepas mentor ${namaMentor(mentorIdValue)} dari ${subtesNamaValue}`}
                                  onClick={() => lepasMentorSubtes(subtesIdValue, mentorIdValue)}
                                  className="flex h-4 w-4 items-center justify-center rounded-full text-[#7E7C7C] hover:bg-[#E3E3E3] hover:text-black"
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                          </div>
                        ) : null}
                        {!adaPilihan ? (
                          <p className="text-sm text-[#7E7C7C]">Belum ada mentor aktif yang mengampu subtes ini.</p>
                        ) : options.length > 0 ? (
                          <InputField
                            type="dropdown"
                            size="md"
                            placeholder={terpilih.length === 0 ? "Pilih mentor" : "+ Tambah mentor"}
                            value=""
                            onChange={(e) => tambahMentorSubtes(subtesIdValue, e.target.value)}
                            options={options}
                          />
                        ) : (
                          <p className="text-xs text-[#7E7C7C]">Semua mentor yang cocok sudah dipilih.</p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium text-black">Mentor (bisa pilih lebih dari satu)</label>
              {mentorOptions.length === 0 ? (
                <p className="text-sm text-[#7E7C7C]">Belum ada mentor aktif.</p>
              ) : (
                <div className="modal-content-scrollable flex max-h-48 flex-col gap-1.5 overflow-y-auto rounded-[12px] border border-[#AFAFAF] p-2.5">
                  {mentorOptions.map((mentor) => (
                    <label
                      key={mentor.id}
                      className="flex items-center gap-2 rounded-[8px] px-1.5 py-1 text-sm text-black hover:bg-gray-50"
                    >
                      <input
                        type="checkbox"
                        checked={generalMentorIds.includes(mentor.id)}
                        onChange={() => toggleGeneralMentor(mentor.id)}
                        className="size-4 accent-[#081EEA]"
                      />
                      {mentor.nama}
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-black">Kapasitas (opsional)</label>
          <InputField
            type="text"
            size="md"
            inputMode="numeric"
            value={kapasitas}
            onChange={(e) => setKapasitas(e.target.value.replace(/[^0-9]/g, ""))}
            placeholder="Kosongkan = otomatis / tanpa batas"
          />
          <p className="text-xs text-[#7E7C7C]">
            Kosongkan untuk mengikuti jumlah jadwal dan mentor (kelas private online) atau tanpa batas (kelas lain).
          </p>
        </div>
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-black">Harga paket penuh (Rp)</label>
          <InputField
            type="text"
            size="md"
            inputMode="numeric"
            required
            value={harga}
            onChange={(e) => setHarga(e.target.value.replace(/[^0-9]/g, ""))}
            placeholder="Mis. 500000"
          />
          <p className="text-xs text-[#7E7C7C]">
            Harga paket penuh yang tampil ke siswa, misalnya 899.000, bukan 900.000.
          </p>
          {pratinjauHargaKartu ? <p className="text-xs text-[#7E7C7C]">{pratinjauHargaKartu}</p> : null}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-sm font-medium text-black">Harga coret (Rp) &mdash; opsional</label>
        <InputField
          type="text"
          size="md"
          inputMode="numeric"
          value={hargaCoret}
          onChange={(e) => setHargaCoret(e.target.value.replace(/[^0-9]/g, ""))}
          placeholder="Mis. 750000"
        />
        <p className="text-xs text-[#7E7C7C]">
          Harga normal paket penuh sebelum potongan, hanya untuk ditampilkan dicoret. Harus lebih besar dari harga yang
          tampil; tidak mengubah tagihan atau honor.
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-sm font-medium text-black">Diskon (%) &mdash; opsional</label>
        <InputField
          type="text"
          size="md"
          inputMode="numeric"
          status={diskonError ? "error" : "default"}
          value={diskonPersen}
          onChange={(e) => {
            setDiskonPersen(e.target.value.replace(/[^0-9]/g, "").slice(0, 3));
            setDiskonError(null);
          }}
          placeholder="Mis. 20"
        />
        {diskonError ?? pesanMarginDiskon ? (
          <p className="text-sm text-[#E70A0A]">{diskonError ?? pesanMarginDiskon}</p>
        ) : null}
        <p className="text-xs text-[#7E7C7C]">
          {hargaPreview
            ? `Harga tampil ke siswa: ${hargaPreview.setelah} (harga asli ${hargaPreview.asli} dicoret).`
            : "Kosongkan kalau kelas ini tidak sedang diskon — tampilan harga publik tetap seperti biasa."}
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <label className="text-sm font-medium text-black">Jadwal</label>
        {jadwalEntries.length === 0 ? (
          <p className="text-sm text-[#7E7C7C]">Belum ada slot jadwal. Klik &quot;+ Tambah Jadwal&quot; di bawah.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {jadwalEntries.map((entry, index) => (
              <div key={index} className="flex items-center gap-2">
                <div className="flex-1">
                  <InputField
                    type="dropdown"
                    size="md"
                    placeholder="Hari"
                    value={entry.hari}
                    onChange={(e) => updateJadwalEntry(index, { hari: e.target.value })}
                    options={HARI_OPTIONS}
                  />
                </div>
                <input
                  type="time"
                  value={entry.jamMulai}
                  onChange={(e) => updateJadwalEntry(index, { jamMulai: e.target.value })}
                  className="w-32 rounded-[16px] border border-[#AFAFAF] bg-white px-3 py-2.5 text-sm text-black outline-none transition-colors hover:border-[#081EEA] focus:border-black"
                />
                <button
                  type="button"
                  onClick={() => removeJadwalEntry(index)}
                  aria-label="Hapus jadwal ini"
                  className="flex size-9 shrink-0 items-center justify-center rounded-lg text-[#7E7C7C] transition-colors hover:bg-gray-100"
                >
                  <svg viewBox="0 0 24 24" fill="none" className="size-4" xmlns="http://www.w3.org/2000/svg">
                    <path d="M6 6L18 18M18 6L6 18" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
                  </svg>
                </button>
              </div>
            ))}
          </div>
        )}
        <button
          type="button"
          onClick={addJadwalEntry}
          className="w-fit text-sm font-medium text-[#081EEA] hover:underline"
        >
          + Tambah Jadwal
        </button>

        <label
          className={`mt-1 flex items-start gap-2 text-sm ${modePembelajaran === "offline" ? "text-[#AFAFAF]" : "text-black"}`}
        >
          <input
            type="checkbox"
            checked={jadwalPilihSiswa}
            disabled={modePembelajaran === "offline"}
            onChange={(e) => setJadwalPilihSiswa(e.target.checked)}
            className="mt-0.5 size-4 accent-[#081EEA]"
          />
          Siswa memilih jadwal (maks. 2)
        </label>
        <p className="text-xs text-[#7E7C7C]">
          {modePembelajaran === "offline"
            ? "Belum tersedia untuk kelas offline."
            : jadwalPilihSiswa
              ? "Menyala: tiap slot di atas = OPSI untuk siswa. Saat checkout siswa memilih Pilihan 1 (dan opsional Pilihan 2), lalu Admin menetapkan jadwal akhirnya di halaman Pendaftar. Tanpa kuota per slot."
              : "Mati: siswa mengikuti SEMUA slot di atas (perilaku biasa)."}
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-sm font-medium text-black">Link Meet (opsional)</label>
        <InputField
          type="text"
          size="md"
          status={linkMeetError ? "error" : "default"}
          value={linkMeet}
          onChange={(e) => {
            setLinkMeet(e.target.value);
            setLinkMeetError(null);
          }}
          placeholder="https://meet.google.com/..."
        />
        {linkMeetError ? <p className="text-sm text-[#E70A0A]">{linkMeetError}</p> : null}
        <p className="text-xs text-[#7E7C7C]">Bisa dikosongkan — mentor bisa isi sendiri nanti lewat halaman Kelas Saya.</p>
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-sm font-medium text-black">Input Link Pendaftaran (opsional)</label>
        <InputField
          type="text"
          size="md"
          status={linkLynkidError ? "error" : "default"}
          value={linkLynkid}
          onChange={(e) => {
            setLinkLynkid(e.target.value);
            setLinkLynkidError(null);
          }}
          placeholder="https://..."
        />
        {linkLynkidError ? <p className="text-sm text-[#E70A0A]">{linkLynkidError}</p> : null}
        <p className="text-xs text-[#7E7C7C]">
          Kosongkan untuk memakai checkout Dimentoring. Isi untuk mengarahkan ke link pendaftaran eksternal.
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-3">
          <label className="text-sm font-medium text-black">Deskripsi Kelas (opsional)</label>
          <button
            type="button"
            onClick={handleGenerateDeskripsi}
            disabled={isGeneratingDeskripsi}
            className="shrink-0 text-sm font-medium text-[#081EEA] hover:underline disabled:opacity-50"
          >
            {isGeneratingDeskripsi ? "Generating..." : "✨ Generate dengan AI"}
          </button>
        </div>
        <textarea
          value={deskripsi}
          onChange={(e) => {
            setDeskripsi(e.target.value);
            setDeskripsiError(null);
          }}
          rows={4}
          placeholder="Deskripsi singkat tentang kelas ini — bisa ditulis manual atau di-generate AI, akan tampil di halaman detail kelas."
          className="w-full rounded-[16px] border border-[#AFAFAF] bg-white px-4 py-2.5 text-sm text-black outline-none transition-colors placeholder:text-[#AFAFAF] focus:border-black"
        />
        {deskripsiError ? <p className="text-sm text-[#E70A0A]">{deskripsiError}</p> : null}
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="flex items-start gap-2 text-sm text-black">
          <input
            type="checkbox"
            checked={tampilDiKatalog}
            onChange={(e) => setTampilDiKatalog(e.target.checked)}
            className="mt-0.5 size-4 accent-[#081EEA]"
          />
          Tampilkan di katalog
        </label>
        <p className="text-xs text-[#7E7C7C]">
          {tampilDiKatalog
            ? "Menyala: kelas tampil di halaman Program, rekomendasi, dan bisa di-checkout."
            : "Mati: kelas disembunyikan dari halaman Program, rekomendasi, dan checkout. Siswa & mentor yang sudah terdaftar di kelas ini tetap bisa mengaksesnya seperti biasa."}
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="flex items-start gap-2 text-sm text-black">
          <input
            type="checkbox"
            checked={pendaftaranDitutup}
            onChange={(e) => setPendaftaranDitutup(e.target.checked)}
            className="mt-0.5 size-4 accent-[#081EEA]"
          />
          Tutup pendaftaran
        </label>
        <p className="text-xs text-[#7E7C7C]">
          Kartu kelas tetap tampil, tombol daftar dimatikan. Siswa yang sudah terdaftar tidak terpengaruh.
        </p>
      </div>

      {submitError ? <p className="text-sm text-[#E70A0A]">{submitError}</p> : null}

      <div className="flex gap-3 pt-2">
        <Button type="button" variant="secondary" size="md" className="flex-1" onClick={onCancel} disabled={isSubmitting}>
          Batal
        </Button>
        <Button type="submit" variant="primary" size="md" className="flex-1" disabled={isSubmitting}>
          {isSubmitting ? "Menyimpan..." : initialKelas ? "Simpan Perubahan" : "Tambah Kelas"}
        </Button>
      </div>
    </form>
  );
}
