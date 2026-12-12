// SPDX-License-Identifier: AGPL-3.0-or-later
migrate(app => {
  const users = app.findCollectionByNameOrId('users')
  app.save(new Collection({
    type:'base', name:'device_sessions',
    fields:[
      {type:'relation', name:'owner', required:true, collectionId:users.id, maxSelect:1, cascadeDelete:true},
      {type:'text', name:'digest', required:true, hidden:true, max:64},
      {type:'text', name:'label', required:true, max:40},
      {type:'autodate', name:'seen', onCreate:true, onUpdate:true},
    ],
    indexes:['CREATE UNIQUE INDEX idx_session_digest ON device_sessions (digest)',
      'CREATE INDEX idx_session_owner ON device_sessions (owner)'],
  }))
})
