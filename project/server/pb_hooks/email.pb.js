// SPDX-License-Identifier: AGPL-3.0-or-later
routerAdd('POST', '/api/gari/email/request', (e) => {
  const { email, mailbox, digest, lookup, now } = require(__hooks + '/email.js').context(e);
  const code = $security.randomStringWithAlphabet(8, '0123456789');
  const challenge = $security.randomString(32);
  e.app.runInTransaction((tx) => {
    const entry = lookup(tx) || new Record(tx.findCollectionByNameOrId('email_codes'));
    if (now - entry.getInt('windowStart') >= 900) {
      entry.set('windowStart', now);
      entry.set('sends', 0);
    }
    if (entry.getInt('sends') >= 3) throw new TooManyRequestsError('Try again in 15 minutes.');
    entry.set('mailbox', mailbox);
    entry.set('challenge', challenge);
    entry.set('digest', digest(challenge, code));
    entry.set('issued', now);
    entry.set('sends', entry.getInt('sends') + 1);
    entry.set('failures', 0);
    tx.save(entry);
  });
  const meta = e.app.settings().meta;
  const message = new MailerMessage({
    from: { address: meta.senderAddress, name: meta.senderName },
    to: [{ address: email }],
    subject: 'Your Gari sign-in code',
    text:
      'Your Gari code is ' +
      code +
      '. It expires in 10 minutes. If you did not request it, ignore this email.',
    html:
      '<p>Your Gari code is <strong>' +
      code +
      '</strong>.</p><p>It expires in 10 minutes. If you did not request it, ignore this email.</p>',
  });
  try {
    e.app.newMailClient().send(message);
  } catch {
    throw new ApiError(503, 'Could not send the email. Try again later.');
  }
  return e.json(200, { challenge });
});

routerAdd('POST', '/api/gari/email/verify', (e) => {
  const { email, digest, lookup, now, body } = require(__hooks + '/email.js').context(e);
  const { challenge, code } = body;
  const invalid = () => new BadRequestError('Incorrect or expired code.');
  if (
    typeof challenge !== 'string' ||
    !/^[a-zA-Z0-9]{32}$/.test(challenge) ||
    typeof code !== 'string' ||
    !/^\d{8}$/.test(code)
  )
    throw invalid();
  let account;
  e.app.runInTransaction((tx) => {
    const entry = lookup(tx);
    if (
      !entry ||
      entry.getString('challenge') !== challenge ||
      entry.getInt('failures') >= 5 ||
      now - entry.getInt('issued') >= 600 ||
      now < entry.getInt('issued')
    )
      return;
    if (!$security.equal(entry.getString('digest'), digest(challenge, code))) {
      // Return normally so the failed attempt is committed before reporting an error.
      entry.set('failures', entry.getInt('failures') + 1);
      tx.save(entry);
      return;
    }
    entry.set('challenge', '');
    entry.set('digest', '');
    tx.save(entry);
    try {
      account = tx.findAuthRecordByEmail('users', email);
    } catch {
      account = new Record(tx.findCollectionByNameOrId('users'));
      account.set('email', email);
    }
    if (!account.verified()) {
      // A password chosen before mailbox verification is not proof of ownership.
      account.setRandomPassword();
      account.setVerified(true);
      account.refreshTokenKey();
      tx.save(account);
    }
  });
  if (!account) throw invalid();
  return $apis.recordAuthResponse(e, account, 'otp');
});

// Only isolated legacy fixture instances can advertise test registration.
routerAdd('GET','/api/gari/account-options',e=>{
 const fixture=$os.getenv('GARI_TEST_LEGACY_REGISTRATION')==='1'&&['127.0.0.1','::1'].includes(e.remoteIP());
 return e.json(200,{fixture});
});
// Public registrations require mailbox proof and return the same response for
// new addresses and existing accounts.
onRecordCreateRequest((e) => {
  const local = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\/?$/.test(e.app.settings().meta.appURL);
  if (!e.hasSuperuserAuth() && ($os.getenv('GARI_TEST_LEGACY_REGISTRATION')!=='1' || !local || !['127.0.0.1', '::1'].includes(e.remoteIP())))
    throw new ForbiddenError('First verify your email with a code.');
  return e.next();
}, 'users');
cronAdd('gari-expire-email-codes', '*/5 * * * *', () => {
  $app
    .db()
    .newQuery('DELETE FROM email_codes WHERE windowStart <= {:cutoff} AND issued <= {:last}')
    .bind({ cutoff: Math.floor(Date.now() / 1000) - 900, last: Math.floor(Date.now() / 1000) - 600 })
    .execute();
});
