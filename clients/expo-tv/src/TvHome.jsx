import React, {memo, useCallback, useEffect, useRef, useState} from 'react';
import {Image, ScrollView, StyleSheet, Text, View, useWindowDimensions} from 'react-native';
import {Icon, TvControl} from './browseControls';
import {channelLabel, countryLabel, groupLabel, itemKey, mediaLabel} from './browseCatalog.mjs';
import {markLibrary} from './timing';
import {clock} from './programGuide.mjs';

const ink = '#090a0e';
const red = '#fa2547';
const logo = require('../assets/flixify_logo.png');
const horizontalShade = require('../assets/browse/spotlight-shade.png');
const verticalShade = require('../assets/player/shade.png');
function HomeButton({title, icon, label, primary, picked, ...props}) {
  return <TvControl label={label || title} {...props} style={[s.button, !!title && s.labeled, primary && s.primary]}
    focusStyle={s.buttonFocus}>
    {focused => <>
      {!!icon && <Icon name={icon} size={17} color={picked ? red : focused ? ink : '#fff'}/>}
      {!!title && <Text style={[s.buttonTitle, focused && s.dark]}>{title}</Text>}
    </>}
  </TvControl>;
}

function Artwork({item, channel}) {
  const [failed, setFailed] = useState(null);
  return item.art && item.art !== failed
    ? <Image accessible={false} source={{uri: item.art}} resizeMode={channel ? 'contain' : 'cover'}
        style={channel ? s.channelImage : StyleSheet.absoluteFill} fadeDuration={0}
        onError={() => setFailed(item.art)} onLoad={() => markLibrary('art')}/>
    : <Text numberOfLines={3} style={[s.artText, channel && s.dark]}>{item.title}</Text>;
}

function Scene({item, program}) {
  const [failed, setFailed] = useState(null);
  const uri = program?.art || item.backdrop;
  const live = item.kind === 'live';
  return <View pointerEvents="none" style={s.scene}>
    {uri && uri !== failed
      ? <Image style={s.backdrop} source={{uri}} accessible={false} resizeMode="cover"
          resizeMethod="resize" onError={() => setFailed(uri)} fadeDuration={125}/>
      : <View style={s.studio}>
          <View style={s.orbit}/>
          <View style={[s.orbit, s.innerOrbit]}/>
          <View style={live ? s.station : s.poster}><Artwork item={item} channel={live}/></View>
        </View>}
    <Image accessible={false} source={horizontalShade} style={[s.sideFade, s.fade]} resizeMode="stretch"/>
    <Image accessible={false} source={verticalShade} style={[s.bottomFade, s.fade]} resizeMode="stretch"/>
    <Image accessible={false} source={verticalShade} style={[s.bottomFade, s.fade, s.edge]} resizeMode="stretch"/>
  </View>;
}

const Row = memo(function Row({title, rows, channel, width, controls, preview, open, more, prefix}) {
  if (!rows.length) return null;
  return <View style={s.row}>
    <Text accessibilityRole="header" style={s.heading} numberOfLines={1}>{title}</Text>
    {/* All home shelves have a small, bounded selection. Keep their targets mounted
        for D-pad return, including a channel beyond the initial viewport. */}
    <ScrollView horizontal showsHorizontalScrollIndicator={false} scrollAnimationEnabled={false}
      removeClippedSubviews={false} contentContainerStyle={s.strip}>
      {rows.map(item => {
        const id = prefix + ':' + itemKey(item);
        const control = controls(id);
        return <TvControl key={id} label={item.title} preferred={control.preferred}
          onLayout={() => markLibrary('row')} focusStyle={s.focused}
          onFocus={() => {control.onFocus(); preview(item);}}
          onPress={() => open(item, false, id)} onLongPress={() => more(item, id)}
          style={[s.tile, {width}]}>
          <View style={[s.surface, channel && s.channel]}><Artwork item={item} channel={channel}/></View>
          {!channel && <Text numberOfLines={1} style={s.caption}>{item.title}</Text>}
        </TvControl>;
      })}
    </ScrollView>
  </View>;
});

