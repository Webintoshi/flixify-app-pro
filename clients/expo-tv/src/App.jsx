import React,{useCallback,useEffect,useRef,useState} from 'react';
import {StatusBar,View} from 'react-native';
import {bootstrap,loadSession,refreshSession,sessionRequest,signOut} from './network';
import Account from './Account';
import Browse from './Browse';
import {beginLibrary,markLibrary} from './timing';
import Login from './Login';
import {Button,Copy,Logo} from './ui';
export default function App(){
  const [session, setSession] = useState(undefined);
  const [source, setSource] = useState(null);
  const [error, report] = useState('');
  const [retry, again] = useState(0);
  const [showAccount, setShowAccount] = useState(false);
  const connection = useRef(null);
  const credentials = useRef(null);
  const renewal = useRef(null);
  const enter = useCallback(next => {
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
  const requestFavorites = useCallback(async (accountId, signal, change) => {
    const current = credentials.current;
    if (!current || current.user.id !== accountId) throw Error('Hesap doğrulanamadı.');
    const path = '/me/personal-library' + (change ? '/favorites' : '');
    const result = await sessionRequest(path, current, signal, renew, change);
    if (signal.aborted || credentials.current?.user.id !== accountId) throw Error('Oturum değişti.');
    return result;
  }, [renew]);
  const recheck = useCallback(() => again(count => count + 1), []);
  const logout = async () => {
    connection.current?.abort();
    renewal.current?.controller.abort();
    renewal.current = null;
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
    let timer;
    setSource(null);
    report('');
    bootstrap(credentials.current, controller.signal, renew)
      .then(next => {
        if (controller.signal.aborted) return;
        markLibrary('provider');
        setSource(next);
        const remaining = Math.max(1, Date.parse(next.expiresAt) - Date.now());
        timer = setTimeout(recheck, Math.min(2147483647, remaining));
      })
      .catch(failure => {
        if (controller.signal.aborted) return;
        report(failure.status === 403 ? 'Bu hesap için etkin kişisel yayın hattı bulunamadı.' : failure.message);
      });
    return () => { controller.abort(); clearTimeout(timer); };
  }, [session, retry, recheck, renew]);
  return <View style={{flex:1,backgroundColor:'#090a0e'}}><StatusBar hidden/>
    {session===null?<Login enter={enter}/>:session&&showAccount?
      <View style={{flex:1,padding:32}}><Account load={loadAccount} logout={logout} close={()=>setShowAccount(false)}/></View>:
      source&&!error?<Browse source={source} logout={logout} recheck={recheck} loadAccount={loadAccount} requestFavorites={requestFavorites}/>:
      <View style={{flex:1,padding:36,justifyContent:'center',gap:14}}><Logo/>
      <Copy>{error || (session === undefined ? 'Flixify açılıyor…' : 'Kişisel yayın hattı doğrulanıyor…')}</Copy>
      {!!error&&<><Button preferred onPress={recheck}>Tekrar dene</Button>
        {session&&<Button onPress={()=>setShowAccount(true)}>Hesabım</Button>}
        <Button onPress={logout}>Girişe dön</Button></>}</View>}
  </View>;
}
