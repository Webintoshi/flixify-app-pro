import React, {memo, useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {BackHandler, FlatList, Image, StyleSheet, Text, TVFocusGuideView, View, useWindowDimensions} from 'react-native';
import PlayerTimeline from './PlayerTimeline';
import {clock} from './programGuide.mjs';
import {TvControl} from './browseControls';
import {channelLabel, countryLabel} from './browseCatalog.mjs';
import {guideSelection, slotTime} from './playerGuide.mjs';

const shade = require('../assets/player/overlay.png');
const accent = '#fa2547';
const stationKey = item => item.id;
const channelColors = ['#244f72','#85324d','#326665','#584882','#835035'];
const cardShade = require('../assets/player/guide-shade.png');
const placeholder = require('../assets/player/radio.png');

const StationLogo = memo(function StationLogo({item, large = false}) {
  const [failed, setFailed] = useState(null);
  if (!item?.art || failed === item.art) return null;
  return <View style={[s.logo, large && s.largeLogo]}>
    <Image accessible={false} style={s.logoArt} resizeMode="contain" resizeMethod="resize"
      fadeDuration={0} source={{uri: item.art}} onError={() => setFailed(item.art)}/>
  </View>;
});

export function LiveInfo({channel, title, guide, paused, terminal, compact}) {
  const time = slotTime(guide);
  const nextStart = Number.isFinite(guide?.nextStart) ? clock(guide.nextStart) : '';
  return <>
    <View style={s.info}>
      <StationLogo item={channel} large={!compact}/>
      <View style={s.identity}>
        <View style={s.line}>
          {!terminal && <View style={[s.flag, paused && s.paused]}>
            {!paused && <View style={s.liveDot}/>}
            <Text style={s.live}>{paused ? 'DURAKLATILDI' : 'CANLI'}</Text>
          </View>}
          {!!guide?.now && <Text numberOfLines={1} style={s.channel}>{title}</Text>}
        </View>
        <Text numberOfLines={1} style={[s.headline, compact && s.smaller]}>{guide?.now || title}</Text>
      </View>
      {!!guide?.next && !compact && <View style={s.next}>
        <Text style={s.nextLabel}>SIRADAKİ{nextStart && '   ·   ' + nextStart}</Text>
        <Text numberOfLines={1} style={s.nextTitle}>{guide.next}</Text>
      </View>}
    </View>
    {time && <PlayerTimeline live start={time.range} end={time.remaining + ' dk kaldı'} width={time.width}/>}
  </>;
}

const GuideCard = memo(function GuideCard({item, color, program, artwork, range, progress, current, preferred, focus, select}) {
  const [failed, setFailed] = useState(null);
  const showArt = artwork && failed !== artwork;
  return <TvControl label={'Kanal ' + item.title} selected={current} preferred={preferred}
    accessibilityHint={program}
    onFocus={() => focus(item)} onPress={() => select(item.id)} focusStyle={s.focus}
    style={[s.card, {backgroundColor:color}]}>
    <Image source={placeholder} accessible={false} fadeDuration={0} resizeMode="cover" style={[s.cover,s.placeholder]}/>
    {showArt && <Image source={{uri: artwork}} resizeMode="cover" resizeMethod="resize" accessible={false} fadeDuration={0}
        style={s.cover} onError={() => setFailed(artwork)}/>}
    <Image source={cardShade} accessible={false} fadeDuration={0} resizeMode="stretch" style={s.cover}/>
    <View style={s.cardTop}>
      <StationLogo item={item}/>
      <Text numberOfLines={1} style={s.name}>{item.title}</Text>
      {current && <View style={s.dot}/>}
    </View>
    <View style={s.copy}>
      <Text numberOfLines={1} style={s.program}>{program}</Text>
      <Text numberOfLines={1} style={s.meta}>{range || countryLabel(item.country)}</Text>
    </View>
    {range && <View style={s.cardTrack}><View style={[s.fill, {width: progress}]}/></View>}
  </TvControl>;
});

export default function PlayerGuide({channels, channelIndex, chooseChannel, guideFor, requestGuide, close}) {
  const {width} = useWindowDimensions();
  const [shown, setShown] = useState(false);
  const [target, setTarget] = useState(channelIndex);
  const playing = channels[channelIndex];
  const release = useRef(null);
  useEffect(() => () => release.current?.(), [requestGuide]);
  const visible = width < 740 ? 3 : 4;
  const stride = Math.floor((width - 60) / visible);
  const offset = Math.max(0, Math.min(channels.length - visible, channelIndex - 1));

  // Preview requests are debounced separately. Keep FlatList props stable as
  // focus moves so Pressable can repaint just the old and new focus rings.
  const focus = useCallback(item => {
    release.current?.();
    release.current = null;
    if (item.id === playing?.id) {
      if (shown) setTarget(null);
    } else if (shown) {
      release.current = requestGuide?.(item);
    }
  }, [playing?.id, shown, requestGuide]);

  // Player recreates its actions when guide data arrives. Use the latest
  // committed actions without invalidating every visible card.
  const actions = useRef({close, chooseChannel});
  useLayoutEffect(() => {
    actions.current = {close, chooseChannel};
  }, [close, chooseChannel]);
  // Reuse the video window. Only the guide is focusable while it is open.
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      actions.current.close();
      return true;
    });
    return () => back.remove();
  }, []);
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
      <GuideCard item={item} color={channelColors[index % channelColors.length]} program={slot?.now || channelLabel(item)} artwork={slot?.art} range={time?.range} progress={time?.width}
        current={index === channelIndex} preferred={shown && index === target} focus={focus} select={select}/>
    </View>;
  }, [stride, guideFor, channelIndex, shown, target, focus, select]);

  return <View style={s.overlay} onLayout={() => setShown(true)}>
    <Image source={shade} accessible={false} resizeMode="stretch" style={s.shade}/>
    <View style={s.heading}>
      <Text accessibilityRole="header" style={s.headingText}>Şimdi yayında</Text>
      <View style={s.watching}>
        <View style={s.dot}/>
        <Text numberOfLines={1} style={s.watchingTitle}>{playing?.title}</Text>
      </View>
      <Text style={s.legend}>OK   İzle       Geri   Kapat</Text>
    </View>
    <TVFocusGuideView autoFocus trapFocusUp trapFocusDown trapFocusLeft trapFocusRight style={s.guide}>
      <FlatList style={s.list} data={channels} horizontal keyExtractor={stationKey} showsHorizontalScrollIndicator={false}
        initialNumToRender={visible + 2} windowSize={3} removeClippedSubviews={false} scrollAnimationEnabled={false}
        initialScrollIndex={offset || undefined}
        getItemLayout={getItemLayout} renderItem={renderItem}/>
    </TVFocusGuideView>
  </View>;
}

