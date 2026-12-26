import React, {memo, useCallback, useEffect, useMemo, useState} from 'react';
import useChannelPreview from './useChannelPreview';
import {FlatList, Image, ScrollView, StyleSheet, Text, TVFocusGuideView, View, useWindowDimensions} from 'react-native';
import {Action, TvControl} from './browseControls';
import {channelLabel, countryLabel, itemKey} from './browseCatalog.mjs';
import {clock} from './programGuide.mjs';
import {markLibrary} from './timing';

const LiveLogo = memo(function LiveLogo({channel}) {
  const [broken, setBroken] = useState(null);
  return channel.art && channel.art !== broken
    ? <Image accessible={false} style={styles.logo} source={{uri: channel.art}} resizeMode="contain" resizeMethod="resize"
        fadeDuration={0} onLoad={() => markLibrary('art')} onError={() => setBroken(channel.art)}/>
    : <Text style={styles.initial} numberOfLines={2}>{channel.title}</Text>;
});

const Backdrop = memo(function Backdrop({channel, picture}) {
  const [broken, setBroken] = useState('');
  const image = picture && picture !== broken;
  return <View pointerEvents="none" style={styles.artBoard}>
    {image ? <Image accessible={false} source={{uri: picture}} resizeMode="cover" fadeDuration={0}
      resizeMethod="resize" onError={() => setBroken(picture)} style={styles.backdrop}/>
    : <View style={styles.station}>
      <View style={styles.orbit}/><View style={[styles.orbit, styles.inner]}/>
      <View style={styles.largeLogo}><LiveLogo channel={channel}/></View>
    </View>}
    <Image accessible={false} source={require('../assets/browse/live-gradient.png')} style={styles.fade} resizeMode="stretch" fadeDuration={0}/>
  </View>;
});

function Program({channel, guide, compact, favorite, toggle, canFavorite, controls, open}) {
  const progress = guide && Math.max(0, Math.min(1, (Date.now() - guide.start) / (guide.end - guide.start)));
  return <View style={styles.program}>
    <Backdrop channel={channel} picture={guide?.art || channel.backdrop}/>
    <View style={[styles.copy, compact && styles.smallCopy]}>
      <View style={styles.eyebrow}>
        <View style={styles.live}><View style={styles.dot}/><Text style={styles.liveText}>CANLI</Text></View>
        <Text numberOfLines={1} style={styles.stationName}>{guide ? channel.title : channelLabel(channel)}</Text>
        <Text style={styles.meta}>{countryLabel(channel.country)}</Text>
      </View>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65} style={[styles.name, compact && styles.smallName]}>
        {guide?.now || channel.title}
      </Text>
      {guide && <View style={styles.time}>
        <Text style={styles.hour}>{clock(guide.start)}</Text>
        <View style={styles.bar}><View style={[styles.done, {width: (100 * progress) + '%'}]}/></View>
        <Text style={styles.hour}>{clock(guide.end)}</Text>
        <Text style={styles.meta}>{Math.max(1, Math.ceil((guide.end - Date.now()) / 60000))} dk kaldı</Text>
      </View>}
      {!!guide?.next && <Text numberOfLines={1} style={styles.next}>Sıradaki   ·   {clock(guide.nextStart)}   {guide.next}</Text>}
      {!compact && !!guide?.description && <Text numberOfLines={1} style={styles.desc}>{guide.description}</Text>}
      <View style={styles.actions}>
        <Action title="Hemen izle" icon="play" variant="primary" style={styles.watch} {...controls('live:watch')}
          onPress={() => open(channel, false, 'live:' + itemKey(channel))}/>
        <Action label={channel.title + (favorite ? ' favorilerden çıkar' : ' favorilere ekle')} icon={favorite ? 'heartFill' : 'heart'}
          variant="round" selected={favorite} accent={favorite} disabled={!canFavorite} {...controls('live:favorite')}
          onPress={() => toggle(channel)}/>
      </View>
    </View>
  </View>;
}