export default function TvHome({
  featured, movieShelf, seriesShelf, homeChannels, recentChannels = [], controls, open, details, more,
  favorite, canFavorite, toggleFavorite, search, openCategories, refresh, pending, failed,
  guideFor, requestGuide,
}) {
  const {width, height} = useWindowDimensions();
  const compact = height < 480;
  const [chosen, setChosen] = useState('');
  const pendingArt = useRef(null);
  const nextHero = useRef('');
  // Key-based selection keeps removed items out of the hero after a catalog refresh.
  const hero = [featured, homeChannels, movieShelf.rows, seriesShelf.rows, recentChannels]
    .flat().find(item => itemKey(item) === chosen) || featured[0] || homeChannels[0];
  const current = hero ? featured.findIndex(item => itemKey(item) === itemKey(hero)) : -1;
  const live = hero?.kind === 'live';
  const liked = hero && favorite(hero);
  const program = live ? guideFor?.(hero) : undefined;
  useEffect(() => {
    if (live) return requestGuide?.(hero);
  }, [live, hero, requestGuide]);
  useEffect(() => () => clearTimeout(pendingArt.current), []);
  const preview = useCallback(item => {
    clearTimeout(pendingArt.current);
    nextHero.current = itemKey(item);
    pendingArt.current = setTimeout(() => {
      setChosen(nextHero.current);
      nextHero.current = '';
    }, 150);
  }, []);
  // A quick UP + OK must always address the card the viewer just left.
  function action(id) {
    const control = controls('spotlight:' + id);
    return {...control, onFocus: () => {
      if (nextHero.current) {
        clearTimeout(pendingArt.current);
        setChosen(nextHero.current);
        nextHero.current = '';
      }
      control.onFocus();
    }};
  }
  function select(delta) {
    clearTimeout(pendingArt.current);
    nextHero.current = '';
    const index = current < 0 ? (delta > 0 ? 0 : featured.length - 1) : (current + delta + featured.length) % featured.length;
    setChosen(itemKey(featured[index]));
  }

  const metadata = live
    ? [program?.now ? hero.title : null, channelLabel(hero), countryLabel(hero.country)]
    : hero && [mediaLabel(hero), hero.year, groupLabel(hero.category)];
  const description = live ? (program?.next ? 'Sıradaki  ·  ' + program.next : program?.description) : hero?.description;
  const available = width - 58 - 40;
  const tileWidth = min => Math.floor((available + 5) / Math.max(3, Math.floor(available / min))) - 5;
  const channelWidth = tileWidth(88);
  const posterWidth = tileWidth(106);
  const rowProps = {controls, preview, open, more, prefix: 'home'};
  return <ScrollView style={s.page} contentContainerStyle={s.content} showsVerticalScrollIndicator={false}
    scrollAnimationEnabled={false} removeClippedSubviews={false}>
    <View style={[s.hero, {height: Math.max(compact ? 193 : 238, Math.round(height * .44))}]}>
      {hero && <Scene item={hero} program={program}/>}
      <View style={s.header}>
        <Image accessibilityLabel="Flixify Pro" source={logo} resizeMode="contain" style={s.logo}/>
        <HomeButton label="Katalogda ara" icon="search" {...controls('search')} onPress={search}/>
        <HomeButton title="Kategoriler" icon="categories" {...controls('categories')} onPress={openCategories}/>
        <HomeButton label="İçerikleri yenile" icon="refresh" {...controls('refresh')} onPress={refresh}/>
      </View>
      {hero && <>
        <View style={s.copy}>
          <View style={s.eyebrow}>
            <View style={s.dash}/>
            <Text style={s.overline}>{live ? 'CANLI YAYIN' : current >= 0 ? 'ÖNE ÇIKANLAR' : 'SEÇİLİ İÇERİK'}</Text>
          </View>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65}
            style={[s.title, compact && s.compactTitle]}>{program?.now || hero.title}</Text>
          <Text numberOfLines={1} style={s.metadata}>
            {metadata.filter(Boolean).join('   ·   ')}
            {program?.start && program?.end ? '   ·   ' + clock(program.start) + ' – ' + clock(program.end) : ''}
          </Text>
          {!!description && <Text numberOfLines={compact ? 1 : 2} style={s.summary}>{description}</Text>}
        </View>
        <View style={s.actions}>
          <HomeButton primary title="İzle" icon="play" {...action('play')}
            onPress={() => open(hero, false, 'spotlight:play')}/>
          <HomeButton title="İncele" {...action('details')}
            onPress={() => details(hero, 'spotlight:details')}/>
          <HomeButton label={hero.title + (liked ? ' favorilerden çıkar' : ' favorilere ekle')}
            icon={liked ? 'heartFill' : 'heart'} picked={liked}
            disabled={!canFavorite(hero)} {...action('favorite')} onPress={() => toggleFavorite(hero)}/>
          {featured.length > 1 && <View style={s.carousel}>
            <HomeButton label="Önceki öne çıkan" icon="previous" {...action('previous')} onPress={() => select(-1)}/>
            {featured.map((item, index) => <View key={itemKey(item)} style={[s.dot, index === current && s.activeDot]}/>)}
            <HomeButton label="Sonraki öne çıkan" icon="next" {...action('next')} onPress={() => select(1)}/>
          </View>}
        </View>
      </>}
    </View>
    {(failed || pending || !hero) && <Text accessibilityLiveRegion="polite" style={s.status}>
      {failed ? 'Bazı içerikler alınamadı. Yenilemeyi dene.' : pending ? 'İçerikler yükleniyor…' : 'Gösterilecek içerik bulunamadı.'}
    </Text>}
    <Row title="Canlı TV" rows={homeChannels} channel width={channelWidth} {...rowProps}/>
    <Row {...movieShelf} width={posterWidth} {...rowProps}/>
    <Row {...seriesShelf} width={posterWidth} {...rowProps}/>
    <Row title="Son izlenen kanallar" rows={recentChannels} channel width={channelWidth} {...rowProps} prefix="recent"/>
  </ScrollView>;
}

