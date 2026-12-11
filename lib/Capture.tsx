// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { db } from "./db";
import "./capture.css";

type Point = { x: number; y: number };
type Tool = "Region" | "Arrow" | "Box" | "Text";
type Mark = { tool: Tool; from: Point; to: Point; text: string };
type Frame = { x: number; y: number; width: number; height: number };
type Source = { image: HTMLImageElement; url: string; title: string };
const ink = "#973d24";

function bounds(from: Point, to: Point): Frame {
  return {
    x: Math.min(from.x, to.x),
    y: Math.min(from.y, to.y),
    width: Math.abs(from.x - to.x),
    height: Math.abs(from.y - to.y),
  };
}

function frameFor(source: Source, history: Mark[]) {
  const crop = history.findLast((operation) => operation.tool === "Region");
  return crop
    ? bounds(crop.from, crop.to)
    : {
        x: 0,
        y: 0,
        width: source.image.naturalWidth,
        height: source.image.naturalHeight,
      };
}

function drawMark(ctx: CanvasRenderingContext2D, mark: Mark, scale: number) {
  const { from, to, tool, text } = mark;
  const region = bounds(from, to);
  ctx.save();
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  ctx.lineWidth = 3 * scale;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (tool === "Arrow") {
    const direction = Math.atan2(to.y - from.y, to.x - from.x);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    for (const offset of [-0.48, 0.48]) {
      ctx.moveTo(to.x, to.y);
      ctx.lineTo(
        to.x - 18 * scale * Math.cos(direction + offset),
        to.y - 18 * scale * Math.sin(direction + offset),
      );
    }
    ctx.stroke();
  } else if (tool === "Text") {
    ctx.font = "700 " + 22 * scale + 'px "Nunito Variable", sans-serif';
    ctx.textBaseline = "top";
    ctx.strokeStyle = "#f7f5f2";
    ctx.strokeText(text, from.x, from.y);
    ctx.fillText(text, from.x, from.y);
  } else {
    if (tool === "Region") {
      ctx.setLineDash([7 * scale, 4 * scale]);
      ctx.fillStyle = "#1f1f1f20";
      ctx.fillRect(region.x, region.y, region.width, region.height);
    }
    ctx.strokeRect(region.x, region.y, region.width, region.height);
  }
  ctx.restore();
}

function renderCanvas(
  canvas: HTMLCanvasElement,
  source: Source,
  history: Mark[],
  draft?: Mark,
) {
  const frame = frameFor(source, history);
  canvas.width = frame.width;
  canvas.height = frame.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable.");
  ctx.translate(-frame.x, -frame.y);
  ctx.drawImage(source.image, 0, 0);
  const scale = Math.max(1, source.image.naturalWidth / 1280);
  for (const mark of history)
    if (mark.tool !== "Region") drawMark(ctx, mark, scale);
  if (draft) drawMark(ctx, draft, scale);
}

