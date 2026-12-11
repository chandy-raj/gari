// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Locator } from '@playwright/test';

type CardAction = 'Note' | 'Mark read' | 'Mark unread' | 'Notes view' | 'Open offline copy' | 'Share';

export async function cardAction(card: Locator, action: CardAction) {
  await card.getByRole('button', { name: 'More actions', exact: true }).click();
  const name = action === 'Note' ? /^(Add|Edit) note$/ : action;
  await card.getByRole('menuitem', { name, exact: true }).click();
}
