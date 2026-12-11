// SPDX-License-Identifier: AGPL-3.0-or-later
import { vaultFixture } from "./vault";
import { test, expect } from "./fixture";
import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";

async function capture(article: Page) {
  const context = article.context();
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  await article.bringToFront();
  const root = await context.browser()!.newBrowserCDPSession();
  // The screenshot action lives in Chrome's native panel. Launching an
  // extension page as a tab would switch away from the page being captured.
  const extensionId = new URL(worker.url()).hostname;
  const panelTarget = async () =>
    (await root.send("Target.getTargets", { filter: [{}] })).targetInfos.find(
      (t) => t.type === "page" && t.url === "chrome-extension://" + extensionId + "/sidebar.html",
    );
  let editor: Page;
  let bounds = { width: 0, height: 0 };
  try {
    if (!(await panelTarget())) {
      const { targetInfos } = await root.send("Target.getTargets", { filter: [{ type: "tab" }] });
      const tab = targetInfos.find((t) => t.url === article.url());
      if (!tab) throw Error("Article tab unavailable.");
      await expect
        .poll(() =>
          worker.evaluate(async () => {
            const api = (globalThis as unknown as { chrome: typeof import("wxt/browser").browser }).chrome;
            return api.action.onClicked.hasListeners();
          }),
        )
        .toBe(true);
      await root.send("Extensions.triggerAction", { id: extensionId, targetId: tab.targetId });
    }
    await expect.poll(panelTarget).toBeTruthy();
    // A toolbar click must grant activeTab without permanent host access.
    await expect
      .poll(() =>
        worker.evaluate(async () => {
          const api = (globalThis as unknown as { chrome: typeof import("wxt/browser").browser }).chrome;
          return (await api.tabs.query({ active: true, currentWindow: true }))[0]?.url;
        }),
      )
      .toBe(article.url());
    const { sessionId } = await root.send("Target.attachToTarget", {
      targetId: (await panelTarget())!.targetId,
      flatten: false,
    });
    let sequence = 0;
    async function send(method: string, params: object) {
      const id = ++sequence;
      const response = new Promise<unknown>((resolve, reject) => {
        const receive = (event: { sessionId: string; message: string }) => {
          if (event.sessionId !== sessionId) return;
          const reply = JSON.parse(event.message);
          if (reply.id !== id) return;
          root.off("Target.receivedMessageFromTarget", receive);
          if (reply.error || reply.result?.exceptionDetails) reject(Error("Panel action failed: " + method));
          else resolve(reply.result?.result?.value);
        };
        root.on("Target.receivedMessageFromTarget", receive);
      });
      await root.send("Target.sendMessageToTarget", {
        sessionId,
        message: JSON.stringify({ id, method, params }),
      });
      return response;
    }
    async function click(name: "More" | "Screenshot") {
      const locate = () =>
        send("Runtime.evaluate", {
          returnByValue: true,
          expression: `(() => {
          const control = [...document.querySelectorAll("button:not(:disabled)")].find(button =>
            (button.ariaLabel || button.textContent.trim()) === "${name}");
          if (!control || !control.getClientRects().length) return null;
          const rect = control.getBoundingClientRect();
          return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
        })()`,
        });
      await expect.poll(locate).toBeTruthy();
      const point = (await locate()) as { x: number; y: number };
      for (const type of ["mousePressed", "mouseReleased"])
        await send("Input.dispatchMouseEvent", { type, ...point, button: "left", clickCount: 1 });
    }
    await click("More");
    // The panel slides into the browser window. tabs.query reports the real
    // visible area, whereas Playwright keeps innerWidth fixed during emulation.
    let stable = 0;
    await expect
      .poll(
        async () => {
          const size = await worker.evaluate(async () => {
            const api = (globalThis as unknown as { chrome: typeof import("wxt/browser").browser }).chrome;
            const [tab] = await api.tabs.query({ active: true, currentWindow: true });
            return { width: tab?.width ?? 0, height: tab?.height ?? 0 };
          });
          stable =
            size.width && size.height && size.width === bounds.width && size.height === bounds.height
              ? stable + 1
              : 0;
          bounds = size;
          return stable;
        },
        { intervals: [100] },
      )
      .toBeGreaterThanOrEqual(2);
    [editor] = await Promise.all([context.waitForEvent("page", { timeout: 5000 }), click("Screenshot")]);
  } finally {
    await root.detach();
  }
  await expect(editor).toHaveURL(/capture=/);
  await expect(editor.getByLabel("Screenshot canvas")).toBeVisible();
  return { editor, bounds };
}

async function capturedSize(library: Page) {
  const png = await vaultFixture<string>(
    library,
    "db.captures.get(arg).then(row=>row.image)",
    new URL(library.url()).searchParams.get("capture"),
  );
  return library.evaluate(async (source) => {
    const image = new Image();
    image.src = source;
    await image.decode();
    return { width: image.naturalWidth, height: image.naturalHeight };
  }, png);
}

