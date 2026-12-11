// SPDX-License-Identifier: AGPL-3.0-or-later
routerAdd(
  'POST',
  '/api/gari/publish',
  (e) => {
    const body = e.requestInfo().body;
    if (
      typeof body.scope !== 'string' ||
      !/^[0-9a-f]{64}$/.test(body.scope) ||
      !Array.isArray(body.links) ||
      body.links.length > 1000
    ) {
      throw new BadRequestError('Invalid public selection.');
    }
    const links = body.links.map((item) => {
      if (
        !item ||
        typeof item.url !== 'string' ||
        typeof item.title !== 'string' ||
        item.url.length > 4096 ||
        item.title.length > 1000 ||
        !item.title.trim() ||
        !/^https?:\/\/[a-zA-Z0-9._:[\]-]+\/[^?#\s\\]*$/.test(item.url) ||
        /[\x00-\x1f\x7f]/.test(item.title + item.url)
      )
        throw new BadRequestError('Invalid public link.');
      return { title: item.title, url: item.url };
    });
    let id = '';
    $app.runInTransaction((tx) => {
      const found = tx.findRecordsByFilter('public_feeds', 'owner = {:user} && scope = {:scope}', '', 1, 0, {
        user: e.auth.id,
        scope: body.scope,
      });
      const feed = found[0] || new Record(tx.findCollectionByNameOrId('public_feeds'));
      feed.set('owner', e.auth.id);
      feed.set('scope', body.scope);
      feed.set('links', JSON.stringify(links));
      tx.save(feed);
      id = feed.id;
    });
    return e.json(200, { id });
  },
  $apis.requireAuth('users'),
);

routerAdd('GET', '/api/gari/public/{id}/{format}', (e) => {
  const id = e.request.pathValue('id');
  const format = e.request.pathValue('format');
  if (!/^[a-zA-Z0-9]{15}$/.test(id) || !['page', 'feed', 'rss'].includes(format)) throw new NotFoundError();
  const feed = $app.findRecordById('public_feeds', id);
  const rows = JSON.parse(feed.getString('links')).map((row) => ({ title: row.title, url: row.url }));
  const headers = e.response.header();
  headers.set('Cache-Control', 'no-store');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set(
    'Content-Security-Policy',
    "default-src 'none'; style-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors *",
  );
  if (format === 'feed') return e.json(200, { links: rows });
  const escape = (value) =>
    String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  if (format === 'rss') {
    const items = rows
      .map(
        (row) =>
          '<item><title>' +
          escape(row.title) +
          '</title><link>' +
          escape(row.url) +
          '</link><guid>' +
          escape(row.url) +
          '</guid></item>',
      )
      .join('');
    const site = $app.settings().meta.appURL.replace(/\/$/, '') + '/api/gari/public/' + id + '/page';
    const xml =
      '<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Gari</title><link>' +
      escape(site) +
      '</link><description>Public bookmarks</description>' +
      items +
      '</channel></rss>';
    return e.blob(200, 'application/rss+xml; charset=utf-8', toBytes(xml));
  }
  // Only this read-only projection may be embedded by other origins.
  headers.del('X-Frame-Options');
  const items = rows
    .map(
      (row) =>
        '<li><a target="_blank" rel="noopener noreferrer" href="' +
        escape(row.url) +
        '">' +
        escape(row.title) +
        '</a></li>',
    )
    .join('');
  return e.html(
    200,
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>Gari · Reading list</title><link rel="stylesheet" href="/share.css"><main><h1>Gari</h1><p>Public reading list</p><ul>' +
      items +
      '</ul></main></html>',
  );
});
