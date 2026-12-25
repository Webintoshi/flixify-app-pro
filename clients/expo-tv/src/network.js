import { fetch } from 'expo/fetch';
import * as SecureStore from 'expo-secure-store';
import {randomUUID} from 'expo-crypto';
import {origin,checkSource} from './catalog.mjs';

async function request(url, options, label, signal) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, 18000);
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) abort();
  try {
    const response = await fetch(url,{...options, redirect:'error',signal:controller.signal});
    if (!response.ok) {
      const error = Error(label+' ('+response.status+')');
      error.status = response.status;
      throw error;
    }
    return await response.json();
  } catch (e) {
    if (e.status) throw e;
    throw Error(label+' · Bağlantı kurulamadı veya yanıt okunamadı.');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
export function api(path, body, token, signal, method = body ? 'POST' : 'GET') {
  const headers = {
    Accept: 'application/json',
    'X-Flixify-Client-Runtime': 'android_tv',
    'X-Flixify-Catalog-Policy': 'paid-v1',
  };
  if (body) headers['Content-Type']='application/json';
  if (token) headers.Authorization='Bearer '+token;
  return request('https://api.flixify.vip'+path,{method,headers,body:body?JSON.stringify(body):undefined},'Flixify isteği tamamlanamadı',signal);
}

let installationId;
export function installation() {
  if (!installationId) installationId = (async () => {
    const saved = await SecureStore.getItemAsync('install');
    if (saved) return saved;
    const id = randomUUID();
    await SecureStore.setItemAsync('install', id);
    return id;
  })().catch(error => {
    installationId = undefined;
    throw error;
  });
  return installationId;
}

let sessionWrites = Promise.resolve();
function writeSession(write) {
  const next = sessionWrites.then(write);
  sessionWrites = next.catch(() => {});
  return next;
}

export const loadSession = async () => JSON.parse(await SecureStore.getItemAsync('session'));
export const signOut = () => writeSession(() => SecureStore.deleteItemAsync('session'));
export function saveSession(s, signal) {
  const id = s?.user?.id;
  if (![s?.accessToken, s?.refreshToken, id].every(value => typeof value === 'string' && value.length > 0)) {
    return Promise.reject(new Error('Oturum bilgileri eksik.'));
  }
  const session = { accessToken: s.accessToken, refreshToken: s.refreshToken, user: { id } };
  return writeSession(async () => {
    if (signal?.aborted) throw Error('Giriş işlemi kapatıldı.');
    await SecureStore.setItemAsync('session', JSON.stringify(session));
    if (signal?.aborted) {
      await SecureStore.deleteItemAsync('session');
      throw Error('Giriş işlemi kapatıldı.');
    }
    return session;
  });
}
export async function refreshSession(session, signal) {
  const renewed = await api('/auth/refresh', { refreshToken: session.refreshToken }, null, signal);
  if (renewed.user?.id !== session.user.id) throw Error('Hesap doğrulanamadı.');
  return saveSession(renewed, signal);
}

export async function sessionRequest(path, session, signal, renew, {method, body = null} = {}) {
  try {
    return await api(path, body, session.accessToken, signal, method);
  } catch (error) {
    if (error.status !== 401 || signal.aborted) throw error;
  }
  const refreshed = await renew(session);
  return api(path, body, refreshed.accessToken, signal, method);
}

export async function bootstrap(session, signal, renew) {
  return checkSource(await sessionRequest('/me/provider-session', session, signal, renew), session.user.id);
}
export function catalogRequest(source,action,params={},signal) {
  checkSource(source,source.accountId);
  const query = Object.entries({username:source.username,password:source.password,action,...params})
    .map(([k,v])=>encodeURIComponent(k)+'='+encodeURIComponent(v)).join('&');
  return request(origin+'/player_api.php?'+query,{},'Sağlayıcı kataloğu alınamadı',signal);
}
