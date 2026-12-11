// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { annotatePdf, rectBounds } from "../lib/pdf-export";

it("uses all line quads to compute PDF annotation bounds", () => {
  expect(
    rectBounds([
      [4, 8, 11, 8, 4, 2, 11, 2],
      [10, 20, 42, 20, 10, 8, 42, 8],
    ]),
  ).toEqual([4, 2, 42, 20]);
  expect(() => rectBounds([[2, 3]])).toThrow();
});
it("rejects invalid page references without emitting a partial file", async () => {
  const doc = await PDFDocument.create();
  doc.addPage();
  const record = {
    id: "test",
    url: "https://example.org",
    title: "Title",
    created: "2026-01-01",
    note: "text",
    color: "clay" as const,
    tags: [],
    pdfPage: 2,
    pdfQuads: [[2, 8, 6, 8, 2, 4, 6, 4]],
  };
  await expect(annotatePdf(await doc.save(), [record])).rejects.toThrow(
    /page/i,
  );
});
