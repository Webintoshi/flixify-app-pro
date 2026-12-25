import test from 'node:test';
import assert from 'node:assert/strict';
import { pairingChallenge, pairingPollInterval, pairingProof } from './devicePairing.mjs';

const now = Date.parse('2026-12-01T09:00:00Z');
const response = {
  requestId: 'ae752a4e-98b5-44c4-8093-56ac3c6b8e46',
  deviceSecret: 'x'.repeat(43),
  userCode: 'BCDF-GHJK',
  verificationUri: 'https://flixify.vip/cihaz',
  verificationUriComplete: 'https://flixify.vip/cihaz?code=BCDF-GHJK',
  qrPngBase64: 'iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAIAAA==',
  expiresAt: new Date(now + 300_000).toISOString(),
  expiresInSeconds: 180,
  intervalSeconds: 2,
};

test('QR display is limited to the Flixify approval route and three minutes', () => {
  const challenge = pairingChallenge(response, now);
  assert.equal(challenge.expiresAt, now + 180_000);
  assert.equal('deviceSecret' in challenge, false);
  assert.ok(pairingProof(response));
  for (const invalid of [
    { verificationUriComplete: response.verificationUriComplete + '&return=https://elsewhere.example' },
    { userCode: 'BCDF-GHIO' },
    { deviceSecret: 'wrong' },
    { expiresAt: new Date(now).toISOString() },
    { intervalSeconds: 1 },
    { qrPngBase64: 'not a PNG' },
  ]) assert.throws(() => pairingChallenge({ ...response, ...invalid }, now));
});

test('polling backs off without accepting an invalid interval', () => {
  assert.equal(pairingPollInterval(2, { status: 'slow_down' }), 7);
  assert.equal(pairingPollInterval(15, { intervalSeconds: 3 }), 15);
  assert.equal(pairingPollInterval(58, { intervalSeconds: -1 }), 60);
});
