import { Component, lazy, Suspense, useLayoutEffect, useState, type ReactNode } from "react";

const PdfPages = lazy(() => import("./PdfPages"));
const failed = "Không mở được bản xem trước. Hãy tải tệp về để xem.";

/**
 * Phones cannot show a PDF inside a page: Android Chrome shows nothing and iOS Safari only the first page,
 * although iOS reports a built-in viewer. The browser's own viewer is used only with a mouse.
 */
export function hasInlineViewer(): boolean {
  return navigator.pdfViewerEnabled === true && window.matchMedia?.("(hover: hover) and (pointer: fine)").matches === true;
}

/** Saves a file. The address stays valid for a while because phones start the download late. */
export function saveBlob(file: Blob, name: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function NativePdf({ file }: { file: Blob }) {
  const [url, setUrl] = useState<string>();
  useLayoutEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url ? <object className="pdf-native" data={url} type="application/pdf" aria-label="Xem trước PDF">{failed}</object> : null;
}

/** The viewer code is a separate download, which can fail on a poor connection. */
class ViewerBoundary extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  render() { return this.state.broken ? <p role="alert" className="pdf-message">{failed}</p> : this.props.children; }
}

export function PdfPreview({ file }: { file: Blob }) {
  const [native] = useState(hasInlineViewer);
  if (native) return <NativePdf file={file} />;
  return <ViewerBoundary>
    <Suspense fallback={<p role="status" className="pdf-message">Đang mở bản xem trước…</p>}><PdfPages file={file} failed={failed} /></Suspense>
  </ViewerBoundary>;
}
