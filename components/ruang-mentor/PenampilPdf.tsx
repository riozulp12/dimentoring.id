"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Penampil materi tanpa unduh: bytes diambil dengan tiket pembukaan, tiap halaman digambar ke canvas
 * bersama watermark (bagian dari piksel, bukan elemen HTML). Ini pencegah, bukan jaminan: tangkapan
 * layar dan alat pengembang tidak bisa dicegah. pdfjs dimuat hanya di halaman ini (import dinamis).
 */
export default function PenampilPdf({ materiId, tiket, tanda }: { materiId: string; tiket: string; tanda: string }) {
  const wadah = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"memuat" | "siap" | "gagal">("memuat");

  useEffect(() => {
    const el = wadah.current;
    if (!el) return;
    let batal = false;
    let pengamat: IntersectionObserver | undefined;
    let tugas: { destroy(): Promise<void> } | undefined;

    (async () => {
      try {
        const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
        pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
        const res = await fetch(`/api/ruang-mentor/materi/${materiId}/berkas`, { headers: { "x-buka-materi": tiket }, cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        const muat = pdfjs.getDocument({ data: new Uint8Array(await res.arrayBuffer()) });
        tugas = muat;
        const dok = await muat.promise;
        if (batal) return;
        el.replaceChildren();

        const gambar = async (canvas: HTMLCanvasElement, nomor: number) => {
          const halaman = await dok.getPage(nomor);
          const dasar = halaman.getViewport({ scale: 1 });
          const skala = (el.clientWidth / dasar.width) * Math.min(window.devicePixelRatio || 1, 2);
          const view = halaman.getViewport({ scale: skala });
          canvas.width = view.width;
          canvas.height = view.height;
          await halaman.render({ canvas, viewport: view }).promise;
          const ctx = canvas.getContext("2d")!;
          const huruf = Math.max(12, canvas.width / 38);
          ctx.save();
          ctx.font = `${huruf}px sans-serif`;
          ctx.fillStyle = "rgba(90, 90, 90, 0.22)";
          ctx.textAlign = "center";
          ctx.translate(canvas.width / 2, canvas.height / 2);
          ctx.rotate(-Math.PI / 6);
          const jauh = Math.hypot(canvas.width, canvas.height) / 2;
          const lebar = ctx.measureText(tanda).width + huruf * 3;
          for (let y = -jauh, baris = 0; y < jauh; y += huruf * 7, baris++) {
            for (let x = -jauh - (baris % 2) * (lebar / 2); x < jauh + lebar; x += lebar) ctx.fillText(tanda, x, y);
          }
          ctx.restore();
        };

        // Halaman digambar saat mendekati layar supaya PDF panjang tidak menghabiskan memori ponsel.
        pengamat = new IntersectionObserver(
          (masuk) => {
            for (const m of masuk) {
              if (!m.isIntersecting) continue;
              pengamat!.unobserve(m.target);
              const canvas = m.target as HTMLCanvasElement;
              gambar(canvas, Number(canvas.dataset.halaman)).catch(() => setStatus("gagal"));
            }
          },
          { rootMargin: "800px" },
        );
        for (let n = 1; n <= dok.numPages; n++) {
          const canvas = document.createElement("canvas");
          canvas.dataset.halaman = String(n);
          canvas.width = 210;
          canvas.height = 297;
          canvas.className = "w-full rounded-[8px] border border-line bg-white";
          el.appendChild(canvas);
          pengamat.observe(canvas);
        }
        setStatus("siap");
      } catch {
        if (!batal) setStatus("gagal");
      }
    })();

    return () => {
      batal = true;
      pengamat?.disconnect();
      void tugas?.destroy();
    };
  }, [materiId, tiket, tanda]);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted">Materi hanya untuk dibuka di sini. Dilarang menyalin atau menyebarkan.</p>
      {status === "memuat" ? <p className="text-sm text-muted">Memuat materi...</p> : null}
      {status === "gagal" ? <p className="text-sm text-danger">Materi gagal ditampilkan. Muat ulang halaman.</p> : null}
      <div ref={wadah} className="flex select-none flex-col gap-4 print:hidden" onContextMenu={(e) => e.preventDefault()} />
      <p className="hidden print:block">Materi tidak bisa dicetak.</p>
    </div>
  );
}
