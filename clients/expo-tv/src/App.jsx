import React,{useCallback,useEffect,useState} from 'react';
import {StatusBar,View} from 'react-native';
import {bootstrap,loadSession,signOut} from './network';
import Browse from './Browse';
import {beginLibrary} from './timing';
import Login from './Login';
import {Button,Copy,Logo} from './ui';
export default function App(){
  const [session,setSession]=useState(undefined),[source,setSource]=useState(null),[error,report]=useState(''),[retry,again]=useState(0);
  const enter=useCallback(s=>{beginLibrary();report('');setSession(s);},[]);
  const logout=async()=>{try{await signOut();setSource(null);setSession(null);report('');}catch{report('Oturum kapatılamadı.');}};
  useEffect(()=>{if(session===undefined)loadSession().then(s=>{beginLibrary();setSession(s||null);}).catch(()=>report('Kayıtlı oturum okunamadı.'));},[session,retry]);
  useEffect(()=>{
    if(!session)return;
    let active=true,timer;
    setSource(null);report('');
    bootstrap(session).then(({session:next,source:s})=>{
      if(!active)return;
      if(next!==session){setSession(next);return;}
      setSource(s);
      timer=setTimeout(()=>again(n=>n+1),Math.min(2147483647,Math.max(1,Date.parse(s.expiresAt)-Date.now())));
    }).catch(e=>{if(active)report(e.message);});
    return ()=>{active=false;clearTimeout(timer);};
  },[session,retry]);
  return <View style={{flex:1,backgroundColor:'#090a0e'}}><StatusBar hidden/>
    {session===null?<Login enter={enter}/>:source&&!error?<Browse source={source} logout={logout} recheck={()=>again(retry+1)}/>:
      <View style={{flex:1,padding:36,justifyContent:'center',gap:14}}><Logo/><Copy>{error||'Kişisel yayın hattı doğrulanıyor…'}</Copy>
      {!!error&&<><Button onPress={()=>again(retry+1)}>Tekrar dene</Button><Button onPress={logout}>Girişe dön</Button></>}</View>}
  </View>;
}
