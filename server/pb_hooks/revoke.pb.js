// SPDX-License-Identifier: AGPL-3.0-or-later
routerAdd('POST', '/api/gari/revoke', e => {
  e.app.runInTransaction(tx => {
    const account = e.auth
    account.refreshTokenKey()
    tx.save(account)
    tx.db().newQuery('DELETE FROM device_sessions WHERE owner = {:owner}').bind({owner:account.id}).execute()
  })
  return e.noContent(204)
}, $apis.requireAuth('users'))
