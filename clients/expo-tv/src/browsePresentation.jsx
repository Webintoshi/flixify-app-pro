import React, {memo, useState} from 'react';
import {Image, StyleSheet, Text, TVFocusGuideView, View} from 'react-native';
import {Action, Icon, TvControl, colors} from './browseControls';
import {channelLabel, countryLabel, formatCount, itemKey, mediaLabel} from './browseCatalog.mjs';
import {markLibrary} from './timing';

export const destinations = {
  home: ['Ana Sayfa', 'home'], live: ['Canlı TV', 'live'], movie: ['Filmler', 'movie'],
  series: ['Diziler', 'series'], favorites: ['Favoriler', 'heart'], account: ['Hesabım', 'account'],
};

export function Rail({kinds, screen, compact, packageTitle, navigate, search, controls, initial, expanded}) {
  function link(id, title, icon, subtitle) {
    const control = controls('rail:' + id);
    return <TvControl key={id} label={title} selected={screen === id} {...control}
      preferred={(initial && id === 'home') || control.preferred}
      onPress={id === 'search' ? search : () => navigate(id)}
      style={[styles.navItem, compact && styles.shortItem]} focusStyle={styles.navFocus}>
      {focused => <>
        {screen === id && <View style={styles.navMark}/>}
        <Icon name={icon} size={20} color={screen === id ? '#ff3456' : focused ? '#fff' : '#babcc7'}/>
        {expanded && <View style={styles.navLabel}>
          <Text numberOfLines={1} style={[styles.navText, (focused || screen === id) && styles.navBright]}>{title}</Text>
          {!!subtitle && <Text numberOfLines={1} style={styles.navMeta}>{subtitle}</Text>}
        </View>}
      </>}
    </TvControl>;
  }
  return <View style={styles.railSlot}>
    <TVFocusGuideView autoFocus trapFocusLeft style={[styles.rail, expanded && styles.expanded]}>
      {link('search', 'Ara', 'search')}
      {Object.entries(destinations).filter(([id]) => ['home', 'favorites', 'account'].includes(id) || kinds.includes(id)).map(([id, [title, icon]]) => link(id, title, icon, id === 'account' ? packageTitle : null))}
    </TVFocusGuideView>
  </View>;
}

export function BrowseHeader({screen, count, query, prompt, category, country, search, openCategories, openCountries, refresh, controls}) {
  return <View style={styles.header}>
    <View style={styles.heading}>
      <Text accessibilityRole="header" numberOfLines={1} style={styles.title}>{destinations[screen][0]}</Text>
      {count != null && <Text accessibilityLiveRegion="polite" style={styles.count}>
        {formatCount(count)} {query ? 'sonuç' : screen === 'live' ? 'kanal' : 'içerik'}
      </Text>}
    </View>
    {screen !== 'account' && <View style={styles.headerActions}>
      <Action title={query || prompt} label={prompt} icon="search" variant="field" style={styles.search} {...controls('search')} onPress={search}/>
      {screen === 'live' ? <Action title={country || 'Ülkeler'} label="Ülkeler" icon="globe" endIcon="down" accent
        variant="quiet" style={styles.selector} {...controls('countries')} onPress={openCountries}/>
        : openCategories && <Action title={category || 'Kategoriler'} label="Kategoriler" icon="categories"
          style={styles.selector} {...controls('categories')} onPress={openCategories}/>}
      <Action label="İçerikleri yenile" icon="refresh" variant="quiet" style={styles.iconButton} {...controls('refresh')} onPress={refresh}/>
    </View>}
  </View>;
}

export function Status({children}) {
  return <Text accessibilityLiveRegion="polite" style={styles.status}>{children}</Text>;
}

const MediaImage = memo(function MediaImage({uri, fallback, contain = false, style}) {
  const [broken, setBroken] = useState('');
  return <View style={style}>
    {uri && uri !== broken
      ? <Image accessible={false} importantForAccessibility="no" source={{uri}} style={StyleSheet.absoluteFill}
          resizeMode={contain ? 'contain' : 'cover'} fadeDuration={0} onLoad={() => markLibrary('art')} onError={() => setBroken(uri)}/>
      : fallback && <Icon name={fallback} size={28} color={colors.muted}/>}
  </View>;
});

function FavoriteButton({item, favorite, small, ...props}) {
  return <Action label={item.title + (favorite ? ' favorilerden çıkar' : ' favorilere ekle')}
    icon={favorite ? 'heartFill' : 'heart'} accent={favorite}
    variant={small ? 'quiet' : 'round'} style={styles.iconButton} selected={favorite} {...props}/>;
}

export function PosterTile({item, width, open, more, controls, prefix}) {
  const live = item.kind === 'live';
  const key = prefix + ':' + itemKey(item);
  return <View style={{width}} onLayout={() => { markLibrary('row'); if (item.kind === 'movie') markLibrary('moviePage'); }}>
    <TvControl label={item.title} style={focused => [styles.poster, focused && styles.posterFocused]} {...controls(key)}
      onPress={() => open(item, false, key)} onLongPress={() => more(item, key)}>
      <MediaImage uri={item.art} fallback={item.kind} contain={live} style={live ? channelCardImage : styles.posterImage}/>
      <Text numberOfLines={2} style={styles.posterTitle}>{item.title}</Text>
    </TvControl>
    <View style={styles.posterFooter}>
      <Text numberOfLines={1} style={styles.posterMeta}>{[mediaLabel(item), item.year].filter(Boolean).join(' · ')}</Text>
      <Action label={item.title + ' seçenekleri'} icon="more" variant="quiet" accent style={styles.more} {...controls(key + ':more')}
        onPress={() => more(item, key + ':more')}/>
    </View>
  </View>;
}