// Keep the list mounted when just the programme or focus preview changes.
// Pressable updates the focused card locally.
const ChannelStrip = memo(function ChannelStrip({channels, list, tileWidth, compact, restore, controls, point, open, more}) {
  return <View style={{height: compact ? 73 : 91}}>
    <FlatList ref={list} horizontal data={channels} keyExtractor={itemKey} extraData={restore}
      scrollAnimationEnabled={false} showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.cards} windowSize={5} initialNumToRender={10} maxToRenderPerBatch={8}
      removeClippedSubviews={false} getItemLayout={(_, i) => ({length: tileWidth+10, offset:(tileWidth+10)*i, index:i})}
      renderItem={({item, index}) => {
        const key = 'live:' + itemKey(item);
        const control = controls(key);
        return <TvControl label={item.title} style={[styles.card, {width: tileWidth, height: compact ? 59 : 75}]}
          preferred={control.preferred} focusStyle={styles.focus} onFocus={() => { point(item, index); control.onFocus(); }}
          onPress={() => open(item, false, key)} onLongPress={() => more(item,key)}>
          <LiveLogo channel={item}/>
        </TvControl>;
      }}/>
  </View>;
});

const Categories = memo(function Categories({pills, selected, controls, changeCategory}) {
  return <TVFocusGuideView autoFocus>
    <ScrollView horizontal scrollAnimationEnabled={false} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categories}>
      {pills.map(pill => <Action key={pill.id} title={pill.title} count={pill.count} variant="pill"
        selected={pill.id === selected} {...controls('live-pill:' + pill.id)} onPress={() => changeCategory(pill.id)}/>)}
    </ScrollView>
  </TVFocusGuideView>;
});

