// SPDX-License-Identifier: AGPL-3.0-or-later
// The server checks ownership and atomicity. It receives encrypted envelopes,
// never the group key, key history, per-invite wrapping keys or plaintext.
routerAdd(
  'GET',
  '/api/gari/groups/{id}/members',
  (e) => {
    const group = e.app.findRecordById('circles', e.request.pathValue('id'));
    if (group.getString('owner') !== e.auth.id) throw new ForbiddenError();
    const rows = e.app.findRecordsByFilter('memberships', 'circle = {:group}', 'id', 0, 0, {
      group: group.id,
    });
    return e.json(200, {
      epoch: group.getInt('epoch'),
      members: rows.map((r) => ({
        id: r.id,
        account: r.getString('owner'),
        slot: r.getString('slot'),
        wrapping: r.getString('wrapping'),
        role: group.getStringSlice('editors').includes(r.getString('owner')) ? 'editor' : 'viewer',
      })),
    });
  },
  $apis.requireAuth('users'),
);

routerAdd(
  'POST',
  '/api/gari/groups/{id}/rotate',
  (e) => {
    const body = e.requestInfo().body;
    const invalid = () => new BadRequestError('Membership changed. Refresh the member list before rotating.');
    const envelope = (v) =>
      typeof v === 'string' && v.length >= 40 && v.length <= 65536 && /^[A-Za-z0-9+/]+={0,2}$/.test(v);
    if (!envelope(body.payload) || !Array.isArray(body.remaining) || typeof body.remove !== 'string')
      throw invalid();
    e.app.runInTransaction((tx) => {
      const group = tx.findRecordById('circles', e.request.pathValue('id'));
      if (group.getString('owner') !== e.auth.id) throw new ForbiddenError();
      const epoch = group.getInt('epoch');
      if (epoch !== body.epoch || body.payload === group.getString('payload')) throw invalid();
      const rows = tx.findRecordsByFilter('memberships', 'circle = {:id}', 'id', 0, 0, { id: group.id });
      const removed = rows.find((r) => r.id === body.remove);
      if (!removed || removed.getString('slot') !== body.slot || body.remaining.length !== rows.length - 1)
        throw invalid();
      const editors = group.getStringSlice('editors');
      const viewers = group.getStringSlice('viewers');
      if (rows.length !== editors.length + viewers.length) throw invalid();
      for (const row of rows) {
        const account = row.getString('owner');
        if (!editors.includes(account) && !viewers.includes(account)) throw invalid();
        if (row.id === removed.id) continue;
        const packet = body.remaining.find((item) => item.id === row.id);
        if (
          !packet ||
          !packet.slot ||
          packet.slot !== row.getString('slot') ||
          !row.getString('wrapping') ||
          row.getInt('epoch') !== epoch ||
          !envelope(packet.packet) ||
          row.getString('packet') === packet.packet
        )
          throw invalid();
        row.set('packet', packet.packet);
        row.set('epoch', epoch + 1);
        tx.save(row);
      }
      const untilRemoved = removed.getString('owner');
      group.set(
        'editors',
        editors.filter((id) => id !== untilRemoved),
      );
      group.set(
        'viewers',
        viewers.filter((id) => id !== untilRemoved),
      );
      group.set('payload', body.payload);
      group.set('epoch', epoch + 1);
      tx.save(group);
      tx.delete(removed);
      for (const invite of tx.findRecordsByFilter('invites', 'circle = {:id}', '', 0, 0, { id: group.id }))
        tx.delete(invite);
    });
    return e.noContent(204);
  },
  $apis.requireAuth('users'),
);

routerAdd(
  'POST',
  '/api/gari/groups/{id}/post',
  (e) => {
    const body = e.requestInfo().body;
    if (typeof body.payload !== 'string' || !body.payload.length || body.payload.length > 12582912)
      throw new BadRequestError();
    let id = '';
    e.app.runInTransaction((tx) => {
      const group = tx.findRecordById('circles', e.request.pathValue('id'));
      if (group.getString('owner') !== e.auth.id && !group.getStringSlice('editors').includes(e.auth.id))
        throw new ForbiddenError();
      if (group.getInt('epoch') !== body.epoch)
        throw new BadRequestError('Group keys changed. Refresh groups.');
      const record = new Record(tx.findCollectionByNameOrId('posts'));
      record.set('circle', group.id);
      record.set('author', e.auth.id);
      record.set('payload', body.payload);
      record.set('epoch', body.epoch);
      tx.save(record);
      id = record.id;
    });
    return e.json(200, { id });
  },
  $apis.requireAuth('users'),
);
