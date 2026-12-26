import React, {useEffect, useImperativeHandle, useRef, useState} from 'react';
import {BackHandler, Image, Pressable, StyleSheet, Text, View, useWindowDimensions} from 'react-native';
import {clock, matchesPreview, sceneLeft} from './scenePreview.mjs';

const shade = require('../assets/player/overlay.png');

// One extraction in flight. While the key is held, coalesce queued positions
// to the most recent one so the retriever actually finishes rendering frames.
const ScenePreview = React.forwardRef(function ScenePreview({
  surface, measurementId, serial, view, close, commit,
}, ref) {
  const {width, height} = useWindowDimensions();
  const inset = Math.max(24, Math.round(width * .045));
  const track = width - 2 * inset;
  const frame = Math.round(Math.min(244, width * .245, (height - 120) * 16 / 9));
  const {position, duration, delta, released, quick, committing, error} = view;
  const [candidate, setCandidate] = useState(null);
  const [picture, setPicture] = useState(null);
  const [unavailable, setUnavailable] = useState(null);
  const queue = useRef(null);
  const moving = !!delta && !released;
  const exact = picture?.at === position;
  // Android decodes data URIs asynchronously. Replacing a visible Image's
  // source clears its old bitmap, so keep that view until onLoad of the next.
  const frames = picture ? [picture] : [];
  if (candidate && candidate.at !== picture?.at) frames.push(candidate);
  const show = picture && (exact || unavailable !== position);
  const target = clock(position);
  const percent = position * 100 / duration + '%';

  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!committing) close();
      return true;
    });
    return () => back.remove();
  }, [close, committing]);

  useEffect(() => {
    const player = surface.current;
    const cache = new Map();
    let active, timeout, next, latest;
    function request(at) {
      latest = at;
      if (cache.has(at)) {
        setCandidate({at,uri:cache.get(at)});
        setUnavailable(null);
        return;
      }
      if (active) return;
      const id = ++serial.current;
      active = {id,at};
      const fail = () => receive({measurementId,requestId:id,positionMs:at});
      timeout = setTimeout(fail, 5500);
      if (!player) fail();
      else player.requestPreview(at,measurementId,id).catch(fail);
    }
    function receive(event) {
      if (!active || !matchesPreview(event,measurementId,active.id,active.at)) return;
      const {at} = active;
      active = null;
      clearTimeout(timeout);
      if (event.image) {
        if (cache.size >= 8) cache.delete(cache.keys().next().value);
        cache.set(at,event.image);
        if (at === latest || !cache.has(latest)) setCandidate({at,uri:event.image});
        if (at === latest) setUnavailable(null);
      } else if (at === latest) {
        setUnavailable(at);
      }
      if (at !== latest) request(latest);
    }
    queue.current = {receive, select(at) {
      clearTimeout(next);
      // Allow a quick burst to settle without starving a continuous hold.
      next = setTimeout(() => request(at), 60);
    }};
    return () => {
      active = null;
      clearTimeout(timeout);
      clearTimeout(next);
      queue.current = null;
      player?.cancelPreview().catch(() => {});
    };
  }, [surface, measurementId, serial]);
  useImperativeHandle(ref, () => ({receive:event => queue.current?.receive(event)}), []);
  useEffect(() => {
    if (!committing) queue.current?.select(position);
  }, [position, committing]);

  const hint = error ? 'Bu konuma gidilemedi' : committing ? 'Sahne açılıyor…'
    : quick ? (released ? 'Sahneye geçiliyor…' : 'Bırakınca bu konuma geç') : 'OK ile seç     ·     Geri ile vazgeç';
  return <Pressable style={StyleSheet.absoluteFill} hasTVPreferredFocus focusable
    accessibilityRole="adjustable" accessibilityLabel={(exact ? 'Sahne önizlemesi ' : 'Sahne konumu ') + target}
    accessibilityHint="Sağ ve sol ile sar, basılı tutarak hızlan, Geri ile vazgeç" onPress={() => commit()}>
    <Image source={shade} accessible={false} resizeMode="stretch" style={s.shade}/>
    <View style={[s.bottom, {left:inset, right:inset}]}>
      <View style={[s.frame, show && s.border, {width:frame, height:Math.round(frame * 9 / 16),
        marginLeft:sceneLeft(track,frame,position,duration)}]}>
        {frames.map(item => <Image key={item.at} source={{uri:item.uri}} accessible={false}
          resizeMode="cover" fadeDuration={0} style={[StyleSheet.absoluteFill, (!show || item !== picture) && s.hidden]}
          onLoad={() => setPicture(item)}
          onError={() => {
            setCandidate(current => current === item ? null : current);
            setPicture(current => current === item ? null : current);
            setUnavailable(item.at);
          }}/>)}
        {(!show || exact) && <Text style={s.timestamp}>{target}</Text>}
      </View>
      <View style={s.track}>
        <View style={[s.fill, {width:percent}]}><View style={s.thumb}/></View>
      </View>
      <View style={s.row}>
        <Text style={s.time}>{target}</Text>
        <View style={s.cues}>
          {moving && <View style={s.badge}>
            <Text style={s.speed}>{delta < 0 ? '◀◀' : '▶▶'}  {Math.abs(delta)/1000} sn</Text>
          </View>}
          <Text style={s.hint} numberOfLines={1}>{hint}</Text>
        </View>
        <Text style={s.time}>{clock(duration)}</Text>
      </View>
    </View>
  </Pressable>;
});

export default ScenePreview;

const s = StyleSheet.create({
  shade: {position:'absolute', bottom:0, width:'100%', height:270, maxHeight:'100%'},
  bottom: {position:'absolute', bottom:27, gap:14},
  frame: {alignItems:'center', borderRadius:10, overflow:'hidden'},
  border: {borderWidth:2, borderColor:'#ffffffed'},
  hidden: {opacity:0},
  timestamp: {position:'absolute', bottom:5, color:'#fff', backgroundColor:'#090b10d9', borderRadius:5,
    fontVariant:['tabular-nums'], fontWeight:'600', fontSize:12, paddingVertical:2, paddingHorizontal:8},
  track: {height:4, borderRadius:2, backgroundColor:'#ffffff54'},
  fill: {height:4, borderRadius:2, backgroundColor:'#fa2547', justifyContent:'center'},
  thumb: {position:'absolute', right:-6, width:12, height:12, borderRadius:6, backgroundColor:'#fff'},
  row: {flexDirection:'row', alignItems:'center', justifyContent:'space-between'},
  time: {color:'#fff', fontSize:14, fontWeight:'600', fontVariant:['tabular-nums']},
  hint: {color:'#e2e3e7', fontSize:13, fontWeight:'500', flexShrink:1},
  cues: {height:25, flexDirection:'row', gap:12, alignItems:'center', flexShrink:1},
  badge: {paddingHorizontal:9, paddingVertical:4, borderRadius:6, backgroundColor:'#cc1134'},
  speed: {color:'#fff', fontSize:13, fontWeight:'700'},
});