export default function TvLive({channels, selected, pills, changeCategory, controls, open, more,
  restore, favorite, toggleFavorite, canFavorite, guideFor, requestGuide, all, search, countries, refresh}) {
  const {width, height} = useWindowDimensions();
  const compact = height < 490;
  const tileWidth = Math.max(86, Math.round((width - 105) / (width < 780 ? 6.3 : 7.4)) - 10);
  const [pointed, point] = useState(() => ({index: 0, id: channels[0].id}));
  // The index is stable during navigation. Recover by id after a catalogue refresh.
  const channel = useMemo(() => channels[pointed.index]?.id === pointed.id
    ? channels[pointed.index] : channels.find(item => item.id === pointed.id) || channels[0], [channels, pointed]);
  const restoredIndex = useMemo(() => restore ? channels.findIndex(c => 'live:' + itemKey(c) === restore) : -1, [restore, channels]);
  const list = React.useRef(null);
  useEffect(() => {
    if (restoredIndex < 0) return;
    point({index: restoredIndex, id: channels[restoredIndex].id});
    list.current?.scrollToIndex({index: restoredIndex, animated: false, viewPosition: 0.35});
  }, [channels, restoredIndex]);
  const choose = useCallback((item, index) => {
    point(previous => previous.index === index && previous.id === item.id ? previous : {index, id: item.id});
  }, []);
  const {preview, flush} = useChannelPreview(channel, requestGuide, choose);
  // When UP takes focus off the strip, commit the pending channel before
  // Watch, Favorite, Search or All channels can be activated.
  function action(key) {
    const control = controls(key);
    return {...control, onFocus: () => { flush(); control.onFocus(); }};
  }
  const guide = guideFor(channel);
  const filters = pills.find(item => item.id === selected);
  return <View style={styles.screen}>
    <Program channel={channel} guide={guide} compact={compact} favorite={favorite(channel)} toggle={toggleFavorite}
      canFavorite={canFavorite(channel)} controls={action} open={open}/>
    <View style={styles.header}>
      <View style={styles.heading}>
        <Image source={require('../assets/flixify_logo.png')} style={styles.brand} accessible={false} resizeMode="contain"/>
        <Text style={styles.headerText}>Canlı TV</Text>
      </View>
      <Action title="Tüm kanallar" icon="live" {...action('live:grid')} onPress={() => all(channel)} style={styles.tool}/>
      <Action label="Bu kategoride kanal ara" icon="search" {...action('search')} onPress={() => search(channel)} style={styles.tool}/>
      <Action label="Ülkeler" icon="globe" {...controls('countries')} onPress={countries} style={styles.tool}/>
      <Action label="İçerikleri yenile" icon="refresh" {...controls('refresh')} onPress={refresh} style={styles.tool}/>
    </View>
    <View style={styles.section}>
      <View style={styles.row}>
        <Text style={styles.rowTitle}>{selected === 'favorite' || selected === 'recent' ? filters.title : (filters?.title || 'Canlı') + ' kanallar'}</Text>
        <Text numberOfLines={1} style={styles.detail}>{channels.length} kanal</Text>
      </View>
      <ChannelStrip channels={channels} list={list} tileWidth={tileWidth} compact={compact} restore={restore}
        controls={controls} point={preview} open={open} more={more}/>
      <Categories pills={pills} selected={selected} controls={controls} changeCategory={changeCategory}/>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  screen: {flex:1,backgroundColor:'#090a0e',overflow:'hidden'},
  header: {position:'absolute', left:23, right:25, top:16, flexDirection:'row',alignItems:'center',gap:7},
  heading: {flex:1,flexDirection:'row',alignItems:'center',gap:14},
  brand: {width:110,height:30},
  headerText: {fontSize:16,color:'#eeeef2',fontWeight:'600',borderLeftWidth:1,borderColor:'#666775',paddingLeft:14},
  tool: {borderRadius:20,backgroundColor:'rgba(22,23,30,.86)',paddingHorizontal:9,minHeight:36},
  program: {flex:1,justifyContent:'center',paddingTop:58},
  artBoard: {position:'absolute',top:0,bottom:-94,right:0,left:0},
  backdrop: {position:'absolute',top:0,right:0,bottom:0,width:'81%'},
  fade: {position:'absolute',left:0,top:0,width:'100%',height:'100%'},
  station: {position:'absolute',width:'46%',top:'12%',right:'3%',height:'66%',alignItems:'center',justifyContent:'center'},
  orbit: {position:'absolute',width:'126%',height:'106%',borderRadius:320,backgroundColor:'#140f16',borderWidth:1,borderColor:'#2e1723',transform:[{rotate:'-16deg'}]},
  inner: {width:'93%',height:'84%',backgroundColor:'#22111c',borderColor:'#481725'},
  largeLogo: {width:'52%',height:'49%',backgroundColor:'#fefefe',borderRadius:16,padding:20,alignItems:'center',justifyContent:'center'},
  copy: {width:'64%',paddingLeft:28,gap:10},
  smallCopy: {gap:5},
  eyebrow: {flexDirection:'row',gap:11,alignItems:'center'},
  live: {flexDirection:'row',alignItems:'center',gap:5,backgroundColor:'#e2193e',borderRadius:4,paddingVertical:3,paddingHorizontal:7},
  dot: {width:5,height:5,borderRadius:4,backgroundColor:'white'},
  liveText: {fontSize:11,letterSpacing:.6,fontWeight:'800',color:'white'},
  stationName: {color:'white',fontWeight:'700',fontSize:16,flexShrink:1},
  meta: {color:'#c3c3cd',fontSize:13,fontWeight:'500'},
  name: {color:'#fff',fontSize:43,letterSpacing:-1.25,fontWeight:'800',lineHeight:51},
  smallName: {fontSize:34,lineHeight:40},
  time: {flexDirection:'row',alignItems:'center',gap:10},
  hour: {fontWeight:'600',fontSize:14,color:'#fff',fontVariant:['tabular-nums']},
  bar: {backgroundColor:'#ffffff41',height:4,width:'26%',borderRadius:5},
  done: {height:4,borderRadius:5,backgroundColor:'#fa2547'},
  next: {fontWeight:'600',fontSize:15,color:'#eeeef4'},
  desc: {fontSize:14,color:'#cccdd7'},
  actions: {flexDirection:'row',alignItems:'center',marginTop:6,gap:10},
  watch: {backgroundColor:'#e31640',paddingHorizontal:17,borderRadius:8,minHeight:39},
  section: {paddingBottom:18},row:{flexDirection:'row',gap:12,alignItems:'baseline',paddingLeft:27},
  rowTitle: {fontSize:22,fontWeight:'700',letterSpacing:-.45,color:'#fbfbff'},
  detail: {color:'#b9bac7',fontSize:13},
  cards: {paddingHorizontal:27,gap:10,alignItems:'center'},
  // Keep the same border inset on both cards during a D-pad move. Only paint and scale change.
  card: {justifyContent:'center',alignItems:'center',backgroundColor:'#f7f7fb',padding:11,borderRadius:9,borderWidth:3},
  focus: {transform:[{scale:1.04}],backgroundColor:'#fff',borderColor:'#fd2349'},
  initial: {fontSize:15,fontWeight:'800',color:'#272933',textAlign:'center'},
  logo: {width:'100%',height:'100%'},
  categories: {paddingHorizontal:27,paddingTop:11,gap:8},
});
