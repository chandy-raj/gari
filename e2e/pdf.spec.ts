// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFile } from "node:fs/promises";
import { PDFDocument, PDFHexString, PDFName } from "pdf-lib";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixture";

async function openPdf(page: Page) {
  const pdf = await PDFDocument.create();
  const first = pdf.addPage([500, 360]);
  first.drawText("A garden of moss", { x: 58, y: 245, size: 22 });
  const ref = pdf.context.register(
    pdf.context.obj({
      Type: "Annot",
      Subtype: "Text",
      Rect: [40, 90, 60, 110],
      Contents: PDFHexString.fromText("Existing field note"),
    }),
  );
  first.node.addAnnot(ref);
  pdf.addPage([500, 360]).drawText("Second leaf", { x: 58, y: 245 });
  await page.getByRole('button',{name:'Add',exact:true}).click();
  const chooser=page.waitForEvent('filechooser');
  await page.getByRole('button',{name:'Upload document',exact:true}).click();
  await (await chooser).setFiles({
    name: "Botany.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await pdf.save()),
  });
  const text = page
    .locator(".pdf-text span")
    .filter({ hasText: "A garden of moss" });
  await expect(text).toHaveCount(1);
  await expect(
    page.getByText("Existing field note", { exact: true }),
  ).toBeVisible();
  await text.selectText();
  await page
    .getByRole("button", { name: "Highlight PDF", exact: true })
    .click();
  const note = page.getByLabel("PDF note", { exact: true });
  await note.fill("Observe again in spring");
  await expect(page.locator(".pdf-viewer output")).toHaveText("Saved");
}

test("D-22 annotate a selected local PDF, browse pages, reopen offline and read embedded notes", async ({
  library,
}, info) => {
  await openPdf(library);
  await expect(library.locator(".pdf-mark")).toHaveCount(1);
  await library.getByRole("button", { name: "Next page" }).click();
  await expect(library.locator(".pdf-text")).toContainText("Second leaf");
  await library.getByRole("button", { name: "Previous page" }).click();
  await expect(library.getByLabel("PDF note", { exact: true })).toHaveValue(
    "Observe again in spring",
  );
  await expect(library.locator(".pdf-mark")).toBeVisible();
  // PDF.js replaces the text layer asynchronously when navigating back.
  // Measure only the restored first-page passage, never a stale or empty span.
  const passage = library
    .locator(".pdf-text span")
    .filter({ hasText: "A garden of moss" });
  await expect(passage).toBeVisible();
  const mark = await library.locator(".pdf-mark").boundingBox();
  const text = await passage.boundingBox();
  expect(Math.abs(mark!.x - text!.x)).toBeLessThan(3);
  expect(Math.abs(mark!.y - text!.y)).toBeLessThan(12);
  expect(mark!.width).toBeGreaterThan(150);
  await library.screenshot({
    path: info.outputPath("reader.png"),
    fullPage: true,
  });
  await library.emulateMedia({ colorScheme: "dark" });
  await library.screenshot({
    path: info.outputPath("reader-dark.png"),
    fullPage: true,
  });
  await library.context().setOffline(true);
  await library.reload();
  await library
    .locator("article .source")
    .filter({ hasText: "Botany.pdf" })
    .first()
    .click();
  await expect(library.getByLabel("PDF note", { exact: true })).toHaveValue(
    "Observe again in spring",
  );
  await expect(library.locator(".pdf-mark")).toHaveCount(1);
});

test("Partial D-23 exported file retains original notes and adds a standard highlight with contents and coordinates", async ({
  library,
}) => {
  await openPdf(library);
  const download = library.waitForEvent("download");
  await library.getByRole("button", { name: "Export PDF" }).click();
  const bytes = await readFile(await (await download).path());
  const saved = await PDFDocument.load(bytes);
  const annotations = saved.getPage(0).node.Annots()!;
  expect(annotations.size()).toBe(2);
  const original = saved.context.lookup(annotations.get(0));
  expect(original?.toString()).toContain("/Subtype /Text");
  const annotation = saved.context.lookup(annotations.get(1));
  expect(annotation?.toString()).toContain("/Subtype /Highlight");
  expect(annotation?.toString()).toContain("/QuadPoints");
  if (!annotation || !("get" in annotation))
    throw Error("Missing annotation dictionary");
  const contents = (annotation as import("pdf-lib").PDFDict).get(
    PDFName.of("Contents"),
  ) as PDFHexString;
  expect(contents.decodeText()).toEqual("Observe again in spring");
  await library.getByLabel("Open local PDF").setInputFiles({
    name: "Annotated.pdf",
    mimeType: "application/pdf",
    buffer: bytes,
  });
  await expect(library.locator(".pdf-notes > span")).toHaveText([
    "Existing field note",
    "Observe again in spring",
  ]);
});

test("L-11 PDF strokes persist across page changes and export as standard PDF annotations", async ({library})=>{
  await openPdf(library);
  for(const shape of ['underline','box','circle']){
    await library.getByLabel('PDF mark',{exact:true}).selectOption(shape);
    await library.locator('.pdf-text span').filter({hasText:'A garden of moss'}).selectText();
    await library.getByRole('button',{name:'Apply PDF mark'}).click();
    await expect(library.locator('.pdf-mark.'+shape)).toBeVisible();
    await library.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
    await expect(library.getByLabel('PDF note',{exact:true}).last()).not.toBeFocused();
  }
  await library.getByRole('button',{name:'Next page'}).click();
  await library.getByRole('button',{name:'Previous page'}).click();
  await expect(library.locator('.pdf-mark')).toHaveCount(4);
  const download=library.waitForEvent('download');
  await library.getByRole('button',{name:'Export PDF'}).click();
  const pdf=await PDFDocument.load(await readFile(await(await download).path()));
  const annotations=pdf.getPage(0).node.Annots()!;
  // The encrypted store does not promise insertion order. Check every dictionary.
  const types=Array.from({length:annotations.size()},(_,index)=>{
    const entry=pdf.context.lookup(annotations.get(index)) as import('pdf-lib').PDFDict;
    expect(entry.get(PDFName.of('Rect'))).toBeTruthy();
    return String(entry.get(PDFName.of('Subtype')));
  });
  expect(types.sort()).toEqual(['/Circle','/Highlight','/Square','/Text','/Underline']);
});
