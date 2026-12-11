// SPDX-License-Identifier: AGPL-3.0-or-later
// PocketBase applies this migration transactionally before accepting requests.
migrate(app => {
  const settings = app.settings()
  settings.meta.appName = 'Gari'
  settings.logs.maxDays = 1
  settings.logs.logIP = false
  settings.logs.logAuthId = false
  settings.rateLimits.enabled = true
  settings.rateLimits.rules = [
    { label: 'users:auth', duration: 60, maxRequests: 12 },
    { label: 'users:create', duration: 60, maxRequests: 10 },
    { label: '/api/', duration: 60, maxRequests: 300 },
  ]
  app.save(settings)

  const users = app.findCollectionByNameOrId('users')
  users.listRule = null
  users.viewRule = 'id = @request.auth.id'
  users.createRule = ''
  users.updateRule = 'id = @request.auth.id'
  users.deleteRule = 'id = @request.auth.id'
  users.authToken.duration = 3600
  users.otp.enabled = true
  users.otp.length = 8
  users.otp.duration = 600
  app.save(users)

  const owned = '@request.auth.id != "" && owner = @request.auth.id'
  function appendOnly(name, fields, column) {
    const collection = new Collection({
      type: 'base', name,
      createRule: '@request.auth.id != "" && @request.body.owner = @request.auth.id',
      listRule: owned, viewRule: owned, updateRule: null, deleteRule: null,
      fields: [
        { name: 'owner', type: 'relation', collectionId: users.id, required: true,
          maxSelect: 1, cascadeDelete: true },
        ...fields,
      ],
      indexes: ['CREATE UNIQUE INDEX idx_' + name + '_owner ON ' + name + ' (' + column + ')'],
    })
    app.save(collection)
  }
  appendOnly('vaults', [
    { name: 'verifier', type: 'text', required: true, pattern: '^[0-9a-f]{64}$', max: 64 },
  ], 'owner')
  appendOnly('changes', [
    { name: 'payload', type: 'text', required: true, max: 12582912 },
    { name: 'batch', type: 'text', required: true, max: 64 },
    { name: 'created', type: 'autodate', onCreate: true },
  ], 'owner, batch')
})
