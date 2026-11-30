import React,{useEffect,useRef,useState} from 'react';
import {AppState,View} from 'react-native';
import {requireNativeView} from 'expo';
import {firstFrame} from './timing';
import {Button,Copy} from './ui';

const VlcView=requireNativeView('FlixifyVlc');
export default function Player({uri,title,live,close}) {
  const ref=useRef(null);
  const [paused,setPaused]=useState(false),[visible,setVisible]=useState(false);
  const [status,setStatus]=useState('opening'),[attempt,retry]=useState(0);
  useEffect(()=>{
    const sub=AppState.addEventListener('change',s=>{if(s!=='active')setPaused(true);});
    return ()=>sub.remove();
  },[]);
  const terminal=status==='error'||status==='ended';
  const label=status==='error'?'VLC bu yayını açamadı.':status==='ended'?'Yayın sona erdi.':visible?title:'İlk görüntü bekleniyor…';
  return <View style={{flex:1,backgroundColor:'#000'}}>
    <VlcView key={attempt} ref={ref} source={uri} paused={paused} style={{flex:1}}
      onPlaybackState={event=>setStatus(event.nativeEvent.state)}
      onFirstFrame={()=>{firstFrame();setVisible(true);}}/>
    <View style={{padding:10,gap:6}}>
      <Copy>{label}</Copy>
      <View style={{flexDirection:'row',alignItems:'center',gap:8}}>
        {terminal?<Button preferred onPress={()=>{setStatus('opening');setPaused(false);setVisible(false);retry(n=>n+1);}}>Tekrar aç</Button>:
          <Button preferred onPress={()=>setPaused(p=>!p)}>{paused?'Devam et':'Duraklat'}</Button>}
        {!live&&!terminal&&<><Button onPress={()=>ref.current?.seekBy(-10)}>−10 sn</Button><Button onPress={()=>ref.current?.seekBy(10)}>+10 sn</Button></>}
        <Button onPress={close}>Geri</Button>
      </View></View></View>;
}
