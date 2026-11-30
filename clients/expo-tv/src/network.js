import { fetch } from 'expo/fetch';
import * as SecureStore from 'expo-secure-store';
import {randomUUID} from 'expo-crypto';
import {origin,checkSource} from './catalog.mjs';

async function request(url, options, label) {
  const controller = new AbortController();
  const timer = setTimeout(()=>controller.abort(),18000);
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
  } finally { clearTimeout(timer); }
}
export function api(path, body, token) {
  const headers = {'Accept':'application/json','X-Flixify-Client-Runtime':'android_tv','X-Flixify-Catalog-Policy':'paid-v1'};
  if (body) headers['Content-Type']='application/json';
  if (token) headers.Authorization='Bearer '+token;
  return request('https://api.flixify.vip'+path,{method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined},'Flixify isteği tamamlanamadı');
}
export async function installation() {
  let id = await SecureStore.getItemAsync('install');
  if (!id) { id=randomUUID(); await SecureStore.setItemAsync('install',id); }
  return id;
}
export const loadSession = async () => JSON.parse(await SecureStore.getItemAsync('session'));
export const signOut = () => SecureStore.deleteItemAsync('session');
export async function saveSession(s) {
  if (!s?.accessToken || !s.refreshToken || !s.user?.id) throw Error('Oturum bilgileri eksik.');
  await SecureStore.setItemAsync('session',JSON.stringify({accessToken:s.accessToken,refreshToken:s.refreshToken,user:{id:s.user.id}}));
  return s;
}
export async function bootstrap(session) {
  let s = session;
  let result;
  try { result = await api('/me/provider-session',null,s.accessToken); }
  catch(e) {
    if(e.status !== 401) throw e;
    const renewed = await api('/auth/refresh',{refreshToken:s.refreshToken});
    if (renewed.user?.id !== s.user.id) throw Error('Hesap doğrulanamadı.');
    s = await saveSession(renewed);
    result = await api('/me/provider-session',null,s.accessToken);
  }
  return {session:s,source:checkSource(result,s.user.id)};
}
export function catalogRequest(source,action,params={}) {
  checkSource(source,source.accountId);
  const query = Object.entries({username:source.username,password:source.password,action,...params})
    .map(([k,v])=>encodeURIComponent(k)+'='+encodeURIComponent(v)).join('&');
  return request(origin+'/player_api.php?'+query,{},'Sağlayıcı kataloğu alınamadı');
}
