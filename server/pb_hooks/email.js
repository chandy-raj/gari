// SPDX-License-Identifier: AGPL-3.0-or-later
// Only the verification handler may look up an account, after proof of mailbox control.
exports.context = function (e) {
  const body = e.requestInfo().body;
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (email.length > 254 || !/^[^\s<>()@,;:"\\\[\]\x00-\x1f\x7f]+@[a-z0-9.-]+\.[a-z0-9-]+$/.test(email))
    throw new BadRequestError('Check your email address.');
  const root = e.app.findCollectionByNameOrId('users').authToken.secret;
  const key = $security.hs256('gari/email/v1', root);
  const mailbox = $security.hs256('mailbox/' + email, key);
  const digest = (challenge, code) => $security.hs256('code/' + mailbox + '/' + challenge + '/' + code, key);
  const lookup = (tx) =>
    tx.findRecordsByFilter('email_codes', 'mailbox = {:mailbox}', '', 1, 0, { mailbox })[0];
  return { email, mailbox, digest, lookup, now: Math.floor(Date.now() / 1000), body };
};
