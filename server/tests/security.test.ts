import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decryptSecret,
  encryptSecret,
  hashPassword,
  verifyPassword,
} from '../src/utils/crypto.js';
import { buildZipArchive } from '../src/utils/zipBuilder.js';

test('scrypt password hashing verifies valid passwords and rejects wrong ones', () => {
  const hash1 = hashPassword('AlbionStrongPass!2026');
  const hash2 = hashPassword('AlbionStrongPass!2026');

  assert.notEqual(hash1, hash2, 'Each hash should use a unique random salt');
  assert.equal(verifyPassword('AlbionStrongPass!2026', hash1), true);
  assert.equal(verifyPassword('WrongPassword', hash1), false);
});

test('AES-256-GCM encrypts secrets at rest and rejects tampered ciphertexts', () => {
  const original = 'https://discord.com/api/webhooks/123456789/super-secret-token';
  const encrypted = encryptSecret(original);

  assert.ok(encrypted.startsWith('enc:v1:'));
  assert.notEqual(encrypted, original);
  assert.equal(decryptSecret(encrypted), original);

  // Tamper ciphertext byte
  const tampered = `${encrypted.slice(0, -2)}AA`;
  assert.equal(decryptSecret(tampered), null);
});

test('buildZipArchive produces valid PKZIP archive containing expected filenames', () => {
  const zip = buildZipArchive([
    { name: 'albionhub-watcher/config.json', content: '{"server":"east"}' },
    { name: 'albionhub-watcher/README.txt', content: 'Hello AlbionHub' },
  ]);

  // Starts with PK\x03\x04 local file header signature
  assert.equal(zip.readUInt32LE(0), 0x04034b50);
  // Contains EOCD signature near end
  assert.ok(zip.includes(Buffer.from([0x50, 0x4b, 0x05, 0x06])));
  assert.ok(zip.includes(Buffer.from('albionhub-watcher/config.json')));
});
