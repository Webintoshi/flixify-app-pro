import React,{useCallback,useEffect,useRef,useState} from 'react';
import {AppState,StatusBar,View} from 'react-native';
import {bootstrap,loadSession,refreshSession,sessionRequest,signOut} from './network';
import Account from './Account';
import Browse from './Browse';
import {beginLibrary,markLibrary} from './timing';
import Login from './Login';
import ProfilePicker from './ProfilePicker';
import {Button,Copy,Logo} from './ui';
export default function App(){
  const [session, setSession] = useState(undefined);
  const [source, setSource] = useState(null);
  const [error, report] = useState('');
  const [retry, again] = useState(0);
  const [showAccount, setShowAccount] = useState(false);
  const [picker, setPicker] = useState(null);
  const connection = useRef(null);
  const viewer = useRef(null);
  const choosing = useRef(false);
  const credentials = useRef(null);
  const renewal = useRef(null);
  const enter = useCallback(next => {
    connection.current?.abort();
    viewer.current = null;
    choosing.current = false;
    setPicker(null);
    renewal.current?.controller.abort();
    renewal.current = null;
    if (next) beginLibrary();
    credentials.current = next;
    setShowAccount(false);
    setSource(null);
    report('');
    setSession(next);
  }, []);
  const renew = useCallback(stale => {
    const current = credentials.current;
    if (!current || current.user.id !== stale.user.id) return Promise.reject(Error('Oturum değişti.'));
    if (current !== stale) return Promise.resolve(current);
    if (renewal.current) return renewal.current.promise;
    const controller = new AbortController();
    const promise = refreshSession(current, controller.signal).then(next => {
      if (credentials.current !== current || controller.signal.aborted) throw Error('Oturum değişti.');
      credentials.current = next;
      return next;
    }).finally(() => {
      if (renewal.current?.controller === controller) renewal.current = null;
    });
    renewal.current = {controller, promise};
    return promise;
  }, []);
  const loadAccount = useCallback(async signal => {
    const current = credentials.current;
    if (!current) throw Error('Oturum bulunamadı.');
    const result = await sessionRequest('/me', current, signal, renew);
    if (result.user?.id !== current.user.id || credentials.current?.user.id !== current.user.id) {
      throw Error('Hesap doğrulanamadı.');
    }
    return result.user;
  }, [renew]);
  const recheck = useCallback(() => {
    connection.current?.abort();
    setPicker(null);
    setSource(null);
    again(count => count + 1);
  }, []);
  const selectProfile = useCallback(() => {
    choosing.current = true;
    recheck();
  }, [recheck]);
  const logout = async () => {
    void viewer.current?.lock().catch(() => {});
    viewer.current = null;
    connection.current?.abort();
    setPicker(null);
    setShowAccount(false);
    renewal.current?.controller.abort();
    renewal.current = null;
    credentials.current = null;
    setSource(null);
    try {
      await signOut();
      enter(null);
    } catch {
      report('Oturum kapatılamadı.');
    }
  };
  useEffect(() => {
    if (session !== undefined) return;
    let active = true;
    report('');
    loadSession()
      .then(saved => { if (active) enter(saved || null); })
      .catch(() => { if (active) report('Kayıtlı oturum okunamadı.'); });
    return () => { active = false; };
  }, [session, retry, enter]);
  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    connection.current = controller;
    const {signal} = controller;
    const explicit = choosing.current;
    choosing.current = false;
    setSource(null);
    report('');
    async function open() {
      const client = await bootstrap(() => credentials.current, signal, renew, recheck);
      if (signal.aborted) return;
      viewer.current = client;
      const show = context => {
        if (signal.aborted) return;
        markLibrary('provider');
        setPicker(null);
        setSource(client.source(context));
      };
      // Only the lightweight, authenticated profile gate blocks the first
      // catalog request. Full account settings are fetched on demand.
      const context = explicit ? null : await client.context();
      if (signal.aborted) return;
      if (explicit || context.locked) {
        const choices = await client.profiles();
        if (!signal.aborted) setPicker({viewer:client, choices, signal, onSelected:show});
      } else {
        show(context);
      }
    }
    open().catch(failure => {
      if (signal.aborted) return;
      report(failure.status === 401 ? 'Oturumun sona erdi. Yeniden giriş yap.'
        : failure.status === 403 ? 'İzleme erişimin doğrulanamadı. Hesabını kontrol et.'
        : failure.message);
    });
    return () => { controller.abort(); };
  }, [session, retry, recheck, renew]);
  useEffect(() => {
    if (!source) return;
    const client = viewer.current;
    const expiry = Date.parse(source.expiresAt);
    const timer = Number.isFinite(expiry) ? setTimeout(recheck, Math.max(1, Math.min(2147483647, expiry - Date.now()))) : null;
    let active = true;
    const resume = AppState.addEventListener('change', state => {
      if (state !== 'active' || !active) return;
      if (expiry <= Date.now()) return recheck();
      client.context().then(next => {
        if (active && (next.locked || next.profile.id !== source.profile.id ||
            next.family !== source.family || next.expiresAt !== source.expiresAt)) recheck();
      }).catch(() => { if (active) recheck(); });
    });
    return () => { active = false; clearTimeout(timer); resume.remove(); };
  }, [source, recheck]);
  return <View style={{flex:1,backgroundColor:'#090a0e'}}><StatusBar hidden/>
    {session===null?<Login enter={enter}/>:session&&showAccount?
      <View style={{flex:1,padding:32}}><Account load={loadAccount} logout={logout} close={()=>setShowAccount(false)}/></View>:
      picker?<ProfilePicker {...picker} onCancel={recheck} logout={logout}/>:
      source&&!error?<Browse source={source} logout={logout} recheck={recheck} loadAccount={loadAccount} onSelectProfile={selectProfile}/>:
      <View style={{flex:1,padding:36,justifyContent:'center',gap:14}}><Logo/>
      <Copy>{error || (session === undefined ? 'Flixify açılıyor…' : 'İzleme profili doğrulanıyor…')}</Copy>
      {!!error&&<><Button preferred onPress={recheck}>Tekrar dene</Button>
        {session&&<Button onPress={()=>setShowAccount(true)}>Hesabım</Button>}
        <Button onPress={logout}>Girişe dön</Button></>}</View>}
  </View>;
}
