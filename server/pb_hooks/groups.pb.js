// SPDX-License-Identifier: AGPL-3.0-or-later
routerAdd('POST', '/api/gari/join', e => {
  const body = e.requestInfo().body
  if (typeof body.token !== 'string' || body.token.length !== 36 ||
      typeof body.envelope !== 'string' || !body.envelope || body.envelope.length > 8192) {
    throw new BadRequestError('Invalid invitation')
  }
  $app.runInTransaction(tx => {
    const invite = tx.findFirstRecordByData('invites', 'token', body.token)
    if (Date.now() - Date.parse(invite.getString('created').replace(' ', 'T')) > 7 * 86400000) {
      throw new BadRequestError('Invitation expired')
    }
    const group = tx.findRecordById('circles', invite.getString('circle'))
    const modern=!!invite.getString('wrapping') && !!invite.getString('packet')
    if (invite.getInt('epoch') !== group.getInt('epoch') || (group.getInt('epoch') && !modern) ||
        (!!body.slot !== modern) || (modern && (body.slot !== body.token || body.circle !== group.id))) {
      throw new BadRequestError('Invitation needs to be renewed')
    }
    if (group.getString('owner') === e.auth.id) throw new BadRequestError('Already owner')
    for (const field of ['viewers', 'editors']) {
      const members = group.getStringSlice(field).filter(id => id !== e.auth.id)
      if (field === invite.getString('role') + 's') members.push(e.auth.id)
      group.set(field, members)
    }
    tx.save(group)
    const [existing] = tx.findRecordsByFilter('memberships', 'owner = {:owner} && circle = {:circle}', '', 1, 0,
      {owner:e.auth.id, circle:group.id})
    const membership = existing || new Record(tx.findCollectionByNameOrId('memberships'))
    membership.set('owner', e.auth.id)
    membership.set('circle', group.id)
    membership.set('payload', body.envelope)
    membership.set('slot', modern?body.slot:'')
    membership.set('wrapping', invite.getString('wrapping'))
    membership.set('packet', invite.getString('packet'))
    membership.set('epoch', group.getInt('epoch'))
    tx.save(membership)
    tx.delete(invite)
  })
  return e.noContent(204)
}, $apis.requireAuth('users'))
