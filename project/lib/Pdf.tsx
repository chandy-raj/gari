// SPDX-License-Identifier: AGPL-3.0-or-later
import {contentId} from './content-id';
import {Study} from './Study';
import {saveBoxedWord} from './study-storage';
import {colorName} from "./palette";
import { useEffect, useRef, useState } from "preact/hooks";
import type { PDFDocumentProxy, PageViewport } from "pdfjs-dist";
import worker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { db } from "./db";
import { getPdf, savePdf } from "./migration-pdf";
import { colors, type Annotation, type Color } from "./model";
import "./pdf.css";

interface OpenFile {
  document: PDFDocumentProxy;
  url: string;
  title: string;
  blob: Blob;
}

function selectedText(container: HTMLElement, viewport: PageViewport) {
  const selection = getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount)
    throw new Error("Select PDF text first.");
  const range = selection.getRangeAt(0);
  if (!container.contains(range.commonAncestorContainer))
    throw new Error("Select text on this page.");
  const bounds = container.getBoundingClientRect();
  const quads = [...range.getClientRects()]
    .filter((rect) => rect.width && rect.height)
    .map((rect) => {
      const left = rect.left - bounds.left;
      const top = rect.top - bounds.top;
      const right = rect.right - bounds.left;
      const bottom = rect.bottom - bounds.top;
      return [
        ...viewport.convertToPdfPoint(left, top),
        ...viewport.convertToPdfPoint(right, top),
        ...viewport.convertToPdfPoint(left, bottom),
        ...viewport.convertToPdfPoint(right, bottom),
      ] as number[];
    });
  const exact = selection.toString().trim();
  if (!quads.length || !exact) throw new Error("Select visible PDF text.");
  return { exact, quads };
}

function markerStyle(quad: number[], viewport: PageViewport) {
  const coords = [0, 2, 4, 6].map((i) =>
    viewport.convertToViewportPoint(quad[i]!, quad[i + 1]!),
  );
  const x = coords.map((point) => Number(point[0]));
  const y = coords.map((point) => Number(point[1]));
  const left = Math.min(...x);
  const top = Math.min(...y);
  return {
    left: left + "px",
    top: top + "px",
    width: Math.max(...x) - left + "px",
    height: Math.max(...y) - top + "px",
  };
}