const s = StyleSheet.create({
  logo: {backgroundColor: '#fff', borderRadius: 5, padding: 3, width: 42, height: 29},
  logoArt: {width: '100%', height: '100%'},
  largeLogo: {width: 74, height: 53, borderRadius: 9, padding: 5},
  info: {flexDirection: 'row', alignItems: 'center', gap: 15},
  identity: {flex: 1, gap: 5},
  line: {flexDirection: 'row', gap: 9, alignItems: 'center'},
  flag: {flexDirection:'row', gap:5, alignItems:'center', paddingVertical:3, paddingHorizontal:8, borderRadius:5, backgroundColor:'#d51437'},
  liveDot: {width:6, height:6, borderRadius:3, backgroundColor:'#fff'},
  paused: {backgroundColor: '#30343e'},
  live: {color: '#fff', fontSize: 11, lineHeight: 15, fontWeight: '800', letterSpacing: 0.6},
  channel: {flexShrink: 1, color: '#fff', fontSize: 16, fontWeight: '600', textShadowColor: '#000', textShadowRadius: 4},
  headline: {color: '#fff', fontSize: 22, lineHeight: 27, fontWeight: '600', letterSpacing: -0.3, textShadowColor: '#000', textShadowRadius: 5},
  smaller: {fontSize: 18, lineHeight: 23},
  next: {maxWidth:'34%', paddingLeft:18, borderLeftWidth:1, borderColor:'#ffffff46', gap:5},
  nextLabel: {fontSize: 12, color: '#e1e2e7', letterSpacing: 1, fontWeight: '700'},
  nextTitle: {fontSize: 16, fontWeight: '600', color: 'white'},
  overlay: {...StyleSheet.absoluteFill, justifyContent: 'flex-end', paddingBottom: 26},
  shade: {position: 'absolute', width: '100%', height: 336, maxHeight: '100%', bottom: 0},
  dot: {height: 8, width: 8, borderRadius: 4, backgroundColor: accent},
  watching: {flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1},
  watchingTitle: {color: '#fff', fontSize: 15, fontWeight: '600', flexShrink: 1},
  heading: {flexDirection: 'row', alignItems: 'center', paddingHorizontal: 36, gap: 15, marginBottom: 13},
  headingText: {color: '#fff', fontSize: 21, fontWeight: '700', letterSpacing: -0.4},
  legend: {fontSize: 14, color: '#f8f8fa'},
  guide: {height: 146, marginHorizontal: 30},
  list: {height: 146},
  // Inset text only. Percent widths for the artwork and progress bar use the card's content box.
  card: {height: 144, backgroundColor: '#1b1e27', borderRadius: 10, borderWidth: 3, justifyContent: 'space-between', overflow: 'hidden'},
  // Set explicit image dimensions so the narrow gradient asset also covers
  // the full card on Android instead of taking its intrinsic width.
  cover: {position: 'absolute', top: 0, left: 0, width: '100%', height: '100%'},
  placeholder: {opacity: .42},
  focus: {borderColor: '#ff4864'},
  cardTop: {marginTop: 11, marginHorizontal: 11, flexDirection: 'row', gap: 7, alignItems: 'center', height: 29},
  name: {flex: 1, fontSize: 15, fontWeight: '700', color: 'white', textShadowColor: '#000', textShadowRadius: 5},
  copy: {gap: 3, marginHorizontal: 11, marginBottom: 13},
  program: {fontSize: 17, fontWeight: '700', color: 'white'},
  meta: {fontSize: 13, color: '#d3d5de', fontVariant: ['tabular-nums']},
  cardTrack: {height: 4, position: 'absolute', bottom: 0, width: '100%', left: 0, backgroundColor: '#88889955'},
  fill: {height: '100%', backgroundColor: accent},
});
