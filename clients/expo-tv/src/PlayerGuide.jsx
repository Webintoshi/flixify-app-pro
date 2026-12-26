import React, {memo, useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {FlatList, Image, Modal, StyleSheet, Text, TVFocusGuideView, View, useWindowDimensions} from 'react-native';
import {TvControl} from './browseControls';
import {channelLabel, countryLabel} from './browseCatalog.mjs';
import {guideSelection, slotTime} from './playerGuide.mjs';

const shade = require('../assets/player/shade.png');
const accent = '#fa2547';
const stationKey = item => item.id;

const StationLogo = memo(function StationLogo({item}) {
  const [failed, setFailed] = useState(null);
  if (!item?.art || failed === item.art) return null;
  return <View style={s.logo}>
    <Image accessible={false} style={s.logoArt} resizeMode="contain" resizeMethod="resize"
      fadeDuration={0} source={{uri: item.art}} onError={() => setFailed(item.art)}/>
  </View>;
});

export function LiveInfo({channel, title, guide, canBrowse, paused}) {
  const time = slotTime(guide);
  return <>
    <View style={s.bar}>
      <StationLogo item={channel}/>
      <Text numberOfLines={1} style={s.channel}>{title}</Text>
      <View style={s.flag}><View style={s.dot}/><Text style={s.live}>{paused ? 'DURAKLATILDI' : 'CANLI'}</Text></View>
      <View style={s.space}/>
      {canBrowse && <View style={s.hint}>
        <Image source={require('../assets/browse/down.png')} accessible={false} style={s.arrow}/>
        <Text style={s.hintLabel}>Mini rehber</Text>
      </View>}
    </View>
    {!!guide?.now && <View style={s.info}>
      <View style={s.line}>
        <Text numberOfLines={1} style={s.headline}>{guide.now}</Text>
        {!!guide.next && <Text numberOfLines={1} style={s.upNext}>Sıradaki    <Text style={s.next}>{guide.next}</Text></Text>}
      </View>
      {time && <View style={s.line}>
        <Text style={s.time}>{time.range}</Text>
        <View style={s.track}><View style={[s.fill, {width: time.width}]}/></View>
        <Text style={s.time}>{time.remaining} dk kaldı</Text>
      </View>}
    </View>}
  </>;
}

const GuideCard = memo(function GuideCard({item, program, range, progress, current, preferred, focus, select}) {
  return <TvControl label={'Kanal ' + item.title} selected={current} preferred={preferred}
    accessibilityHint={program}
    onFocus={() => focus(item)} onPress={() => select(item.id)} focusStyle={s.focus}
    style={focused => [s.card, focused && s.bright]}>
    {focused => <>
      <View style={s.cardTop}>
        <StationLogo item={item}/>
        <Text numberOfLines={1} style={[s.name, focused && s.dark]}>{item.title}</Text>
        {current && <View style={s.dot}/>}
      </View>
      <Text numberOfLines={1} style={[s.program, focused && s.dark]}>{program}</Text>
      <Text numberOfLines={1} style={[s.meta, focused && s.dim]}>{range || countryLabel(item.country)}</Text>
      {range && <View style={s.cardTrack}><View style={[s.fill, {width: progress}]}/></View>}
    </>}
  </TvControl>;
});

export default function PlayerGuide({channels, channelIndex, chooseChannel, guideFor, requestGuide, close}) {
  const {width} = useWindowDimensions();
  const [shown, setShown] = useState(false);
  const [target, setTarget] = useState(channelIndex);
  const playing = channels[channelIndex];
  const [preview, setPreview] = useState(null);
  useEffect(() => preview ? requestGuide?.(preview) : undefined, [preview, requestGuide]);
  const visible = width < 740 ? 3 : 4;
  const stride = Math.floor((width - 60) / visible);
  const offset = Math.max(0, Math.min(channels.length - visible, channelIndex - 1));

  // Preview requests are debounced separately. Keep FlatList props stable as
  // focus moves so Pressable can repaint just the old and new focus rings.
  const focus = useCallback(item => {
    if (item.id === playing?.id) {
      setPreview(null);
      if (shown) setTarget(null);
    } else if (shown) {
      setPreview(item);
    }
  }, [playing?.id, shown]);

  // Player recreates its actions when guide data arrives. Use the latest
  // committed actions without invalidating every visible card.
  const actions = useRef({close, chooseChannel});
  useLayoutEffect(() => {
    actions.current = {close, chooseChannel};
  }, [close, chooseChannel]);
  const select = useCallback(id => {
    const index = guideSelection(channels, channelIndex, id);
    const {close, chooseChannel} = actions.current;
    close();
    if (index !== null) chooseChannel(index);
  }, [channels, channelIndex]);
  const getItemLayout = useCallback((_, index) => ({length: stride, offset: index * stride, index}), [stride]);
  const renderItem = useCallback(({item, index}) => {
    const slot = guideFor?.(item);
    const time = slot && slotTime(slot);
    return <View style={{width: stride, paddingHorizontal: 6}}>
      <GuideCard item={item} program={slot?.now || channelLabel(item)} range={time?.range} progress={time?.width}
        current={index === channelIndex} preferred={shown && index === target} focus={focus} select={select}/>
    </View>;
  }, [stride, guideFor, channelIndex, shown, target, focus, select]);

  return <Modal transparent visible animationType="none" statusBarTranslucent navigationBarTranslucent
    onShow={() => setShown(true)} onRequestClose={close}>
    <View style={s.overlay}>
      <Image source={shade} accessible={false} resizeMode="stretch" style={s.shade}/>
      <View style={s.watching}>
        <View style={s.dot}/>
        <Text numberOfLines={1} style={s.watchingTitle}>CANLI    {playing?.title}</Text>
      </View>
      <View style={s.heading}>
        <Text accessibilityRole="header" style={s.headingText}>Şimdi yayında</Text>
        <Text style={s.legend}>OK   İzle       Geri   Kapat</Text>
      </View>
      <TVFocusGuideView autoFocus trapFocusUp trapFocusDown trapFocusLeft trapFocusRight style={s.guide}>
        <FlatList style={s.list} data={channels} horizontal keyExtractor={stationKey} showsHorizontalScrollIndicator={false}
          initialNumToRender={visible + 2} windowSize={3} removeClippedSubviews={false} scrollAnimationEnabled={false}
          initialScrollIndex={offset || undefined}
          getItemLayout={getItemLayout} renderItem={renderItem}/>
      </TVFocusGuideView>
    </View>
  </Modal>;
}

const s = StyleSheet.create({
  logo: {backgroundColor: '#fff', borderRadius: 5, padding: 3, width: 42, height: 29},
  logoArt: {width: '100%', height: '100%'},
  bar: {position: 'absolute', top: 26, left: 36, right: 36, flexDirection: 'row', gap: 11, alignItems: 'center'},
  space: {flex: 1},
  channel: {flexShrink: 1, color: '#fff', fontSize: 21, fontWeight: '700', textShadowColor: '#000', textShadowRadius: 5},
  flag: {flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 4, paddingHorizontal: 9, borderRadius: 5, backgroundColor: '#101116db'},
  dot: {height: 7, width: 7, borderRadius: 4, backgroundColor: accent},
  live: {color: 'white', fontSize: 11, fontWeight: '700', letterSpacing: 0.6},
  hint: {flexDirection: 'row', gap: 7, alignItems: 'center', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 7, backgroundColor: '#101116b0'},
  arrow: {width: 15, height: 15, tintColor: 'white'},
  hintLabel: {fontSize: 14, fontWeight: '600', color: 'white'},
  info: {position: 'absolute', bottom: 84, left: 36, right: 36, gap: 10},
  headline: {flex: 1, color: 'white', fontSize: 28, fontWeight: '700', letterSpacing: -0.6},
  upNext: {color: '#d2d3d8', fontSize: 14, maxWidth: '43%'},
  next: {fontWeight: '600', color: 'white'},
  line: {flexDirection: 'row', gap: 14, alignItems: 'center'},
  time: {color: 'white', fontSize: 13, fontVariant: ['tabular-nums']},
  track: {flex: 1, height: 4, backgroundColor: '#ffffff4a', borderRadius: 2, overflow: 'hidden'},
  fill: {height: '100%', backgroundColor: accent},
  overlay: {flex: 1, justifyContent: 'flex-end', backgroundColor: '#05060c26', paddingBottom: 26},
  shade: {position: 'absolute', width: '100%', height: '70%', bottom: 0},
  watching: {position: 'absolute', left: 36, top: 26, backgroundColor: '#0c0d12d9', borderRadius: 6, flexDirection: 'row', alignItems: 'center', paddingVertical: 8, paddingHorizontal: 12, gap: 8, maxWidth: '80%'},
  watchingTitle: {color: 'white', fontSize: 14, fontWeight: '600', flexShrink: 1},
  heading: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 36, marginBottom: 12},
  headingText: {color: 'white', fontSize: 22, letterSpacing: -0.4, fontWeight: '700'},
  legend: {fontSize: 14, color: '#f8f8fa'},
  guide: {height: 121, marginHorizontal: 30},
  list: {height: 121},
  card: {height: 119, backgroundColor: '#1a1b23f2', borderRadius: 10, padding: 12, gap: 5, overflow: 'hidden'},
  bright: {backgroundColor: '#f9fafb'},
  focus: {borderColor: accent, borderWidth: 2},
  cardTop: {flexDirection: 'row', gap: 7, alignItems: 'center', height: 29, marginBottom: 4},
  name: {flex: 1, fontSize: 14, fontWeight: '600', color: '#e0e1e6'},
  program: {fontSize: 17, fontWeight: '700', color: 'white'},
  meta: {fontSize: 13, color: '#c4c5cf', fontVariant: ['tabular-nums']},
  dark: {color: '#0d0e15'},
  dim: {color: '#464755'},
  cardTrack: {height: 4, position: 'absolute', bottom: 0, width: '100%', left: 0, backgroundColor: '#88889955'},
});
