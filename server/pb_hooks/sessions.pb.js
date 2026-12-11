// SPDX-License-Identifier: AGPL-3.0-or-later
// Store a one-way token digest. A refresh atomically replaces that digest,
// preventing an old bearer token from being used or refreshed a second time.
onRecordAuthRequest(e => {
  if(!e.record.verified() && $os.getenv('GARI_TEST_LEGACY_REGISTRATION')!=='1')
    throw new UnauthorizedError('Sign in with an email code first.')
  // PocketBase 0.40 signs identical claims for concurrent logins within
  // one second. Add an independent identifier to each verified token.
  const config = e.record.collection().authToken
  const signingKey = e.record.tokenKey() + config.secret
  const claims = $security.parseJWT(e.token, signingKey)
  claims.jti = $security.randomString(32)
  e.token = $security.createJWT(claims, signingKey, config.duration)
  const token = e.token
  const owner = e.record.id
  const headers = e.requestInfo().headers
  const agent = headers['user_agent'] || ''
  const previous = e.get('gariSession')
  e.app.runInTransaction(tx => {
    let session
    if (previous) {
      const old = headers.authorization.replace(/^Bearer /i, '')
      session = tx.findFirstRecordByData('device_sessions', 'digest', $security.sha256(old))
      if (session.getString('owner') !== owner || session.id !== previous) throw new UnauthorizedError()
    } else {
      session = new Record(tx.findCollectionByNameOrId('device_sessions'))
      session.set('owner', owner)
    }
    const family = /Firefox/.test(agent) ? 'Firefox' : /Edg\//.test(agent) ? 'Edge' :
      /Chrome/.test(agent) ? 'Chromium' : /Safari/.test(agent) ? 'Safari' : 'Other client'
    session.set('label',family)
    session.set('digest',$security.sha256(token))
    tx.save(session)
  })
  return e.next()
}, 'users')

routerUse(e => {
  if (!e.auth && e.request.header.get('Authorization')) throw new UnauthorizedError('Session ended.')
  if (e.auth && e.auth.collection().name === 'users') {
    if(!e.auth.verified() && $os.getenv('GARI_TEST_LEGACY_REGISTRATION')!=='1')
      throw new UnauthorizedError('Sign in with an email code first.')
    const token = e.request.header.get('Authorization').replace(/^Bearer /i, '')
    let session
    try { session = e.app.findFirstRecordByData('device_sessions','digest',$security.sha256(token)) }
    catch { throw new UnauthorizedError('Session ended.') }
    if (session.getString('owner') !== e.auth.id) throw new UnauthorizedError('Session ended.')
    e.set('gariSession', session.id)
  }
  return e.next()
})

routerAdd('GET','/api/gari/devices',e => {
  const cutoff = new Date(Date.now() - 3600000).toISOString().replace('T', ' ')
  const records = e.app.findRecordsByFilter('device_sessions','owner = {:owner} && seen >= {:cutoff}',
    '-seen',0,0,{owner:e.auth.id,cutoff})
  return e.json(200,records.map(record => ({
    id:record.id, label:record.getString('label'), seen:record.getString('seen'),
    current:record.id === e.get('gariSession'),
  })))
}, $apis.requireAuth('users'))

routerAdd('DELETE','/api/gari/devices/{id}',e => {
  const requested = e.request.pathValue('id')
  const id = requested === 'current' ? e.get('gariSession') : requested
  const session = e.app.findRecordById('device_sessions',id)
  if (session.getString('owner') !== e.auth.id) throw new NotFoundError()
  e.app.delete(session)
  return e.noContent(204)
}, $apis.requireAuth('users'))

onRealtimeSubscribeRequest(e => {
  if (e.auth && e.auth.collection().name === 'users') {
    const id = e.get('gariSession')
    if (!id) throw new UnauthorizedError('Session ended.')
    e.client.set('gariSession',id)
  }
  return e.next()
})
onRealtimeMessageSend(e => {
  const id = e.client.get('gariSession')
  if (id) {
    try {
      const session = e.app.findRecordById('device_sessions',id)
      if (Date.now() - Date.parse(session.getString('seen').replace(' ','T')) >= 3600000) return
    } catch { return }
  }
  return e.next()
})
cronAdd('gari-expire-sessions','12 * * * *', () => {
  const cutoff = new Date(Date.now() - 3600000).toISOString().replace('T',' ')
  $app.db().newQuery('DELETE FROM device_sessions WHERE seen < {:cutoff}').bind({cutoff}).execute()
})

// Password resets and account verification can rotate the server token key.
// Remove superseded session records so connected streams lose access, too.
onRecordAfterUpdateSuccess(e => {
  if (e.record.original().tokenKey() !== e.record.tokenKey()) {
    e.app.db().newQuery('DELETE FROM device_sessions WHERE owner = {:owner}').bind({owner:e.record.id}).execute()
  }
  return e.next()
}, 'users')
