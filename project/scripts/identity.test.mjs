// SPDX-License-Identifier: AGPL-3.0-or-later
import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import fs from 'node:fs'
test('Both icon palettes and share cards have the advertised size',async()=>{
 assert.match(fs.readFileSync('public/quill.svg','utf8'),/<path/)
 for (const theme of ['dark','light']) {
  for (const n of [16,32,48,64,96,128,180,192,256,512]) {
   const {width,height}=await sharp('public/icon'+(theme==='dark'?'':'-light')+'/'+n+'.png').metadata()
   assert.deepEqual([width,height],[n,n])
  }
  const {width,height}=await sharp('../docs/assets/og-'+theme+'.png').metadata()
  assert.deepEqual([width,height],[1200,630])
 }
})
