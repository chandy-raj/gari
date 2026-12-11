// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { decrypt, encrypt, generateSecret, importSecret, validateServer, reconcile } from '../lib/sync';
import type { Annotation } from '../lib/model';

const row: Annotation = {
  id: 'original', title: 'Test page', color: 'ochre', url: 'https://example.com/',
  note: 'original', tags: ['work'], created: '2026-12-09', snapshot: 'private snapshot',
};
describe('Encrypted sync', () => {
  it('accepts secure endpoints and loopback only', () => {
    expect(validateServer('https://example.com/')).toBe('https://example.com');
    expect(validateServer('http://127.0.0.1:8090')).toContain('8090');
    for (const url of ['http://evil.example', 'https://key@test.test', 'javascript:alert(1)', 'https://x.test/?a=b']) {
      expect(() => validateServer(url)).toThrow();
    }
  });
  it('authenticates the owner, key and ciphertext with a fresh nonce', async () => {
    const { key } = await importSecret(generateSecret());
    const original = new TextEncoder().encode(row.note);
    const payload = await encrypt(key, 'alice', original);
    expect(payload).not.toEqual(await encrypt(key, 'alice', original));
    expect(await decrypt(key, 'alice', payload)).toEqual(original);
    await expect(decrypt(key, 'bob', payload)).rejects.toThrow();
    await expect(decrypt((await importSecret(generateSecret())).key, 'alice', payload)).rejects.toThrow();
    const damaged = payload.slice(0, 4) + (payload[4] === 'A' ? 'B' : 'A') + payload.slice(5);
    await expect(decrypt(key, 'alice', damaged)).rejects.toThrow();
    await expect(importSecret('invalid')).rejects.toThrow();
  });
  it('D-50 merges independent offline edits to a note and preserves device-only copies', () => {
    const a = reconcile(undefined, [row], []);
    const b = reconcile(undefined, [], [a.update]);
    expect(b.rows).toEqual([{ ...row, snapshot: undefined }]);
    expect(new TextDecoder().decode(a.update)).not.toContain('private snapshot');
    const left = reconcile(a.update, [{ ...row, note: 'left original', title: 'Title changed' }], []);
    const right = reconcile(b.update, [{ ...row, note: 'original right', color: 'clay' }], []);
    const combined = reconcile(left.update, left.rows, [right.update]);
    const other = reconcile(right.update, right.rows, [left.update]);
    expect(combined.rows).toEqual(other.rows);
    expect(combined.rows).toEqual([{ ...row, title: 'Title changed', note: 'left original right', color: 'clay' }]);
    expect(reconcile(combined.update, combined.rows, [right.update]).patch).toBeUndefined();
  });
  it('merges first sign-in records by id without duplicating matching notes', () => {
    const remote = reconcile(undefined, [row], []);
    const same = reconcile(undefined, [row], [remote.update]);
    expect(same.rows).toEqual([row]);
    expect(same.patch).toBeUndefined();
    const changed = reconcile(undefined, [{ ...row, note: 'local' }], [remote.update]);
    expect(changed.rows.map(r => r.note).sort()).toEqual(['local', 'original']);
  });
  it('distinguishes newly seen remote rows from local removals', () => {
    const a = reconcile(undefined, [row], []);
    const b = reconcile(undefined, [], [a.update]);
    const removed = reconcile(a.update, [], []);
    expect(reconcile(b.update, b.rows, [removed.update]).rows).toEqual([]);
    expect(reconcile(removed.update, [], [a.update]).rows).toEqual([]);
  });
});
it('retains private flags and marks in encrypted sync but requests no link checks on another device',()=>{
 const item:Annotation={...row,private:true,watch:true,mark:'circle',reflection:'new finding',pdfPage:8,pdfQuads:[[1,2,3,4]],sticky:{x:.2,y:1,width:100,height:50,minimized:false}};
 const remote=reconcile(undefined,[],[reconcile(undefined,[item],[]).update]).rows[0];
 expect(remote).toEqual({...item,snapshot:undefined,watch:undefined});
});
