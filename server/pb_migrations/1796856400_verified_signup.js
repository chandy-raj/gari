// SPDX-License-Identifier: AGPL-3.0-or-later
// Default-deny even if request hooks are unavailable. The OTP transaction
// creates the verified record internally, outside public API access rules.
migrate(app=>{
 const users=app.findCollectionByNameOrId('users')
 if($os.getenv('GARI_TEST_LEGACY_REGISTRATION')!=='1')users.createRule=null
 app.save(users)
})
