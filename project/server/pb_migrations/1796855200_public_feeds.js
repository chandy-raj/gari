// SPDX-License-Identifier: AGPL-3.0-or-later
migrate((app) => {
  const users = app.findCollectionByNameOrId('users');
  const owner = {
    name: 'owner',
    type: 'relation',
    collectionId: users.id,
    required: true,
    maxSelect: 1,
    cascadeDelete: true,
  };
  const owned = '@request.auth.id != "" && owner = @request.auth.id';
  // Publishing uses the dedicated allowlist route. Private feed metadata never goes through public APIs.
  const feeds = new Collection({
    name: 'public_feeds',
    type: 'base',
    listRule: owned,
    viewRule: owned,
    deleteRule: owned,
    fields: [
      owner,
      { name: 'scope', type: 'text', required: true, max: 64, pattern: '^[0-9a-f]{64}$' },
      { name: 'links', type: 'text', required: true, max: 2000000 },
      { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
    ],
    indexes: ['CREATE UNIQUE INDEX idx_public_feeds ON public_feeds (owner, scope)'],
  });
  app.save(feeds);
  app.save(
    new Collection({
      name: 'subscriptions',
      type: 'base',
      listRule: owned,
      viewRule: owned,
      deleteRule: owned,
      createRule: '@request.auth.id != "" && @request.body.owner = @request.auth.id',
      fields: [
        owner,
        {
          name: 'feed',
          type: 'relation',
          collectionId: feeds.id,
          required: true,
          maxSelect: 1,
          cascadeDelete: true,
        },
      ],
      indexes: ['CREATE UNIQUE INDEX idx_subscriptions ON subscriptions (owner,feed)'],
    }),
  );
});