export function ChannelRow({item, width, open, more, favorite, canFavorite, toggleFavorite, controls, prefix}) {
  const key = prefix + ':' + itemKey(item);
  return <View style={[styles.channelRow, {width}]} onLayout={() => markLibrary('row')}>
    <TvControl label={item.title} style={focused => [styles.channelButton, focused && styles.posterFocused]} {...controls(key)}
      onPress={() => open(item, false, key)} onLongPress={() => more(item, key)}>
      <MediaImage uri={item.art} fallback="live" contain style={styles.channelLogo}/>
      <View style={styles.channelCopy}>
        <Text numberOfLines={1} style={styles.channelTitle}>{item.title}</Text>
        <Text numberOfLines={1} style={styles.posterMeta}>{channelLabel(item)} · {countryLabel(item.country)}</Text>
      </View>
    </TvControl>
    <FavoriteButton item={item} small favorite={favorite(item)} disabled={!canFavorite(item)} {...controls(key + ':favorite')}
      onPress={() => toggleFavorite(item)}/>
  </View>;
}

export function Pager({page, pages, select, jump, controls}) {
  if (pages < 2) return null;
  return <View style={styles.pager}>
    <Text accessibilityLiveRegion="polite" style={styles.pageText}>Sayfa {formatCount(page)} / {formatCount(pages)}</Text>
    <View style={styles.pageActions}>
      <Action title="Sayfaya git" {...controls('jump')} onPress={jump}/>
      <Action title="Önceki" icon="previous" variant="quiet" accent disabled={page <= 1} {...controls('previous-page')}
        onPress={() => select(page - 1)}/>
      <Action title="Sonraki" icon="next" variant="quiet" accent disabled={page >= pages} {...controls('next-page')}
        onPress={() => select(page + 1)}/>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  railSlot: {width:58,zIndex:5},
  rail: {position:'absolute',left:0,top:0,bottom:0,width:58,justifyContent:'center',paddingHorizontal:7,gap:7,backgroundColor:'#090a0e'},
  expanded: {width:198,backgroundColor:'#0d0e14fa',borderRightWidth:1,borderColor:'#ffffff15'},
  navItem: {height:46,flexDirection:'row',alignItems:'center',paddingHorizontal:10,gap:13,borderRadius:10},
  shortItem: {height:36},
  navFocus: {backgroundColor:'#282931',borderColor:'#ffffffb8'},
  navMark: {position:'absolute',left:0,width:3,height:18,backgroundColor:'#fa2547',borderRadius:3},
  navLabel: {flex:1},
  navText: {color:'#c7c9d2',fontSize:16,fontWeight:'600'},
  navBright: {color:'white'},
  navMeta: {color:'#bbbec9',fontSize:11,marginTop:2},
  header: {flexDirection: 'row', minHeight: 51, alignItems: 'center', justifyContent: 'space-between', gap: 12},
  heading: {minWidth: 110, flexShrink: 1},
  title: {fontSize: 33, fontWeight: '700', letterSpacing: -0.75, color: colors.text},
  count: {fontSize: 14, marginTop: 2, color: colors.muted, fontVariant: ['tabular-nums']},
  headerActions: {flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', flexShrink: 1, gap: 7},
  search: {width: 224, minWidth: 135, flexShrink: 1},
  selector: {maxWidth: 161, flexShrink: 1},
  iconButton: {minWidth: 36, paddingHorizontal: 6, justifyContent: 'center'},
  status: {fontSize: 15, color: colors.muted, paddingVertical: 5},
  poster: {gap: 5, padding: 2, borderRadius: 9},
  posterFocused: {backgroundColor: colors.selected},
  posterImage: {aspectRatio: 2 / 3, borderRadius: 6, backgroundColor: colors.panel, overflow: 'hidden', alignItems: 'center', justifyContent: 'center'},
  channelCardImage: {aspectRatio: 16 / 9},
  posterTitle: {fontSize: 14, fontWeight: '700', lineHeight: 17, color: colors.text, minHeight: 34},
  posterFooter: {paddingLeft: 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'},
  posterMeta: {color: colors.muted, fontSize: 12, flexShrink: 1},
  more: {minHeight: 26, minWidth: 32, paddingHorizontal: 4, justifyContent: 'center'},
  channelRow: {minHeight: 60, borderBottomWidth: 1, borderBottomColor: colors.border, flexDirection: 'row', alignItems: 'center', gap: 2},
  channelButton: {flex: 1, flexDirection: 'row', alignItems: 'center', minHeight: 54, paddingHorizontal: 3, gap: 8},
  channelLogo: {width: 47, height: 35, borderRadius: 6, backgroundColor: '#f6f2f4', overflow: 'hidden', alignItems: 'center', justifyContent: 'center'},
  channelCopy: {flex: 1, gap: 3},
  channelTitle: {color: colors.text, fontSize: 15, fontWeight: '700'},
  pager: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8},
  pageText: {fontSize: 14, color: colors.text, fontWeight: '600'},
  pageActions: {flexDirection: 'row', gap: 4},
});

const channelCardImage = [styles.posterImage, styles.channelCardImage];
