// SPDX-License-Identifier: AGPL-3.0-or-later
// Empty dates preserve pre-upgrade links and support an explicit no-expiry choice.
migrate((app) => {
  const shares = app.findCollectionByNameOrId('shares');
  shares.fields.add(new DateField({ name: 'expires' }));
  shares.viewRule = 'expires = "" || expires > @now';
  shares.listRule = '@request.auth.id != "" && owner = @request.auth.id && (expires = "" || expires > @now)';
  app.save(shares);
});
