// SPDX-License-Identifier: AGPL-3.0-or-later
migrate(app => {
  const users = app.findCollectionByNameOrId('users')
  users.otp.emailTemplate.subject = 'Sign in to Gari'
  users.otp.emailTemplate.body = '<p><a href="{APP_URL}/signin.html#gari-login={OTP_ID}.{OTP}">Sign in to Gari</a></p><p>Open in the browser that requested this link within 10 minutes. If you did not request it, ignore this message.</p>'
  app.save(users)
})
