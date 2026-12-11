// SPDX-License-Identifier: AGPL-3.0-or-later
// Immutable version-one identifiers. Changing these can orphan local profiles,
// invalidate authenticated ciphertext or make a browser treat an update as a
// different add-on. Never use them for display text or for new export formats.
export const originalVault = 'Larder';
export const v1Namespace = originalVault.toLowerCase();
export const v1Host = 'org.' + v1Namespace + '.companion';
export const firefoxId = v1Namespace + '@local.invalid';
export const v1ServerKey = v1Namespace + '-server';
export const v1CsvField = v1Namespace + 'record';
export const v1HtmlField = 'data-' + v1Namespace;
export const v1Record = 'urn:' + v1Namespace + ':record';
export const v1AuthPrefix = v1Namespace + '-v1:';
export const v1ReplayContext = v1Namespace + '-idempotency-v1';
