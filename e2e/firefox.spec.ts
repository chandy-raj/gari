// SPDX-License-Identifier: AGPL-3.0-or-later
import { firefoxId } from '../lib/v1-compat';
import { once } from "node:events";
import { createConnection, createServer } from "node:net";
import path from "node:path";
import { expect, test } from "@playwright/test";

async function loopbackPort() {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (!address || typeof address === "string")
    throw new Error("Missing loopback address.");
  return address.port;
}

// Playwright has no installAddon API. Firefox's developer tools expose the
// same temporary installation operation used by about:debugging.
async function install(port: number) {
  const socket = createConnection(port, "127.0.0.1");
  socket.setTimeout(10000, () =>
    socket.destroy(new Error("Firefox developer API timed out.")),
  );
  const send = (payload: Record<string, string>) => {
    const packet = JSON.stringify(payload);
    socket.write(Buffer.byteLength(packet) + ":" + packet);
  };
  let bytes = Buffer.alloc(0);
  try {
    for await (const chunk of socket) {
      bytes = Buffer.concat([bytes, chunk]);
      while (bytes.includes(58)) {
        const delimiter = bytes.indexOf(58);
        const count = Number(bytes.subarray(0, delimiter).toString());
        if (!Number.isSafeInteger(count) || count < 1)
          throw new Error("Invalid debugger packet.");
        const end = delimiter + 1 + count;
        if (bytes.length < end) break;
        const packet = JSON.parse(
          bytes.subarray(delimiter + 1, end).toString(),
        );
        bytes = bytes.subarray(end);
        if (packet.error) throw new Error(packet.message || packet.error);
        if (packet.applicationType) send({ to: "root", type: "getRoot" });
        else if (packet.addonsActor)
          send({
            to: packet.addonsActor,
            type: "installTemporaryAddon",
            addonPath: path.resolve(".output/firefox-mv3"),
          });
        else if (packet.addon) {
          expect(packet.addon.id).toBe(firefoxId);
          return;
        }
      }
    }
    throw new Error("Firefox ended the installation session.");
  } finally {
    socket.destroy();
  }
}

test("Partial D-46 Firefox MV3 content, linked sticky persistence, library and popup search in the extension frame", async ({
  playwright,
}, info) => {
  const port = await loopbackPort();
  const context = await playwright.firefox.launchPersistentContext("", {
    headless: true,
    args: ["--start-debugger-server", String(port)],
    firefoxUserPrefs: {
      "devtools.debugger.remote-enabled": true,
      "devtools.debugger.prompt-connection": false,
      "devtools.debugger.force-local": true,
      "devtools.chrome.enabled": true,
    },
  });
  try {
    await install(port);
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("https://example.org/garden*", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><html lang="en"><title>Field guide</title><main><p>A patch of moss beneath the oak.</p></main></html>',
      }),
    );
    await page.goto("https://example.org/garden?token=private&part=2");
    const host = page.locator("[data-gari]");
    await host.waitFor({ state: "attached" });
    await page.locator("p").selectText();
    await page.getByRole("button", { name: "Highlight + Sticky Note" }).click();
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    await page.keyboard.press("Alt+s");
    await expect(page.locator('iframe[title="Page annotations"]')).toHaveCount(0);
    const selector = 'iframe[title="Sticky note"]';
    const side = page.frameLocator(selector);
    await side.getByRole('button',{name:'Restore sticky'}).click();
    await side.getByLabel("Sticky note", { exact: true }).fill("A Firefox specimen");
    await expect(side.locator("output")).toHaveText("Saved");
    await page.reload();
    await host.waitFor({ state: "attached" });
    await page.keyboard.press("Alt+s");
    await expect(side.getByLabel("Sticky note", { exact: true })).toHaveValue(
      "A Firefox specimen",
    );
    await page.screenshot({ path: info.outputPath("firefox-sidebar.png") });
    // Firefox's Playwright transport excludes top-level extension pages.
    // Navigate the add-on's own frame to the packaged UI, preserving its storage origin.
    for (const view of ["library", "popup"]) {
      const frame = page
        .frames()
        .find((frame) => frame.url().startsWith("moz-extension://"));
      if (!frame) throw new Error("Missing add-on frame.");
      await frame.evaluate(
        (view) => location.assign("/" + view + ".html"),
        view,
      );
      await side.getByRole("searchbox").fill("specimen");
      await expect(side.getByRole("article")).toContainText(
        "A Firefox specimen",
      );
      await expect(side.getByRole("article")).toContainText("A patch of moss");
      if (view === "library")
        await expect(side.locator("article .source")).toHaveAttribute(
          "href",
          /^https:\/\/example.org\/garden\?part=2#:~:text=A%20patch/,
        );
      await page
        .locator(selector)
        .screenshot({ path: info.outputPath("firefox-" + view + ".png") });
    }
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});
