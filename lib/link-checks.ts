// SPDX-License-Identifier: AGPL-3.0-or-later
type Probe = (url: string, init: RequestInit) => Promise<Response>;
export async function checkLinks(
  urls: string[],
  enabled: boolean,
  probe: Probe = fetch,
) {
  const broken: { url: string; status: number }[] = [];
  if (!enabled) return broken;
  for (const raw of new Set(urls)) {
    const url = new URL(raw);
    if (
      url.protocol !== "https:" ||
      url.search ||
      url.port ||
      url.username ||
      url.password ||
      !url.hostname.includes(".") ||
      /^[\d.]+$|\.(local|invalid|internal|localhost|test)$/i.test(url.hostname)
    )
      continue;
    try {
      const response = await probe(raw, {
        method: "HEAD",
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(5000),
      });
      if ([404, 410].includes(response.status))
        broken.push({ url: raw, status: response.status });
    } catch {
      // Offline, access denied and temporary server errors are inconclusive.
    }
  }
  return broken;
}
