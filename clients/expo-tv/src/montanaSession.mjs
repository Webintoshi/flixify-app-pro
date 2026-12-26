// The TV gateway validates the signed-in member and issues an opaque device
// grant on profile selection. Neither provider credentials nor a PIN are cached.
export const tvEndpoint = 'https://app.flixify.vip/android-tv/api/';
const grantPattern = /^[a-f0-9]{64}$/;
const profileId = /^(?:main|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i;
const allowedFamilies = new Set(['tam', 'sinema', 'spor']);

function checkProfile(profile) {
  if (!profileId.test(profile?.id) || typeof profile.name !== 'string' || !profile.name.trim() ||
      typeof profile.locked !== 'boolean' || typeof profile.isChild !== 'boolean') {
    throw Error('İzleyici profili doğrulanamadı.');
  }
  return profile;
}

export function readContext(context, now = Date.now()) {
  if (context?.locked === true) return {locked: true};
  if (context?.locked !== false) throw Error('Profil durumu doğrulanamadı.');
  const profile = checkProfile(context.profile);
  const expires = context.expires;
  if ((profile.locked && !expires) || (expires != null &&
      (!Number.isSafeInteger(expires) || expires <= now || expires > 8640000000000000))) {
    throw Error('Profil oturumu sona erdi. Profili yeniden seç.');
  }
  if (!allowedFamilies.has(context.family)) {
    throw Error('Bu hesapta etkin bir izleme paketi doğrulanamadı.');
  }
  return {profile, family: context.family, expiresAt: expires ? new Date(expires).toISOString() : null};
}

function checkPath(path) {
  // Reject absolute URLs, fragments and path traversal before attaching a bearer.
  if (typeof path !== 'string' || !/^[a-z0-9-]+(?:\/[a-z0-9-]+)*(?:\?[^#\s]*)?$/.test(path)) {
    throw Error('Geçersiz izleme isteği.');
  }
}

export async function createViewer({current, renew, signal, transport, loadGrant, saveGrant, onLocked}) {
  const accountId = current()?.user?.id;
  if (!accountId) throw Error('Giriş yapılması gerekiyor.');
  const saved = await loadGrant();
  let grant = saved?.accountId === accountId && grantPattern.test(saved.value) ? saved.value : null;

  function checkSession(cancel) {
    const session = current();
    if (signal.aborted || cancel?.aborted || session?.user?.id !== accountId) {
      throw Error('İzleme isteği iptal edildi.');
    }
    return session;
  }
  checkSession();

  async function send(path, {signal: cancel, body, method = body ? 'POST' : 'GET'} = {}) {
    checkPath(path);
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal.addEventListener('abort', abort);
    cancel?.addEventListener('abort', abort);
    try {
      let session = checkSession(cancel);
      for (let attempt = 0; ; attempt++) {
        const headers = {
          Accept: 'application/json',
          Authorization: 'Bearer ' + session.accessToken,
          'X-Flixify-Client-Runtime': 'android_tv',
        };
        if (grant) headers['X-Flixify-View'] = grant;
        if (body) headers['Content-Type'] = 'application/json';
        let responseGrant;
        let data;
        try {
          data = await transport(tvEndpoint + path, {
            method, headers, credentials: 'omit', cache: 'no-store',
            body: body ? JSON.stringify(body) : undefined,
          }, 'İzleme isteği tamamlanamadı', controller.signal, response => {
            responseGrant = response.headers.get('x-flixify-view');
          });
        } catch (error) {
          checkSession(cancel);
          if (error.status === 401 && !attempt) {
            await renew(session);
            session = checkSession(cancel);
            continue;
          }
          if (error.code === 'pin_required' && !path.startsWith('member')) onLocked?.();
          throw error;
        }
        checkSession(cancel);
        if (path === 'member' || path === 'member/context') {
          if (responseGrant && responseGrant !== 'clear' && !grantPattern.test(responseGrant)) {
            throw Error('Profil oturumu doğrulanamadı.');
          }
          if (body?.action === 'profile.select' &&
              (!grantPattern.test(responseGrant) || data?.locked !== false || data.activeProfileId !== body.id)) {
            throw Error('Profil seçimi doğrulanamadı.');
          }
          const next = data?.locked || responseGrant === 'clear' ? null : responseGrant || grant;
          if (next !== grant) {
            await saveGrant(next ? {accountId, value: next} : null, signal);
            checkSession(cancel);
            grant = next;
          }
        }
        return data;
      }
    } finally {
      signal.removeEventListener('abort', abort);
      cancel?.removeEventListener('abort', abort);
    }
  }

  async function context() {
    return readContext(await send('member/context'));
  }

  async function profiles() {
    const account = await send('member');
    if (!Array.isArray(account?.profiles) || !account.profiles.length || account.profiles.length > 5) {
      throw Error('Profiller alınamadı.');
    }
    return {profiles: account.profiles.map(checkProfile), activeId: account.locked ? null : account.activeProfileId};
  }

  async function select(profile, pin) {
    checkProfile(profile);
    if (profile.locked && !/^\d{4}$/.test(pin)) throw Error('Dört haneli profil PIN kodunu gir.');
    await send('member', {body: {action: 'profile.select', id: profile.id, ...(profile.locked ? {pin} : {})}});
    const selected = await context();
    if (selected.profile?.id !== profile.id) throw Error('Profil seçimi sona erdi.');
    return selected;
  }

  function source({profile, family, expiresAt}) {
    return {
      accountId, profile, family, expiresAt,
      sourceVersion: 'montana-' + accountId + '-' + profile.id,
      request(path, options) {
        if (/^member(?:$|\?)/.test(path)) throw Error('Üyelik isteği geçersiz.');
        if (expiresAt && Date.parse(expiresAt) <= Date.now()) {
          onLocked?.();
          throw Error('Profil oturumu sona erdi.');
        }
        return send(path, options);
      },
    };
  }

  // Local sign-out never waits for connectivity or attempts a token refresh.
  async function lock() {
    if (!grant) return;
    const session = checkSession();
    await transport(tvEndpoint + 'member', {
      method: 'POST', credentials: 'omit', cache: 'no-store',
      headers: {Accept:'application/json', 'Content-Type':'application/json',
        Authorization:'Bearer ' + session.accessToken, 'X-Flixify-Client-Runtime':'android_tv',
        'X-Flixify-View':grant},
      body: JSON.stringify({action:'lock'}),
    }, 'Profil kilitlenemedi');
  }

  return {context, profiles, select, source, lock};
}
