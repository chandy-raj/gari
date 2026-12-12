// SPDX-License-Identifier: AGPL-3.0-or-later
// Only loaded for a new, temporary integration-test database. Creating the
// administrator before serve prevents PocketBase opening its installer.
migrate(app => {
  const admin = new Record(app.findCollectionByNameOrId('_superusers'))
  admin.set('email', 'test-administrator@example.invalid')
  admin.set('password', $os.getenv('GARI_FIXTURE_ADMIN_PASSWORD') || $security.randomString(48))
  admin.set('verified', true)
  app.save(admin)
  const settings = app.settings()
  settings.meta.appURL = $os.getenv('GARI_TEST_URL')
  app.save(settings)
})