const s = StyleSheet.create({
  page: {flex: 1, backgroundColor: ink},
  content: {paddingBottom: 28},
  hero: {paddingHorizontal: 22, paddingBottom: 9},
  scene: {position: 'absolute', top: 0, left: 0, right: 0, bottom: -108, overflow: 'hidden'},
  backdrop: {position: 'absolute', right: 0, top: 0, bottom: 0, width: '79%'},
  studio: {position: 'absolute', right: 0, width: '57%', height: '100%', backgroundColor: '#281526', alignItems: 'center', justifyContent: 'center', paddingBottom: 84},
  orbit: {position: 'absolute', width: '115%', aspectRatio: 1, backgroundColor: '#371729', borderWidth: 1, borderColor: '#722439', borderRadius: 999},
  innerOrbit: {width: '85%', backgroundColor: '#541a2c'},
  station: {width: '37%', aspectRatio: 1.7, transform: [{rotate: '-5deg'}], borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center'},
  poster: {height: '80%', aspectRatio: 2 / 3, transform: [{rotate: '5deg'}], borderRadius: 8, backgroundColor: ink, overflow: 'hidden', justifyContent: 'center'},
  fade: {tintColor: ink},
  sideFade: {position: 'absolute', left: 0, top: 0, width: '100%', height: '100%'},
  bottomFade: {width: '100%', position: 'absolute', bottom: 0, left: 0, right: 0, height: '48%'},
  edge: {height: '20%'},
  header: {flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: 12},
  logo: {width: 120, height: 31, marginLeft: -5, marginRight: 'auto'},
  button: {height: 36, minWidth: 36, backgroundColor: 'rgba(32,33,40,0.87)', justifyContent: 'center', alignItems: 'center', flexDirection: 'row', gap: 7, borderRadius: 9},
  labeled: {paddingHorizontal: 15},
  primary: {backgroundColor: '#e9183e', paddingHorizontal: 23},
  buttonTitle: {color: '#fff', fontSize: 14, fontWeight: '700'},
  buttonFocus: {backgroundColor: '#fff', borderColor: '#fff'},
  copy: {flex: 1, width: '53%', justifyContent: 'center'},
  eyebrow: {flexDirection: 'row', alignItems: 'center', gap: 8},
  dash: {height: 2, width: 20, backgroundColor: red},
  overline: {color: '#fff', fontWeight: '700', fontSize: 11, letterSpacing: 1.9},
  title: {color: '#fff', fontSize: 41, lineHeight: 50, letterSpacing: -1, fontWeight: '800'},
  compactTitle: {fontSize: 31, lineHeight: 38},
  metadata: {fontWeight: '600', fontSize: 13, color: '#f3f1f3', marginTop: 2},
  summary: {fontSize: 14, lineHeight: 18, color: '#dddce1', marginTop: 5},
  actions: {flexDirection: 'row', alignItems: 'center', gap: 8},
  carousel: {marginLeft: 'auto', gap: 6, alignItems: 'center', flexDirection: 'row'},
  dot: {width: 5, height: 5, borderRadius: 3, backgroundColor: '#ffffff8c'},
  activeDot: {width: 18, backgroundColor: red},
  row: {marginTop: 9},
  heading: {marginHorizontal: 22, fontWeight: '700', fontSize: 19, color: '#fff', letterSpacing: -0.3},
  strip: {paddingHorizontal: 17, paddingVertical: 3, gap: 5},
  tile: {padding: 2, borderRadius: 10},
  focused: {borderColor: '#fff', backgroundColor: red},
  surface: {width: '100%', aspectRatio: 2 / 3, borderRadius: 6, overflow: 'hidden', backgroundColor: '#21232c', alignItems: 'center', justifyContent: 'center'},
  channel: {aspectRatio: 1.52, backgroundColor: '#fafafa'},
  channelImage: {width: '82%', height: '80%'},
  artText: {fontSize: 13, fontWeight: '700', color: '#fff', textAlign: 'center', paddingHorizontal: 4},
  dark: {color: ink},
  caption: {paddingTop: 4, paddingBottom: 2, color: '#f3f3f5', fontWeight: '600', fontSize: 13},
  status: {marginHorizontal: 22, color: '#cdccd2', fontSize: 14},
});
