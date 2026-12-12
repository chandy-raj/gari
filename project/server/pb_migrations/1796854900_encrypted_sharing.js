// SPDX-License-Identifier: AGPL-3.0-or-later
migrate(app => {
  const users = app.findCollectionByNameOrId('users')
  const relation = (name, target, max = 1) => ({
    type: 'relation', name, collectionId: target.id, maxSelect: max, required: max === 1, cascadeDelete: max === 1,
  })
  const payload = {type: 'text', name: 'payload', required: true, max: 12582912}
  const owned = '@request.auth.id != "" && owner = @request.auth.id'
  const create = '@request.auth.id != "" && @request.body.owner = @request.auth.id'
  app.save(new Collection({
    type:'base', name:'shares', createRule: create, listRule: owned, viewRule: '', deleteRule: owned,
    fields: [relation('owner', users), payload],
  }))
  // Only the join handler can modify membership. Distinct role arrays avoid
  // granting edit rights by matching two different membership records.
  const circles = new Collection({
    type:'base', name:'circles',
    createRule: create + ' && @request.body.editors:isset = false && @request.body.viewers:isset = false',
    listRule: owned, viewRule: owned, deleteRule: owned,
    fields: [relation('owner', users), payload, relation('viewers', users, 1000), relation('editors', users, 1000)],
  })
  app.save(circles)
  const ownerRule = '@request.auth.id != "" && circle.owner = @request.auth.id'
  app.save(new Collection({
    type:'base', name:'invites', listRule: ownerRule, viewRule: ownerRule, createRule: ownerRule, deleteRule: ownerRule,
    fields: [relation('circle', circles), {type:'select', name:'role', values:['viewer','editor'], required:true, maxSelect:1},
      {type:'text', name:'token', required:true, min:36, max:64}, {type:'autodate', name:'created', onCreate:true}],
    indexes: ['CREATE UNIQUE INDEX idx_invites_token ON invites (token)'],
  }))
  app.save(new Collection({
    type:'base', name:'memberships', listRule:owned, viewRule:owned,
    fields:[relation('owner', users), relation('circle', circles), payload],
    indexes:['CREATE UNIQUE INDEX idx_memberships_member ON memberships (owner, circle)'],
  }))
  const writer = '(circle.owner = @request.auth.id || circle.editors.id ?= @request.auth.id)'
  const member = '@request.auth.id != "" && (' + writer + ' || circle.viewers.id ?= @request.auth.id)'
  app.save(new Collection({
    type:'base', name:'posts', listRule:member, viewRule:member,
    createRule:'@request.auth.id != "" && author = @request.auth.id && ' + writer,
    fields:[relation('circle', circles), relation('author', users), payload, {type:'autodate', name:'created', onCreate:true}],
  }))
})
