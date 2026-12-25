const verificationUri = 'https://flixify.vip/cihaz';
const userCodeFormat = /^[A-HJ-NP-Z]{4}-[A-HJ-NP-Z]{4}$/;
const requestIdFormat = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const deviceSecretFormat = /^[A-Za-z0-9_-]{43}$/;

export function pairingProof(payload) {
  if (typeof payload?.requestId !== 'string' || typeof payload.deviceSecret !== 'string' ||
      !requestIdFormat.test(payload.requestId) || !deviceSecretFormat.test(payload.deviceSecret)) {
    return null;
  }
  return { requestId: payload.requestId, deviceSecret: payload.deviceSecret };
}

export function pairingChallenge(payload, now = Date.now()) {
  const expiresAt = Date.parse(payload?.expiresAt);
  if (!pairingProof(payload) || !userCodeFormat.test(payload?.userCode) ||
      payload.verificationUri !== verificationUri ||
      payload.verificationUriComplete !== verificationUri + '?code=' + payload.userCode ||
      payload.expiresInSeconds !== 180 || !(expiresAt > now) ||
      !Number.isInteger(payload.intervalSeconds) || payload.intervalSeconds < 2 || payload.intervalSeconds > 60 ||
      typeof payload.qrPngBase64 !== 'string' || payload.qrPngBase64.length > 200000 ||
      !/^iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(payload.qrPngBase64)) {
    throw Error('Eşleştirme kodu doğrulanamadı.');
  }
  return {
    userCode: payload.userCode,
    qr: 'data:image/png;base64,' + payload.qrPngBase64,
    expiresAt: Math.min(expiresAt, now + payload.expiresInSeconds * 1000),
    interval: payload.intervalSeconds,
  };
}

export function pairingPollInterval(previous, payload) {
  const next = payload.intervalSeconds ?? (payload.status === 'slow_down' ? previous + 5 : previous);
  if (!Number.isInteger(next) || next < 2) return Math.min(60, previous + 5);
  return Math.min(60, Math.max(previous, next));
}
