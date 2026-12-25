import { useEffect, useRef, useState } from "react";
// The legacy build also runs on phones that are a few years old.
import { getDocument, PDFWorker, version, type PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import Worker from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker";

/** Decoders for scanned pages, character maps and standard fonts, served by this site (see vite.config.ts). */
const files = new URL(import.meta.env.DEV ? "/node_modules/pdfjs-dist/" : `/pdfjs-${version}/`, window.location.origin).href;

const zooms = [1, 1.5, 2, 3];
/** iOS refuses canvases above about 16 million pixels; pages stay well below that. */
const MAX_PIXELS = 8_000_000;

interface Size { width: number; height: number }

function Page({ pdf, number, width, size, root }: { pdf: PDFDocumentProxy; number: number; width: number; size: Size; root: HTMLElement }) {
  const frame = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [ratio, setRatio] = useState(size.height / size.width);

  // Only pages near the visible area hold a canvas, so long files do not exhaust a phone's memory.
  useEffect(() => {
    const observer = new IntersectionObserver(entries => setNear(entries[entries.length - 1].isIntersecting), { root, rootMargin: "100% 0px" });
    observer.observe(frame.current!);
    return () => observer.disconnect();
  }, [root]);

  useEffect(() => {
    if (!near) return;
    let stopped = false;
    let cancel = () => {};
    const canvas = document.createElement("canvas");
    void (async () => {
      const page = await pdf.getPage(number);
      if (stopped) return;
      const base = page.getViewport({ scale: 1 });
      setRatio(base.height / base.width);
      const wanted = (width / base.width) * Math.min(window.devicePixelRatio || 1, 3);
      const scale = Math.min(wanted, Math.sqrt(MAX_PIXELS / (base.width * base.height)));
      const viewport = page.getViewport({ scale });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const task = page.render({ canvas, viewport });
      cancel = () => task.cancel();
      await task.promise;
      if (!stopped) frame.current?.replaceChildren(canvas);
    })().catch(() => { /* Cancelled, or one damaged page: the others stay readable. */ });
    return () => {
      stopped = true;
      cancel();
      canvas.remove();
      canvas.width = canvas.height = 0;
    };
  }, [near, number, pdf, width]);

  return <div ref={frame} className="pdf-page" role="img" aria-label={`Trang ${number}`} data-page={number} style={{ width, height: width * ratio }} />;
}

/** Draws the pages itself, for browsers that have no usable viewer inside a page. */
export default function PdfPages({ file, failed }: { file: Blob; failed: string }) {
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const [opened, setOpened] = useState<{ pdf: PDFDocumentProxy; size: Size }>();
  const [broken, setBroken] = useState(false);
  const [zoom, setZoom] = useState(0);
  const [fit, setFit] = useState(0);
  const [current, setCurrent] = useState(1);

  useEffect(() => {
    let stopped = false;
    const port = new Worker();
    const worker = new PDFWorker({ port: port as unknown as null }); // The published type wrongly allows only null.
    let close: () => Promise<unknown> = async () => {};
    setOpened(undefined); setBroken(false); setCurrent(1);
    void (async () => {
      const data = new Uint8Array(await file.arrayBuffer());
      if (stopped) return;
      const task = getDocument({
        data, worker, wasmUrl: files + "wasm/", cMapUrl: files + "cmaps/", cMapPacked: true, standardFontDataUrl: files + "standard_fonts/",
      });
      close = () => task.destroy();
      const pdf = await task.promise;
      const { width, height } = (await pdf.getPage(1)).getViewport({ scale: 1 });
      if (!stopped) setOpened({ pdf, size: { width, height } });
    })().catch(() => { if (!stopped) setBroken(true); });
    return () => {
      stopped = true;
      // The worker must answer before pdf.js frees the embedded fonts, but never outlives a short wait.
      void Promise.race([close().catch(() => {}), new Promise(done => window.setTimeout(done, 2000))])
        .finally(() => { worker.destroy(); port.terminate(); });
    };
  }, [file]);

  useEffect(() => {
    if (!root) return;
    const measure = () => setFit(Math.max(0, root.clientWidth - 16));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, [root]);

  function trackPage() {
    if (!root) return;
    const middle = root.getBoundingClientRect().top + root.clientHeight / 2;
    const pages = Array.from(root.querySelectorAll<HTMLElement>("[data-page]"));
    const atEnd = root.scrollTop + root.clientHeight >= root.scrollHeight - 2;
    const page = atEnd ? pages[pages.length - 1] : pages.find(item => item.getBoundingClientRect().bottom >= middle) ?? pages[pages.length - 1];
    if (page) setCurrent(Number(page.dataset.page));
  }

  if (broken) return <p role="alert" className="pdf-message">{failed}</p>;
  const total = opened?.pdf.numPages ?? 0;
  return <div className="pdf-pages" role="group" aria-label="Xem trước PDF">
    <div className="pdf-toolbar">
      <span>{opened ? `Trang ${current} / ${total}` : "Đang mở…"}</span>
      <div>
        <button type="button" aria-label="Thu nhỏ" disabled={zoom === 0} onClick={() => setZoom(zoom - 1)}>−</button>
        <span>{zooms[zoom] * 100}%</span>
        <button type="button" aria-label="Phóng to" disabled={zoom === zooms.length - 1} onClick={() => setZoom(zoom + 1)}>+</button>
      </div>
    </div>
    <div className="pdf-scroll" ref={setRoot} tabIndex={0} role="region" aria-label="Các trang PDF" onScroll={trackPage}>
      {opened && root && fit > 0 && Array.from({ length: total }, (_, index) =>
        <Page key={index + 1} pdf={opened.pdf} number={index + 1} width={fit * zooms[zoom]} size={opened.size} root={root} />)}
    </div>
  </div>;
}
