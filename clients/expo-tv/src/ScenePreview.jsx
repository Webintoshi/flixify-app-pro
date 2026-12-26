import React, {useEffect, useImperativeHandle, useRef, useState} from 'react';
import {ActivityIndicator, BackHandler, Image, Pressable, StyleSheet, Text, View, useTVEventHandler, useWindowDimensions} from 'react-native';
import {clock, matchesPreview, previewKeys, sceneLeft, scenePosition} from './scenePreview.mjs';

const shade = require('../assets/player/overlay.png');

// The cursor belongs to this overlay. Only OK may move the underlying player.
const ScenePreview = React.forwardRef(function ScenePreview({
  surface, measurementId, serial, initial, duration, close, onSeek,
}, ref) {
  const {width, height} = useWindowDimensions();
  const inset = width < 740 ? 24 : 36;
  const track = width - 2 * inset;
  const frame = Math.round(Math.min(232, width * 0.285, (height - 126) * 16 / 9));
  const [position, setPosition] = useState(() => scenePosition(initial, duration));
  const [picture, setPicture] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  const [keyStep] = useState(previewKeys);
  const seeking = useRef(false);
  const alive = useRef(true);
  const cache = useRef(new Map());
  const active = useRef(null);
  const cursor = useRef(position);

  function cancel() {
    if (!seeking.current) close();
  }
  useEffect(() => {
    const player = surface.current;
    alive.current = true;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      cancel();
      return true;
    });
    return () => {
      alive.current = false;
      active.current = null;
      back.remove();
      player?.cancelPreview().catch(() => {});
    };
  }, [surface]);

  useImperativeHandle(ref, () => ({
    receive(event) {
      if (!matchesPreview(event, measurementId, active.current, cursor.current)) return;
      active.current = null;
      if (event.image) {
        const images = cache.current;
        if (images.size >= 8) images.delete(images.keys().next().value);
        images.set(cursor.current, event.image);
      }
      setPicture(event.image || '');
    },
  }), [measurementId]);

  useEffect(() => {
    const hit = cache.current.get(position);
    if (hit) {
      setPicture(hit);
      return;
    }
    const id = ++serial.current;
    const fallback = () => {
      if (active.current !== id) return;
      active.current = null;
      setPicture('');
    };
    const timer = setTimeout(() => {
      active.current = id;
      if (!surface.current) return fallback();
      surface.current.requestPreview(position, measurementId, id).catch(fallback);
    }, 180);
    const timeout = setTimeout(fallback, 6000);
    return () => {
      active.current = null;
      clearTimeout(timer);
      clearTimeout(timeout);
    };
  }, [surface, measurementId, serial, position]);

  function move(delta) {
    if (seeking.current) return;
    const next = scenePosition(cursor.current, duration, delta);
    if (next === cursor.current) return;
    cursor.current = next;
    active.current = null;
    setError(false);
    setPicture(null);
    setLoaded(false);
    setPosition(next);
  }
  useTVEventHandler(event => {
    const delta = keyStep(event.eventType, event.eventKeyAction, performance.now());
    if (delta) move(delta);
    if (event.eventType === 'down' && Number(event.eventKeyAction) !== 0) cancel();
  });

  async function commit() {
    if (seeking.current) return;
    seeking.current = true;
    const target = cursor.current;
    const ok = await surface.current?.seekTo(target, measurementId).catch(() => false);
    if (!alive.current) return;
    if (ok) {
      onSeek(target);
      close();
    } else {
      seeking.current = false;
      setError(true);
    }
  }

  const target = clock(position);
  const percent = position * 100 / duration + '%';
  const ready = !!picture && loaded;
  return <Pressable style={StyleSheet.absoluteFill} hasTVPreferredFocus focusable
    accessibilityRole="adjustable" accessibilityLabel={(ready ? 'Sahne önizlemesi ' : 'Sahne konumu ') + target}
    accessibilityHint="Sağ ve sol ile ilerle, OK ile seç, Geri ile vazgeç"
    accessibilityActions={[{name: 'increment'}, {name: 'decrement'}, {name: 'activate'}]}
    onAccessibilityAction={({nativeEvent}) => {
      if (nativeEvent.actionName === 'activate') commit();
      else if (nativeEvent.actionName === 'increment') move(10000);
      else if (nativeEvent.actionName === 'decrement') move(-10000);
    }}
    onPress={commit}>
    <Image source={shade} accessible={false} resizeMode="stretch" style={s.shade}/>
    <View style={[s.bottom, {left: inset, right: inset}]}>
      <View style={[s.frame, {width: frame, height: Math.round(frame * 9 / 16), marginLeft: sceneLeft(track, frame, position, duration)}]}>
        {!!picture && <Image key={position} source={{uri: picture}} accessible={false} resizeMode="contain" fadeDuration={0}
          style={s.still} onLoad={() => { if (cursor.current === position) setLoaded(true); }}
          onError={() => { if (cursor.current === position) setPicture(''); }}/>}
        {!ready && (picture === '' ? <Text style={s.unavailable}>Görsel yok</Text> : <ActivityIndicator color="#fff"/>)}
        <Text style={s.timestamp}>{target}</Text>
      </View>
      <View style={s.track}>
        <View style={[s.fill, {width: percent}]}><View style={s.thumb}/></View>
      </View>
      <View style={s.row}>
        <Text style={s.time}>{target}</Text>
        <Text style={s.hint} numberOfLines={1}>{error ? 'Bu konuma gidilemedi' : '←   10 sn   →       OK   Seç       Geri   Vazgeç'}</Text>
        <Text style={s.time}>{clock(duration)}</Text>
      </View>
    </View>
  </Pressable>;
});

export default ScenePreview;

const s = StyleSheet.create({
  shade: {position: 'absolute', bottom: 0, width: '100%', height: 310, maxHeight: '100%'},
  bottom: {position: 'absolute', bottom: 28, gap: 16},
  frame: {alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#fff',
    borderRadius: 10, overflow: 'hidden', backgroundColor: '#14161d'},
  still: {width: '100%', height: '100%'},
  timestamp: {position: 'absolute', bottom: 6, alignSelf: 'center', color: '#fff', backgroundColor: '#080910df',
    fontVariant: ['tabular-nums'], fontWeight: '700', fontSize: 14, paddingVertical: 2, paddingHorizontal: 9, borderRadius: 5},
  unavailable: {fontSize: 13, color: '#d8dae3', marginBottom: 16},
  track: {height: 5, borderRadius: 4, backgroundColor: '#ffffff61'},
  fill: {height: 5, borderRadius: 4, backgroundColor: '#ff284c', justifyContent: 'center'},
  thumb: {position: 'absolute', right: -7, width: 15, height: 15, borderRadius: 8, backgroundColor: '#fff'},
  row: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'},
  time: {color: '#fff', fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums']},
  hint: {color: '#f5f5fa', fontSize: 15, fontWeight: '500', flexShrink: 1},
});
