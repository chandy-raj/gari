// SPDX-License-Identifier: AGPL-3.0-or-later
import { it, expect, vi } from "vitest";
import { checkLinks } from "../lib/link-checks";
it("makes no requests by default and anonymously checks eligible links once when enabled", async () => {
  const head = vi.fn(async () => new Response(null, { status: 404 }));
  const urls = [
    "https://example.org/a",
    "https://example.org/a",
    "http://127.0.0.1:8090",
    "https://example.org/?q=secret",
    "https://192.168.1.2/",
  ];
  expect(await checkLinks(urls, false, head)).toEqual([]);
  expect(head).not.toHaveBeenCalled();
  expect(await checkLinks(urls, true, head)).toEqual([
    { url: urls[0], status: 404 },
  ]);
  expect(head).toHaveBeenCalledTimes(1);
  expect(head).toHaveBeenCalledWith(
    urls[0],
    expect.objectContaining({
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      method: "HEAD",
    }),
  );
});