test("D-21 capture crops at source resolution, draws arrow, box and text, and saves the image to its page", async ({
  article,
}, info) => {
  const { editor: library } = await capture(article);
  const canvas = library.getByLabel("Screenshot canvas");
  const size = () => canvas.evaluate((node: HTMLCanvasElement) => [node.width, node.height]);
  const original = await size();
  // The native toolbar can resize the visible tab during capture.
  // Compare the first canvas frame with the exact PNG returned by the browser.
  const captured = await capturedSize(library);
  expect(original).toEqual([captured.width, captured.height]);
  const drag = async (x1: number, y1: number, x2: number, y2: number) => {
    const rect = (await canvas.boundingBox())!;
    await library.mouse.move(rect.x + rect.width * x1, rect.y + rect.height * y1);
    await library.mouse.down();
    await library.mouse.move(rect.x + rect.width * x2, rect.y + rect.height * y2, { steps: 4 });
    await library.mouse.up();
  };
  await drag(0.1, 0.1, 0.9, 0.8);
  await expect.poll(async () => Math.abs((await size())[0]! - original[0]! * 0.8)).toBeLessThan(5);
  await library.getByRole("button", { name: "Undo" }).click();
  await expect.poll(size).toEqual(original);
  await drag(0.1, 0.1, 0.9, 0.8);
  await library.getByRole("button", { name: "Arrow", exact: true }).click();
  await drag(0.2, 0.45, 0.4, 0.55);
  await library.getByRole("button", { name: "Box", exact: true }).click();
  await drag(0.2, 0.2, 0.7, 0.35);
  await library.getByRole("button", { name: "Text", exact: true }).click();
  await library.getByLabel("Text to add").fill("Moss");
  await canvas.click({ position: { x: 70, y: 90 } });
  const marked = await canvas.evaluate((node: HTMLCanvasElement) => {
    const pixels = node.getContext("2d")!.getImageData(0, 0, node.width, node.height).data;
    let count = 0;
    for (let i = 0; i < pixels.length; i += 4)
      if (pixels[i] === 151 && pixels[i + 1] === 61 && pixels[i + 2] === 36) count++;
    return count;
  });
  expect(marked).toBeGreaterThan(1800);
  expect(
    (await new AxeBuilder({ page: library }).setLegacyMode().include(".capture").analyze()).violations,
  ).toEqual([]);
  await library.screenshot({
    path: info.outputPath("capture-light.png"),
    animations: "disabled",
  });
  await library.emulateMedia({ colorScheme: "dark" });
  await library.screenshot({
    path: info.outputPath("capture-dark.png"),
    animations: "disabled",
  });
  await library.getByRole("button", { name: "Save screenshot" }).click();
  await expect(library).not.toHaveURL(/capture=/);
  await library.getByRole("button", { name: "Images", exact: true }).click();
  const card = library.locator("article");
  await expect(card.locator("img")).toHaveCount(1);
  await expect(card.locator(".source")).toHaveAttribute("href", article.url());
  await library.reload();
  await library.getByRole("button", { name: "Images", exact: true }).click();
  await expect(library.locator("article img")).toBeVisible();
});

test("Screenshot editor accepts the full visible area and discards an unfinished crop without leaking it", async ({
  article,
}) => {
  let { editor: library } = await capture(article);
  const original = await capturedSize(library);
  await library.getByRole("button", { name: "Save screenshot" }).click();
  await library.getByRole("button", { name: "Images", exact: true }).click();
  const size = await library.locator("article img").evaluate(async (node: HTMLImageElement) => {
    await node.decode();
    return { width: node.naturalWidth, height: node.naturalHeight };
  });
  expect(size).toEqual(original);
  ({ editor: library } = await capture(article));
  await library.getByRole("button", { name: "Discard screenshot" }).click();
  await expect(library).not.toHaveURL(/capture=/);
  await library.getByRole("button", { name: "Images", exact: true }).click();
  await expect(library.locator("article img")).toHaveCount(1);
});

test.describe("High-density displays", () => {
  test.use({ deviceScaleFactor: 2 });

  test("D-21 preserves two device pixels per CSS pixel before and after cropping", async ({ article }) => {
    expect(await article.evaluate(() => devicePixelRatio)).toBe(2);
    const { editor: library, bounds } = await capture(article);
    const canvas = library.getByLabel("Screenshot canvas");
    const dimensions = () =>
      canvas.evaluate((node: HTMLCanvasElement) => ({
        width: node.width,
        height: node.height,
      }));
    const original = await dimensions();
    expect(original.width).toBe(bounds.width * 2);
    expect(original.height).toBe(bounds.height * 2);
    const rect = (await canvas.boundingBox())!;
    const start = { x: rect.x + rect.width / 4, y: rect.y + rect.height / 4 };
    await library.mouse.move(start.x, start.y);
    await library.mouse.down();
    await library.mouse.move(start.x + rect.width / 2, start.y + rect.height / 2, { steps: 5 });
    await library.mouse.up();
    await expect.poll(async () => Math.abs((await dimensions()).width - original.width / 2)).toBeLessThan(5);
    const cropped = await dimensions();
    expect(Math.abs(cropped.height - original.height / 2)).toBeLessThan(5);
    await library.getByRole("button", { name: "Save screenshot" }).click();
    await library.getByRole("button", { name: "Images", exact: true }).click();
    const image = library.locator("article img");
    await expect(image).toBeVisible();
    expect(
      await image.evaluate(async (node: HTMLImageElement) => {
        await node.decode();
        return { width: node.naturalWidth, height: node.naturalHeight };
      }),
    ).toEqual(cropped);
  });
});
