// SPDX-License-Identifier: AGPL-3.0-or-later
// Epoch zero preserves existing groups and posts. Only the owner can prepare
// new envelopes. A legacy member must accept a fresh invitation before it can
// receive a rotated key. Never infer an independent secret from the old group key.
migrate((app) => {
  for (const name of ['circles', 'posts', 'invites', 'memberships']) {
    const table = app.findCollectionByNameOrId(name);
    table.fields.add(new NumberField({ name: 'epoch', onlyInt: true, min: 0 }));
    if (name === 'memberships' || name === 'invites') {
      table.fields.add(new TextField({ name: 'wrapping', max: 512 }));
      table.fields.add(new TextField({ name: 'packet', max: 65536 }));
    }
    if (name === 'memberships') table.fields.add(new TextField({ name: 'slot', max: 64 }));
    if (name === 'circles') table.createRule += ' && epoch = 0';
    // New writes use the transactional endpoint. After rotation a stale
    // installation cannot fall back to creating old-key posts directly.
    if (name === 'posts') table.createRule += ' && circle.epoch = 0 && epoch = 0';
    if (name === 'invites')
      table.createRule += ' && epoch = circle.epoch && (epoch = 0 || (wrapping != "" && packet != ""))';
    app.save(table);
  }
});
