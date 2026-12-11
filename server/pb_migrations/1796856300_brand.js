// SPDX-License-Identifier: AGPL-3.0-or-later
// Older servers have already applied the previous mail template migration.
migrate(app => {
  // Match only the shipped defaults, preserving custom installation names.
  const previous = 'Larder'
  const oldName = new RegExp(previous, 'g')
  const oldLogin = new RegExp('#' + previous.toLowerCase() + '-login=', 'g')
  const users = app.findCollectionByNameOrId('users')
  const template = users.otp.emailTemplate
  template.subject = template.subject.replace(oldName,'Gari')
  template.body = template.body.replace(oldName,'Gari').replace(oldLogin,'#gari-login=')
  app.save(users)
  const settings = app.settings()
  if(settings.meta.appName === previous){
    settings.meta.appName = 'Gari'
    app.save(settings)
  }
})
