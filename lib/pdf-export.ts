// SPDX-License-Identifier: AGPL-3.0-or-later
import { PDFDocument, PDFHexString } from "pdf-lib";
import type { Annotation, Color } from "./model";

const palette: Record<Color, number[]> = {
  ochre: [232, 205, 135],
  moss: [199, 212, 167],
  fjord: [180, 210, 225],
  clay: [231, 189, 178],
};

export function rectBounds(quads: number[][]) {
  if (
    !quads.length ||
    quads.some((quad) => quad.length !== 8 || !quad.every(Number.isFinite))
  ) {
    throw new Error("Invalid PDF highlight coordinates.");
  }
  const xs = quads.flatMap((quad) => quad.filter((_, i) => i % 2 === 0));
  const ys = quads.flatMap((quad) => quad.filter((_, i) => i % 2 === 1));
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

export async function annotatePdf(
  bytes: Uint8Array,
  annotations: Annotation[],
) {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  for (const row of annotations) {
    if (!row.pdfPage || row.pdfPage > pdf.getPageCount())
      throw new Error("Missing PDF page.");
    const page = pdf.getPage(row.pdfPage - 1);
    const quads = row.pdfQuads ?? [];
    const height = page.getHeight();
    const appearance = quads.length
      ? {
          Subtype: row.mark==="underline"?"Underline":row.mark==="box"?"Square":row.mark==="circle"?"Circle":"Highlight",
          Rect: rectBounds(quads),
          ...(row.mark==='box'||row.mark==='circle'?{Border:[0,0,2]}:{QuadPoints:quads.flat()}),
          CA: !row.mark||row.mark==='highlight'?0.48:1,
        }
      : {
          Subtype: "Text",
          Rect: [20, height - 44, 44, height - 20],
          Name: "Comment",
        };
    const dict = pdf.context.obj({
      Type: "Annot",
      ...appearance,
      P: page.ref,
      F: 4,
      C: palette[row.color].map((value) => value / 255),
      T: PDFHexString.fromText("Gari"),
      NM: PDFHexString.fromText(row.id),
      Contents: PDFHexString.fromText(row.note),
    });
    page.node.addAnnot(pdf.context.register(dict));
  }
  return pdf.save();
}
