import React, {memo} from 'react';
import {Image, StyleSheet, Text, View} from 'react-native';

const modes = {movie: 'Film', episode: 'Dizi', live: 'Canlı TV', radio: 'Radyo'};

// The identity belongs to the transient controls. No permanent watermark.
export const PlayerIdentity = memo(function PlayerIdentity({kind, compact}) {
  return <View pointerEvents="none" style={StyleSheet.absoluteFill}>
    <Image accessible={false} fadeDuration={0} source={require('../assets/player/overlay.png')}
      resizeMode="stretch" style={s.topShade}/>
    <View style={[s.header, compact && s.narrow]}>
      <Image accessible={false} resizeMode="contain" fadeDuration={0}
        source={require('../assets/flixify_logo.png')} style={s.brand}/>
      <View style={s.rule}/>
      <Text style={s.kind}>{modes[kind]}</Text>
    </View>
  </View>;
});

const bars = [7, 16, 26, 11, 33, 21, 12, 25, 16, 8];
export const RadioBackdrop = memo(function RadioBackdrop({title, paused, playing}) {
  return <View style={s.radio} pointerEvents="none">
    <Image source={require('../assets/player/radio.png')} resizeMode="cover" fadeDuration={0}
      accessible={false} style={s.background}/>
    <View style={s.wave} accessible={false}>
      {bars.map((height, i) => <View key={i} style={[s.bar, {height: playing ? height : 5}]}/>)}
    </View>
    <Text numberOfLines={1} style={s.station}>{title}</Text>
    <Text style={s.status}>{paused ? 'Duraklatıldı' : playing ? 'Canlı radyo' : ''}</Text>
  </View>;
});

const s = StyleSheet.create({
  topShade: {position:'absolute', width:'100%', height:114, top:0, opacity:.65, transform:[{rotate:'180deg'}]},
  header: {position:'absolute', left:'4%', top:'4.4%', flexDirection:'row', alignItems:'center', gap:12},
  narrow: {left:20, top:14},
  brand: {width:113, height:28},
  rule: {width:1, height:15, backgroundColor:'#ffffff52'},
  kind: {fontSize:14, color:'#f8f8fa', fontWeight:'500', textShadowColor:'#000e', textShadowRadius:4},
  radio: {...StyleSheet.absoluteFill, backgroundColor:'#10111a', alignItems:'center', justifyContent:'center', paddingBottom:'8%'},
  background: {...StyleSheet.absoluteFill, width:'100%', height:'100%'},
  wave: {flexDirection:'row', height:40, alignItems:'center', gap:4},
  bar: {width:4, borderRadius:3, backgroundColor:'#ff4966'},
  station: {maxWidth:'77%', marginTop:12, fontSize:27, fontWeight:'700', color:'white'},
  status: {color:'#d3d1e0', fontSize:15, marginTop:5},
});
