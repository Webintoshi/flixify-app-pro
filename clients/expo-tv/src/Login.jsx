import React,{useEffect,useState} from 'react';
import {BackHandler,Image,View,TextInput} from 'react-native';
import {api,installation,saveSession} from './network';
import {Title,Copy,Logo,Button,field} from './ui';
export default function Login({enter}) {
  const [mode,setMode]=useState('qr'),[attempt,retry]=useState(0),[qr,setQr]=useState(null),[msg,note]=useState('');
  const [value,type]=useState(''),[challenge,setChallenge]=useState(null),[busy,wait]=useState(false);
  useEffect(()=>{
    if(mode==='qr')return;
    const sub=BackHandler.addEventListener('hardwareBackPress',()=>{setMode('qr');return true;});
    return ()=>sub.remove();
  },[mode]);
  useEffect(()=>{
    if(mode!=='qr')return;
    let active=true,target,timer,accepted=false;
    const cancel=()=>target && api('/auth/device/cancel',target).catch(()=>{});
    async function start(){
      setQr(null);note('QR kodu hazırlanıyor…');
      try {
        const p=await api('/auth/device/start',{platform:'android_tv',deviceName:'Flixify Android TV',installationId:await installation()});
        target={requestId:p.requestId,deviceSecret:p.deviceSecret};
        if(!active){cancel();return;}
        if(!/^[A-Z]{4}-[A-Z]{4}$/.test(p.userCode)||p.verificationUriComplete!=='https://flixify.vip/cihaz?code='+p.userCode)throw Error('Eşleştirme adresi doğrulanamadı.');
        setQr(p);note('Telefon kameranla okut ve bu TV’yi onayla.');
        async function poll(){
          if(!active)return;
          if(Date.now()>=Date.parse(p.expiresAt)){setQr(null);note('Kodun süresi doldu. Yeni kod alabilirsin.');return;}
          try{
            const r=await api('/auth/device/token',target);
            if(!active)return;
            if(r.status==='authorized'){
              const s=await saveSession(r.session);
              if(!active)return;
              accepted=true;api('/auth/device/ack',target).catch(()=>{});enter(s);return;
            }
            if(!['pending','slow_down','authorization_pending'].includes(r.status)){setQr(null);note('Eşleştirme sona erdi. Yeni kod alabilirsin.');return;}
            timer=setTimeout(poll,Math.max(2,r.intervalSeconds||p.intervalSeconds)*1000);
          }catch(e){if(active){note(e.message);timer=setTimeout(poll,4000);}}
        }
        timer=setTimeout(poll,2000);
      }catch(e){if(active)note(e.message);}
    }
    start();return ()=>{active=false;clearTimeout(timer);if(!accepted)cancel();};
  },[mode,attempt]);
  async function submit(){
    if(busy)return;wait(true);note('');
    try{
      const installationId=await installation();
      if(challenge){
        const r=await api('/auth/email/verify',{installationId,challengeId:challenge.challengeId,challengeSecret:challenge.challengeSecret,code:value.trim()});
        enter(await saveSession(r.session??r));
      }else{
        setChallenge(await api('/auth/email/request',{installationId,email:value.trim(),intent:'login',platform:'android_tv',deviceName:'Flixify Android TV'}));type('');note('E-postana gelen altı haneli kodu gir.');
      }
    }catch(e){note(e.message);}finally{wait(false);}
  }
  return <View style={{flex:1,justifyContent:'center',paddingHorizontal:'8%',gap:12,alignItems:'flex-start'}}><Logo/><Title>Giriş yap veya kaydol</Title>
    {mode==='qr'? <View style={{flexDirection:'row',alignItems:'center',gap:24}}>
      <View style={{width:138,height:138,backgroundColor:'#faf9f5',borderRadius:10,padding:6}}>{qr&&<Image source={{uri:'data:image/png;base64,'+qr.qrPngBase64}} style={{flex:1}}/>}</View>
      <View style={{gap:12,width:310}}><Copy>{msg}</Copy><Title size={20}>{qr?.userCode||' '}</Title><Button onPress={()=>retry(attempt+1)}>Kodu yenile</Button></View></View>:
      <><TextInput style={field} value={value} onChangeText={type} autoCapitalize="none" keyboardType={challenge?'number-pad':'email-address'} placeholderTextColor="#999" placeholder={challenge?'6 haneli kod':'E-posta adresi'} onSubmitEditing={submit}/><Copy>{msg}</Copy><Button onPress={submit} disabled={busy || !(challenge?/^\d{6}$/.test(value):/.+@.+\..+/.test(value))}>{challenge?'Giriş yap':'Kod gönder'}</Button></>}
    <Button onPress={()=>{setChallenge(null);type('');note('');setMode(mode==='qr'?'email':'qr');}}>{mode==='qr'?'Kumandayla giriş yap':'QR ile giriş yap'}</Button></View>;
}