export function Capture({ reload }: { reload: () => void }) {
  const id = new URLSearchParams(location.search).get("capture");
  const [source, setSource] = useState<Source>();
  const [message, setMessage] = useState("Opening…");
  const [history, setHistory] = useState<Mark[]>([]);
  const [tool, setTool] = useState<Tool>("Region");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [closed, close] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const draft = useRef<Mark|undefined>(undefined);
  const [coordinates, setCoordinates] = useState([0, 0, 100, 100]);
  const fail = (error: unknown) =>
    setMessage(
      error instanceof Error ? error.message : "Screenshot unavailable.",
    );

  useEffect(() => {
    if (!id) return;
    async function read() {
      const row = await db.captures.get(id!);
      if (!row) throw new Error("Screenshot unavailable.");
      if (!/^data:image\/(png|jpeg|webp);base64,/.test(row.image))
        throw new Error("Invalid screenshot.");
      const image = new Image();
      image.src = row.image;
      await image.decode();
      await document.fonts.ready;
      setSource({ image, title: row.title, url: row.url });
      setMessage("");
    }
    void read().catch(fail);
  }, [id]);
  // Set the real pixel buffer before the first paint or a pointer interaction.
  useLayoutEffect(() => {
    if (source && canvas.current) renderCanvas(canvas.current, source, history);
  }, [source, history]);

  if (!id || closed) return null;
  const frame = source ? frameFor(source, history) : undefined;
  function point(x: number, y: number): Point {
    return {
      x: frame!.x + Math.round(Math.max(0, Math.min(frame!.width, x))),
      y: frame!.y + Math.round(Math.max(0, Math.min(frame!.height, y))),
    };
  }
  function position(event: { clientX: number; clientY: number }) {
    const rect = canvas.current!.getBoundingClientRect();
    return point(
      ((event.clientX - rect.left) * frame!.width) / rect.width,
      ((event.clientY - rect.top) * frame!.height) / rect.height,
    );
  }
  function apply(mark: Mark) {
    const { width, height } = bounds(mark.from, mark.to);
    if (mark.tool === "Text" && !mark.text.trim())
      setMessage("Enter text first.");
    else if (
      (mark.tool === "Region" || mark.tool === "Box") &&
      (!width || !height)
    )
      setMessage("Drag a rectangle.");
    else if (mark.tool === "Arrow" && !width && !height)
      setMessage("Drag an arrow.");
    else {
      setHistory([...history, mark]);
      setMessage("");
    }
    draft.current = undefined;
  }
  async function finish(save: boolean) {
    if (!id || busy) return;
    setBusy(true);
    try {
      let image = "";
      if (save) {
        if (!source || !canvas.current)
          throw new Error("Screenshot unavailable.");
        renderCanvas(canvas.current, source, history);
        image = canvas.current.toDataURL("image/png");
        if (!image.startsWith("data:image/png;base64,"))
          throw new Error("Image too large. Crop a smaller region.");
      }
      await db.transaction("rw", db.captures, db.annotations, async () => {
        const original = await db.captures.get(id);
        if (!original && save) throw new Error("Screenshot already closed.");
        if (original && save)
          await db.annotations.add({
            id: crypto.randomUUID(),
            title: original.title,
            url: original.url,
            tags: [],
            note: "",
            source: "screenshot",
            color: "ochre",
            created: new Date().toISOString(),
            image,
          });
        await db.captures.delete(id);
      });
      const url = new URL(location.href);
      url.searchParams.delete("capture");
      window.history.replaceState(null, "", url);
      close(true);
      reload();
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section class="capture" aria-label="Screenshot editor">
      <h2>Screenshot</h2>
      <div class="controls">
        {(["Region", "Arrow", "Box", "Text"] as const).map((value) => (
          <button
            key={value}
            aria-pressed={value === tool}
            onClick={() => setTool(value)}
          >
            {value}
          </button>
        ))}
        {tool === "Text" && (
          <input
            aria-label="Text to add"
            placeholder="Text"
            value={text}
            onInput={(event) => setText(event.currentTarget.value)}
          />
        )}
        <button
          disabled={!history.length}
          onClick={() => setHistory(history.slice(0, -1))}
        >
          Undo
        </button>
        <button
          aria-label="Discard screenshot"
          disabled={busy}
          onClick={() => void finish(false)}
        >
          Discard
        </button>
        <button
          aria-label="Save screenshot"
          disabled={busy || !source}
          onClick={() => void finish(true)}
        >
          Save
        </button>
      </div>
      {source && frame && (
        <>
          <canvas
            ref={canvas}
            width={frame.width}
            height={frame.height}
            aria-label="Screenshot canvas"
            role="img"
            onPointerDown={(event) => {
              if (event.button !== 0 || !event.isPrimary) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              const from = position(event);
              draft.current = { tool, from, to: from, text };
            }}
            onPointerMove={(event) => {
              if (!draft.current || !event.isPrimary) return;
              draft.current.to = position(event);
              renderCanvas(event.currentTarget, source, history, draft.current);
            }}
            onPointerUp={(event) => {
              if (!draft.current || !event.isPrimary) return;
              apply({ ...draft.current, to: position(event) });
              renderCanvas(event.currentTarget, source, history);
            }}
            onPointerCancel={(event) => {
              draft.current = undefined;
              renderCanvas(event.currentTarget, source, history);
            }}
          />
          <details>
            <summary>
              Coordinates · {frame.width} × {frame.height}
            </summary>
            <div class="controls">
              {["X", "Y", "End X", "End Y"]
                .slice(0, tool === "Text" ? 2 : 4)
                .map((name, index) => (
                  <label key={name}>
                    {name}
                    <input
                      type="number"
                      min="0"
                      max={index % 2 === 0 ? frame.width : frame.height}
                      value={coordinates[index]}
                      onInput={(event) =>
                        setCoordinates(
                          coordinates.map((value, i) =>
                            i === index
                              ? Number(event.currentTarget.value)
                              : value,
                          ),
                        )
                      }
                    />
                  </label>
                ))}
              <button
                onClick={() =>
                  apply({
                    tool,
                    text,
                    from: point(coordinates[0]!, coordinates[1]!),
                    to: point(coordinates[2]!, coordinates[3]!),
                  })
                }
              >
                Apply
              </button>
            </div>
          </details>
        </>
      )}
      <output role="status">{message}</output>
    </section>
  );
}
