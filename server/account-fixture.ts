// SPDX-License-Identifier: AGPL-3.0-or-later
import {type Page,expect} from '@playwright/test';

export async function chooseCustom(page:Page){
  const field=page.getByLabel('Sync server');
  const start=page.getByRole('button',{name:'Use custom server',exact:true});
  await expect(field.or(start)).toBeVisible();
  if(await start.isVisible())await start.click();
  await expect(field).toBeVisible();
}
