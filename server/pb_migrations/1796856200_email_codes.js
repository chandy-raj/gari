// SPDX-License-Identifier: AGPL-3.0-or-later
migrate((app) => {
  // Server-only state. No email addresses, numeric codes or account IDs in this table.
  app.save(
    new Collection({
      type: 'base',
      name: 'email_codes',
      fields: [
        { type: 'text', name: 'mailbox', required: true, max: 128 },
        { type: 'text', name: 'challenge', max: 48 },
        { type: 'text', name: 'digest', max: 128 },
        ...['issued', 'windowStart', 'sends', 'failures'].map((name) => ({
          type: 'number',
          name,
          onlyInt: true,
          min: 0,
        })),
      ],
      indexes: ['CREATE UNIQUE INDEX idx_code_mailbox ON email_codes (mailbox)'],
    }),
  );
  const settings = app.settings();
  settings.rateLimits.enabled = true;
  settings.rateLimits.rules = [
    { label: 'POST /api/gari/email/request', duration: 60, maxRequests: 8 },
    { label: 'POST /api/gari/email/verify', duration: 60, maxRequests: 20 },
    ...settings.rateLimits.rules,
  ];
  app.save(settings);
});