export function Pdf({ reload, onFile }: { reload: () => void; onFile?:()=>void }) {
  const [file, setFile] = useState<OpenFile>();
  const [number, setNumber] = useState(1);
  const [viewport, setViewport] = useState<PageViewport>();
  const [records, setRecords] = useState<Annotation[]>([]);
  const [embedded, setEmbedded] = useState<string[]>([]);
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(false);
  const [mark,setMark]=useState<'highlight'|'underline'|'box'|'circle'>('highlight');
  const [study,setStudy]=useState<{mode:'anki'|'dictionary';text:string}>();
  const [color, setColor] = useState<Color>("ochre");
  const panel = useRef<HTMLDetailsElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const request = useRef(0);
  const revision = useRef(0);
  const lastNote = useRef<HTMLTextAreaElement>(null);

  function fail(error: unknown) {
    setStatus(error instanceof Error ? error.message : "PDF unavailable.");
  }

  async function open(source: File | string, page=1) {
    const current = ++request.current;
    setLoading(true);
    setStatus("Opening…");
    if (panel.current) {
      panel.current.open = true;
      panel.current.scrollIntoView({ block: "start" });
    }
    try {
      const blob = typeof source === "string" ? await getPdf(source) : source;
      if (!blob)
        throw new Error(
          "PDF missing on this device. Choose the original file.",
        );
      const bytes = await blob.arrayBuffer();
      const key = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
      const url =
        typeof source === "string"
          ? source
          : "https://pdf.gari.invalid/" +
            Array.from(key, (byte) => byte.toString(16).padStart(2, "0")).join(
              "",
            );
      const rows = await db.annotations.where("url").equals(url).toArray();
      const title =
        typeof source === "string"
          ? rows[0]?.title || "Document.pdf"
          : source.name;
      const pdf = await import("pdfjs-dist");
      pdf.GlobalWorkerOptions.workerSrc = worker;
      const document = await pdf.getDocument({
        data: bytes,
        useWasm: false,
        useSystemFonts: true,
      }).promise;
      if (current !== request.current) {
        await document.loadingTask.destroy();
        return;
      }
      if (typeof source !== "string") {
        // Keep the encrypted document and its discoverable library entry together.
        // Reopening an existing PDF preserves its metadata and annotations.
        try {
          await db.transaction("rw", db.annotations, db.table("pdfs"), async () => {
            await savePdf(url, blob);
            if (!(await db.annotations.where("url").equals(url).toArray()).length)
              await db.annotations.add({
                id: contentId(), title, url, source: "pdf", private: true,
                note: "", tags: [], color: "ochre", created: new Date().toISOString(),
              });
          });
        } catch (error) {
          await document.loadingTask.destroy();
          throw error;
        }
        reload();
      }
      setRecords(rows.filter((row) => row.pdfPage));
      setNumber(Number.isInteger(page)&&page>0&&page<=document.numPages?page:1);
      setViewport(undefined);
      setFile({ document, blob, url, title });
      setStatus("");
    } catch (error) {
      fail(error);
    } finally {
      if (current === request.current) setLoading(false);
    }
  }

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const id = params.get('request');
    if (params.get('open') !== 'pdf' || !id?.match(/^pdf-open-[0-9a-f-]{36}$/) ||
        !location.protocol.endsWith('-extension:')) return;
    async function fetchDocument(key: string) {
      const { browser } = await import('wxt/browser');
      const { isVaultLocked } = await import('./db');
      const session = browser.storage.session;
      if (!session) return;
      const saved = (await session.get(key))[key] as {url: string; expires: number} | undefined;
      await session.remove(key);
      if (!saved || saved.expires < Date.now() || await isVaultLocked()) return;
      const url = new URL(saved.url);
      if (url.protocol !== 'https:' || !await browser.permissions.contains({origins: [url.origin + '/*']})) return;
      const response = await fetch(url, {
        credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok || !response.body ||
          response.headers.get('content-type')?.split(';')[0] !== 'application/pdf')
        throw Error('Choose a local copy of this PDF.');
      const reader = response.body.getReader();
      const parts: ArrayBuffer[] = [];
      let size = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > 128 * 1024 * 1024) throw Error('Choose a local copy of this PDF.');
          parts.push(new Uint8Array(value).buffer);
        }
      } finally {
        await reader.cancel();
      }
      if (await isVaultLocked() || request.current) return;
      await open(new File(parts, decodeURIComponent(url.pathname.split('/').pop() || 'Document.pdf'),
        {type: 'application/pdf'}));
    }
    void fetchDocument(id).catch(() => { if (!request.current) setStatus('Choose a local copy of this PDF.'); });
  }, []);
  useEffect(() => {
    const display = (event: Event) => {
      const url = (event as CustomEvent<unknown>).detail;
      if (typeof url === "string") void open(url);
      else if(url&&typeof url==='object'&&'url' in url&&typeof url.url==='string'){
        void open(url.url,'page' in url&&typeof url.page==='number'?url.page:1);
      }
    };
    window.addEventListener("gari:open-pdf", display);
    return () => window.removeEventListener("gari:open-pdf", display);
  }, []);
  useEffect(
    () => () => {
      if (file) void file.document.loadingTask.destroy();
    },
    [file],
  );

  useEffect(() => {
    if (!file || !sheet.current || !text.current) return;
    const target = sheet.current;
    const layer = text.current;
    const surface = document.createElement("canvas");
    surface.setAttribute("aria-hidden", "true");
    target.prepend(surface);
    layer.replaceChildren();
    setViewport(undefined);
    setEmbedded([]);
    let closed = false;
    let cancel = () => {};
    async function draw() {
      const pdf = await import("pdfjs-dist");
      const page = await file!.document.getPage(number);
      if (closed) return;
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(
        2,
        Math.max(0.6, (target.parentElement!.clientWidth - 2) / base.width),
      );
      const view = page.getViewport({ scale });
      const ratio = devicePixelRatio || 1;
      target.style.width = view.width + "px";
      target.style.height = view.height + "px";
      target.style.setProperty(
        "--total-scale-factor",
        String(scale * page.userUnit),
      );
      surface.width = Math.ceil(view.width * ratio);
      surface.height = Math.ceil(view.height * ratio);
      surface.style.width = view.width + "px";
      surface.style.height = view.height + "px";
      const task = page.render({
        canvas: surface,
        viewport: view,
        transform: [ratio, 0, 0, ratio, 0, 0],
      });
      const textLayer = new pdf.TextLayer({
        container: layer,
        viewport: view,
        textContentSource: page.streamTextContent(),
      });
      cancel = () => {
        task.cancel();
        textLayer.cancel();
      };
      const [, , annotations] = await Promise.all([
        task.promise,
        textLayer.render(),
        page.getAnnotations(),
      ]);
      if (closed) return;
      setEmbedded(
        annotations
          .filter(
            (item) => item.subtype === "Highlight" || item.subtype === "Text",
          )
          .map((item) => String(item.contentsObj?.str || item.subtype)),
      );
      setViewport(view);
    }
    void draw().catch((error) => {
      if (!closed) fail(error);
    });
    return () => {
      closed = true;
      cancel();
      surface.remove();
    };
  }, [file, number]);

  async function add(selected: boolean, chosen = color, chosenMark = mark, editNote = !selected) {
    try {
      if (!viewport || !file || !text.current)
        throw new Error("Open a PDF first.");
      const selection = selected
        ? selectedText(text.current, viewport)
        : undefined;
      const row: Annotation = {
        id: crypto.randomUUID(),
        url: file.url,
        title: file.title,
        color: chosen,
        note: "",
        tags: [],
        source: "pdf",
        pdfPage: number,
        mark: selection && chosenMark!=='highlight' ? chosenMark : undefined,
        pdfQuads: selection?.quads,
        created: new Date().toISOString(),
        anchor: selection
          ? {
              quote: {
                type: "TextQuoteSelector",
                exact: selection.exact,
                prefix: "",
                suffix: "",
              },
              position: {
                type: "TextPositionSelector",
                start: 0,
                end: selection.exact.length,
              },
            }
          : undefined,
      };
      await db.annotations.add(row);
      setRecords((current) => [...current, row]);
      getSelection()?.removeAllRanges();
      setStatus("Saved");
      reload();
      // A deferred focus from a plain mark could clear the reader's next selection.
      if (editNote) requestAnimationFrame(() => {
        if (getSelection()?.isCollapsed) lastNote.current?.focus();
      });
      if(row.mark==='box')await saveBoxedWord(row);
    } catch (error) {
      fail(error);
    }
  }

  useEffect(() => {
    if (!file || !location.protocol.endsWith("-extension:")) return;
    let disposed = false;
    let remove = () => {};
    void import("wxt/browser").then(({ browser }) => {
      if (disposed) return;
      const listener = (message: { action: string;text?:string }) => {
        if (!panel.current?.open) return;
        const chosen = colors.find((value) => message.action === value);
        if (chosen || ["highlight", "note"].includes(message.action))void add(true,chosen||color,mark,message.action === "note");
        const selected=message.text||getSelection()?.toString()||'';
        if((message.action==='anki'||message.action==='dictionary')&&selected)setStudy({mode:message.action,text:selected});
        if(message.action==='google'&&selected&&confirm('Send selected text to Google?'))window.open('https://www.google.com/search?q='+encodeURIComponent(selected),'_blank','noopener,noreferrer');
        if(['mark-Underline','mark-Box','mark-Circle'].includes(message.action))void add(true,color,message.action.slice(5).toLowerCase() as typeof mark);
        if (message.action === "sidebar") panel.current.scrollIntoView();
      };
      browser.runtime.onMessage.addListener(listener);
      remove = () => browser.runtime.onMessage.removeListener(listener);
    });
    return () => {
      disposed = true;
      remove();
    };
  }, [file, viewport, number, color, mark]);

  async function save(row: Annotation, note: string) {
    const current = ++revision.current;
    const updated = new Date().toISOString();
    setRecords((existing) =>
      existing.map((item) =>
        item.id === row.id ? { ...item, note, updated } : item,
      ),
    );
    setStatus("Saving…");
    try {
      if (!(await db.annotations.update(row.id, { note, updated })))
        throw new Error("PDF note unavailable.");
      if (current === revision.current) {
        setStatus("Saved");
        reload();
      }
    } catch (error) {
      fail(error);
    }
  }

  async function download() {
    if (!file) return;
    try {
      const { annotatePdf } = await import("./pdf-export");
      const latest = (
        await db.annotations.where("url").equals(file.url).toArray()
      ).filter((row) => row.pdfPage);
      const bytes = await annotatePdf(
        new Uint8Array(await file.blob.arrayBuffer()),
        latest,
      );
      const link = document.createElement("a");
      link.href = URL.createObjectURL(
        new Blob([new Uint8Array(bytes)], { type: "application/pdf" }),
      );
      link.download = file.title.replace(/\.pdf$/i, "") + "-annotated.pdf";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    } catch (error) {
      fail(error);
    }
  }

  const visible = records.filter((row) => row.pdfPage === number);
  return (
    <details ref={panel} class="pdf-viewer" open={new URLSearchParams(location.search).get('open') === 'pdf' || undefined}>
      <summary>PDF</summary>
      {study&&<Study {...study} title={file?.title} onClose={()=>setStudy(undefined)}/>}
      <label>
        Open · PDF only
        <input
          disabled={loading}
          type="file"
          aria-label="Open local PDF"
          accept=".pdf,application/pdf"
          onChange={(event) => {
            const source = event.currentTarget.files?.[0];
            if (source) {
              onFile?.();
              if(!/\.pdf$/i.test(source.name)&&source.type!=='application/pdf')setStatus('PDF only. Choose a PDF document.');
              else void open(source);
            }
            event.currentTarget.value = "";
          }}
        />
      </label>
      {file && (
        <>
          <div class="controls">
            <button
              aria-label="Previous page"
              disabled={number === 1}
              onClick={() => setNumber(number - 1)}
            >
              Previous
            </button>
            <span>
              {number} / {file.document.numPages}
            </span>
            <button
              aria-label="Next page"
              disabled={number === file.document.numPages}
              onClick={() => setNumber(number + 1)}
            >
              Next
            </button>
            <select
              aria-label="PDF color"
              value={color}
              onChange={(event) => setColor(event.currentTarget.value as Color)}
            >
              {colors.map((value) => (
                <option key={value} value={value}>{colorName(value)}</option>
              ))}
            </select>
            <select aria-label="PDF mark" value={mark} onChange={event=>setMark(event.currentTarget.value as typeof mark)}>
              {['highlight','underline','box','circle'].map(style=><option value={style} key={style}>{style[0]!.toUpperCase()+style.slice(1)}</option>)}
            </select>
            <button
              disabled={!viewport}
              aria-label={mark==='highlight'?'Highlight PDF':'Apply PDF mark'}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void add(true)}
            >
              {mark==='highlight'?'Highlight':'Apply mark'}
            </button>
            <button disabled={!viewport} onClick={() => void add(false)}>
              Page note
            </button>
            <button onClick={() => void download()}>Export PDF</button>
          </div>
          <div
            class="pdf-scroll"
            role="region"
            aria-label={file.title}
            tabIndex={0}
          >
            <div ref={sheet} class="pdf-sheet">
              {viewport &&
                visible.map((row) =>
                  row.pdfQuads?.map((quad, index) => (
                    <mark
                      aria-hidden="true"
                      key={row.id + index}
                      class={"pdf-mark " + row.color+' '+(row.mark||'highlight')}
                      style={markerStyle(quad, viewport)}
                    />
                  )),
                )}
              <div class="pdf-text" ref={text} />
            </div>
          </div>
          <div class="pdf-notes">
            {embedded.map((note, i) => (
              <span key={i}>{note}</span>
            ))}
            {visible.map((row, index) => (
              <label key={row.id}>
                {row.anchor?.quote.exact || "Page " + number}
                <textarea
                  aria-label="PDF note"
                  ref={index === visible.length - 1 ? lastNote : undefined}
                  value={row.note}
                  onInput={(event) => void save(row, event.currentTarget.value)}
                />
              </label>
            ))}
          </div>
        </>
      )}
      <output role="status">{status}</output>
    </details>
  );
}
