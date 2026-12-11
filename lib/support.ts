// SPDX-License-Identifier: AGPL-3.0-or-later
import { db } from "./db";

export function supportUrl(input: unknown) {
  if (typeof input !== "string") return;
  try {
    const url = new URL(input);
    if (url.protocol !== "https:" || url.port || url.username || url.password)
      return;
    if (!/^(www\.)?(buymeacoffee\.com|ko-fi\.com)$/.test(url.hostname)) return;
    if (!/^\/[a-z0-9_-]+\/?$/i.test(url.pathname) || url.search || url.hash)
      return;
    return url.href;
  } catch {
    return;
  }
}
export const coffee = supportUrl(import.meta.env.WXT_COFFEE_URL);

export async function recordHighlight() {
  await db.transaction("rw", db.support, async () => {
    const state = (await db.support.get("highlights")) ?? {
      id: "highlights",
      count: 0,
      seen: false,
    };
    if (state.seen || state.count >= 50) return;
    await db.support.put({ ...state, count: state.count + 1 });
  });
}
export async function claimSupportLine() {
  return db.transaction("rw", db.support, async () => {
    const state = await db.support.get("highlights");
    if (!state || state.seen || state.count < 50) return false;
    await db.support.put({ ...state, seen: true });
    return true;
  });
}
