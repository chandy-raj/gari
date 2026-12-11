// SPDX-License-Identifier: AGPL-3.0-or-later
import { firefoxId } from './lib/v1-compat';
import {PRODUCT_NAME} from './lib/brand';
import { defineConfig } from 'wxt';

export default defineConfig({
  hooks: {
    'build:manifestGenerated'(wxt, manifest) {
      // Keep the legacy document available for migrations, but never bind
      // the toolbar to it. Chromium's own side-panel toggle owns the click.
      if (wxt.config.browser === 'chrome') {
        if (manifest.action) delete manifest.action.default_popup;
        delete manifest.browser_specific_settings;
      }
    },
  },
  manifest: ({browser})=>({
    ...(browser==='firefox'?{sidebar_action:{default_panel:'sidebar.html',default_title:'Gari',open_at_install:false}}:browser==='safari'?{}:{side_panel:{default_path:'sidebar.html'}}),
    name: PRODUCT_NAME,
    description: 'Highlight web pages and PDFs, add private notes, and find saved passages in a searchable library. Works offline.',
    content_security_policy:{extension_pages:"script-src 'self'; object-src 'none'; base-uri 'none'"},
    optional_host_permissions:['https://*/*','http://127.0.0.1/*'],
    permissions: ['storage', 'activeTab', 'contextMenus', 'nativeMessaging', 'search', 'alarms', ...(browser==='firefox'||browser==='safari'?[]:['sidePanel' as const])],
    web_accessible_resources: [{resources:['fonts/*.woff2','sticky.html','memory.html','matches.html'],matches:['http://*/*','https://*/*']}],
    action: { default_title: PRODUCT_NAME },
    browser_specific_settings: {
      gecko: { id: firefoxId, data_collection_permissions: { required: ['none'] } },
    },
  }),
});
