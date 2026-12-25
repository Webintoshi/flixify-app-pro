import React, {memo, useState} from 'react';
import {FlatList, Image, StyleSheet, Text, TVFocusGuideView, View} from 'react-native';
import {Action, Icon, TvControl, colors} from './browseControls';
import {channelLabel, countryLabel, formatCount, groupLabel, itemKey, mediaLabel} from './browseCatalog.mjs';
import {markLibrary} from './timing';

export const destinations = {
  home: ['Ana Sayfa', 'home'], live: ['Canlı TV', 'live'], movie: ['Filmler', 'movie'],
  series: ['Diziler', 'series'], favorites: ['Favoriler', 'heart'], account: ['Hesabım', 'account'],
};

export function Rail({screen, width, compact, packageTitle, navigate, search, controls, initial}) {
  const link = (id, subtitle) => {
    const [title, icon] = destinations[id];
    const control = controls('rail:' + id);
    return <Action key={id} variant="rail" title={title} icon={icon} subtitle={subtitle} selected={screen === id}
      {...control} preferred={initial && id === 'home' || control.preferred}
      style={compact && styles.compactLink} onPress={() => navigate(id)}/>;
  };
  return <TVFocusGuideView autoFocus style={[styles.rail, compact && styles.compactRail, {width}]}>
    <Image accessibilityLabel="Flixify Pro" source={require('../assets/flixify_logo.png')} resizeMode="contain"
      style={[styles.logo, compact && styles.compactLogo]}/>
    <Action title="Ara" icon="search" variant="field" style={[styles.railSearch, compact && styles.compactSearch]}
      {...controls('rail:search')} onPress={search}/>
    <View style={styles.railLinks}>{['home', 'live', 'movie', 'series'].map(id => link(id))}</View>
    <View style={styles.divider}/>
    {link('favorites')}
    <View style={styles.railBottom}>
      <View style={styles.divider}/>
      {link('account', packageTitle)}
    </View>
  </TVFocusGuideView>;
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

export function Spotlight({items, index, select, open, details, favorite, canFavorite, toggleFavorite, controls}) {
  if (!items.length) return null;
  const shown = index % items.length;
  const hero = items[shown];
  const metadata = [mediaLabel(hero), hero.year, groupLabel(hero.category)].filter(Boolean).join('  ·  ');
  return <View style={styles.spotlight}>
    <MediaImage uri={hero.backdrop || hero.art} style={hero.backdrop ? StyleSheet.absoluteFill : styles.spotlightPoster}/>
    <Image source={require('../assets/browse/spotlight-shade.png')} accessible={false} resizeMode="stretch" style={StyleSheet.absoluteFill}/>
    <View style={styles.spotlightBody}>
      <Text numberOfLines={1} style={styles.spotlightMeta}>{metadata}</Text>
      <Text numberOfLines={2} style={styles.spotlightTitle}>{hero.title}</Text>
      {!!hero.description && <Text numberOfLines={2} style={styles.spotlightCopy}>{hero.description}</Text>}
      <View style={styles.spotlightActions}>
        <Action title="İzle" icon="play" variant="primary" {...controls('spotlight:play')}
          onPress={() => open(hero, false, 'spotlight:play')}/>
        <Action title="İncele" variant="quiet" {...controls('spotlight:details')}
          onPress={() => details(hero, 'spotlight:details')}/>
        <FavoriteButton item={hero} favorite={favorite(hero)} disabled={!canFavorite(hero)} {...controls('spotlight:favorite')}
          onPress={() => toggleFavorite(hero)}/>
      </View>
    </View>
    {items.length > 1 && <View style={styles.carousel}>
      <Action label="Önceki öne çıkan" icon="previous" variant="quiet" style={styles.iconButton} {...controls('spotlight:previous')}
        onPress={() => select((shown + items.length - 1) % items.length)}/>
      <Text style={styles.carouselCount}>{shown + 1} / {items.length}</Text>
      <Action label="Sonraki öne çıkan" icon="next" variant="quiet" style={styles.iconButton} {...controls('spotlight:next')}
        onPress={() => select((shown + 1) % items.length)}/>
    </View>}
  </View>;
}

export function PosterTile({item, width, open, more, controls, prefix}) {
  const live = item.kind === 'live';
  const key = prefix + ':' + itemKey(item);
  return <View style={{width}} onLayout={() => markLibrary('row')}>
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

export function Shelf({title, rows, width, renderItem}) {
  if (!rows.length) return null;
  return <View style={styles.shelf}>
    <Text accessibilityRole="header" style={styles.shelfTitle}>{title}</Text>
    <FlatList horizontal data={rows} keyExtractor={itemKey} renderItem={({item}) => renderItem(item, width)}
      scrollAnimationEnabled={false} removeClippedSubviews={false}
      windowSize={5} initialNumToRender={8} showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.horizontalList}/>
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
  rail: {backgroundColor: colors.rail, borderRightWidth: 1, borderColor: colors.border, paddingHorizontal: 12, paddingTop: 25, paddingBottom: 15, gap: 6},
  logo: {width: '100%', height: 40, marginBottom: 11},
  railSearch: {marginBottom: 9, minHeight: 41},
  railLinks: {gap: 3},
  divider: {height: 1, marginHorizontal: 4, marginVertical: 7, backgroundColor: colors.border},
  railBottom: {marginTop: 'auto', gap: 2},
  compactRail: {paddingTop: 10, paddingBottom: 8, gap: 3},
  compactLogo: {height: 30, marginBottom: 3},
  compactSearch: {minHeight: 34, marginBottom: 4},
  compactLink: {minHeight: 35},
  header: {flexDirection: 'row', minHeight: 51, alignItems: 'center', justifyContent: 'space-between', gap: 12},
  heading: {minWidth: 110, flexShrink: 1},
  title: {fontSize: 33, fontWeight: '700', letterSpacing: -0.75, color: colors.text},
  count: {fontSize: 14, marginTop: 2, color: colors.muted, fontVariant: ['tabular-nums']},
  headerActions: {flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', flexShrink: 1, gap: 7},
  search: {width: 224, minWidth: 135, flexShrink: 1},
  selector: {maxWidth: 161, flexShrink: 1},
  iconButton: {minWidth: 36, paddingHorizontal: 6, justifyContent: 'center'},
  status: {fontSize: 15, color: colors.muted, paddingVertical: 5},
  spotlight: {position: 'relative', minHeight: 212, backgroundColor: '#191516', borderRadius: 13, overflow: 'hidden', justifyContent: 'center'},
  spotlightPoster: {position: 'absolute', right: 0, width: '52%', top: 0, bottom: 0},
  spotlightBody: {padding: 20, width: '68%', gap: 8},
  spotlightMeta: {color: '#d3c5c8', fontSize: 13, fontWeight: '600'},
  spotlightTitle: {color: colors.text, fontFamily: 'serif', fontSize: 38, fontWeight: '700', lineHeight: 42, letterSpacing: -0.7},
  spotlightCopy: {color: '#e9dfe2', fontSize: 15, lineHeight: 21},
  spotlightActions: {flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 6},
  carousel: {position: 'absolute', right: 13, bottom: 13, flexDirection: 'row', backgroundColor: 'rgba(15,13,15,0.83)', borderRadius: 20, alignItems: 'center'},
  carouselCount: {color: colors.text, fontSize: 13, fontWeight: '600'},
  shelf: {gap: 7},
  shelfTitle: {color: colors.text, fontWeight: '700', fontSize: 23, letterSpacing: -0.35},
  horizontalList: {gap: 8},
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
