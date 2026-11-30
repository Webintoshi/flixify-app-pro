import React,{useState} from 'react';
import {View} from 'react-native';
import {useEvent} from 'expo';
import {useVideoPlayer, VideoView} from 'expo-video';
import {firstFrame} from './timing';
import {Button,Copy} from './ui';
export default function Player({uri,title,close}) {
  const [visible,setVisible]=useState(false);
  const player=useVideoPlayer(uri,p=>p.play());
  const {status}=useEvent(player,'statusChange',{status:player.status});
  return <View style={{flex:1,backgroundColor:'#000'}}>
    <VideoView player={player} nativeControls contentFit="contain" style={{flex:1}} onFirstFrameRender={()=>{firstFrame();setVisible(true);}}/>
    <View style={{flexDirection:'row',alignItems:'center',padding:8,gap:14}}>
      <Button onPress={close}>Geri</Button><Copy>{status==='error'?'Yayın açılamadı.':visible?title:'İlk görüntü bekleniyor…'}</Copy>
    </View></View>;
}
