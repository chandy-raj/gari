// SPDX-License-Identifier: AGPL-3.0-or-later
import {panelFor} from './v2-navigation';
import {vaultFixture} from './vault';
import { test, expect } from "./fixture";

test("support line respects configuration, appears once after fifty highlights and can be dismissed", async ({
  library,
  article,
}, info) => {
  await expect(
    library.getByText("No annotations", { exact: true }),
  ).toBeVisible();
  const configured = process.env.WXT_COFFEE_URL;
  const support = library.getByRole("link", { name: "☕ $4" });
  if (configured) await expect(support).toHaveAttribute("href", configured);
  else await expect(support).toHaveCount(0);
  await vaultFixture(library,'db.support.put(arg)',{id:'highlights',count:49,seen:false});
  await article.keyboard.press("Alt+s");
  let frame = (await panelFor(article));
  let link = frame.getByRole("link", { name: "☕ $4" });
  await expect(frame.getByText("No annotations")).toBeVisible();
  await expect(link).toHaveCount(0);
  await frame.getByRole("button", { name: "Back to page" }).click();
  await article.locator("p").first().selectText();
  await article.getByRole("button", {name:'Highlight + Sticky Note', exact: true }).click();
  frame=await panelFor(article);link=frame.getByRole('link',{name:'☕ $4'});
  await expect(frame.getByRole("textbox", { name: "Note" })).toBeVisible();
  if (configured) {
    await expect(link).toHaveAttribute("href", configured);
    await article.screenshot({ path: info.outputPath("optional-support.png") });
    await frame.getByRole("button", { name: "Dismiss" }).click();
  }
  await expect(link).toHaveCount(0);
  await article.reload();
  await article.locator("[data-gari]").waitFor({ state: "attached" });
  await article.keyboard.press("Alt+s");
  frame=await panelFor(article);link=frame.getByRole('link',{name:'☕ $4'});
  await frame.locator('.row-actions').getByRole('button',{name:'Note',exact:true}).click();
  await expect(frame.getByRole("textbox", { name: "Note" })).toBeVisible();
  await expect(link).toHaveCount(0);
});
