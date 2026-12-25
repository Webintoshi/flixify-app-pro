import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Alert, BackHandler, FlatList, Image, ScrollView, StyleSheet, TVFocusGuideView, View, useWindowDimensions} from 'react-native';
import {requireOptionalNativeModule} from 'expo';
import {episodes, media} from './catalog.mjs';
import {
  browseKinds, catalogChoices, countryLabel, groupLabel, itemKey, liveFilters, matchesCategory,
  queryMatcher, matchingFavoriteIds, pageForIndex, shelf, slicePage, spotlights,
} from './browseCatalog.mjs';
import {Action, ChoiceDialog, EntryDialog, ItemDialog, colors} from './browseControls';
import {BrowseHeader, ChannelRow, Pager, PosterTile, Rail, Shelf, Spotlight, Status, destinations} from './browsePresentation';
import useBrowseCatalog from './useBrowseCatalog';
import useFavorites from './useFavorites';
import {Title, Copy, Button} from './ui';
import {beginPlayback} from './timing';
import Player, {initialPlayerOptions} from './Player';
import Account from './Account';

const empty = [];
const previews = ['preview:movie', 'preview:series', 'live'];
const prompts = {
  home: 'Katalogda ara', live: 'Bu kategoride kanal ara', movie: 'Filmlerde ara',
  series: 'Dizilerde ara', favorites: 'Favorilerde ara',
};

function useNavigationSound() {
  const cue = useRef(null);
  useEffect(() => {
    try {
      cue.current = requireOptionalNativeModule('FlixifyNavigationSound');
      cue.current?.prepare().catch(() => {});
    } catch {
      cue.current = null;
    }
    const timer = setTimeout(() => {
      try { requireOptionalNativeModule('FlixifyVlc')?.warmUp().catch(() => {}); } catch {}
    }, 150);
    return () => {
      clearTimeout(timer);
      cue.current?.stop().catch(() => {});
    };
  }, []);
  return cue;
}

const episodeHeight = 50;
const episodeLayout = (_, index) => ({index, length: episodeHeight, offset: index * episodeHeight});

function EpisodeList({parts, lastId, start, back}) {
  const [target, setTarget] = useState(() => Math.max(0, parts.findIndex(item => item.id === lastId)));
  const initialIndex = useRef(Math.max(0, target - 1));
  const [height, setHeight] = useState();
  // On TV, VirtualizedList wraps its ScrollView in a focus guide. Give the
  // scroll view the remaining measured space instead of flex inside that guide.
  return <View style={styles.detailScroll} onLayout={event => setHeight(event.nativeEvent.layout.height)}>
    <FlatList data={parts} style={{height}} keyExtractor={item => item.id}
      initialNumToRender={8} maxToRenderPerBatch={6} windowSize={5} removeClippedSubviews={false}
      initialScrollIndex={initialIndex.current || undefined} getItemLayout={episodeLayout}
      scrollAnimationEnabled={false} extraData={target}
      renderItem={({item, index}) => <View style={styles.episode}>
        <Button preferred={target === index} onFocus={() => setTarget(null)} onPress={() => start(item)}>{item.title}</Button>
      </View>}
      ListFooterComponent={<Button onPress={back}>Geri</Button>}/>
  </View>;
}

export default function Browse({source, logout, recheck, loadAccount, requestFavorites}) {
  const {width, height} = useWindowDimensions();
  const railWidth = width >= 850 ? 173 : 151;
  const gutter = width >= 850 ? 22 : 15;
  const availableWidth = width - railWidth - gutter * 2;
  const posterColumns = Math.max(3, Math.min(7, Math.floor((availableWidth + 9) / 109)));
  const [screen, setScreen] = useState('home');
  const [category, setCategory] = useState('');
  const [country, setCountry] = useState('');
  const [channelCategory, setChannelCategory] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [featuredIndex, setFeaturedIndex] = useState(0);
  const [revision, reload] = useState(0);
  const [packageTitle, setPackageTitle] = useState('');
  const [dialog, setDialog] = useState(null);
  const [detail, setDetail] = useState(null);
  const [playing, setPlaying] = useState(null);
  const [playerOptions, setPlayerOptions] = useState(initialPlayerOptions);
  const [parts, setParts] = useState([]);
  const [summary, setSummary] = useState(null);
  const [detailError, setDetailError] = useState('');
  const [restore, setRestore] = useState(null);
  const returnTo = useRef(null);
  const lastEpisode = useRef(null);
  const initialFocus = useRef(true);
  const cue = useNavigationSound();
  const favorites = useFavorites(source, requestFavorites);

  useEffect(() => {
    const controller = new AbortController();
    loadAccount(controller.signal).then(user => {
      if (!controller.signal.aborted) setPackageTitle(user.activePackage?.title || '');
    }).catch(() => {});
    return () => controller.abort();
  }, [source.accountId, loadAccount]);

  const home = screen === 'home';
  const live = screen === 'live';
  const vod = screen === 'movie' || screen === 'series';
  const saved = screen === 'favorites';
  const account = screen === 'account';
  const showHome = home && !category && !query;
  const libraryKinds = new Set([...favorites.keys].map(key => key.split(':')[0]));
  const baseKinds = home ? (category ? [category.split(':')[0]] : browseKinds)
    : saved ? browseKinds.filter(kind => libraryKinds.has(kind)) : account ? empty : [screen];
  const menuKinds = home ? browseKinds : [screen];
  const required = new Set(showHome ? previews : baseKinds);
  if (dialog?.type === 'categories') for (const kind of menuKinds) required.add(kind);
  if (dialog?.type === 'search' && (dialog.global || showHome)) {
    for (const kind of browseKinds) required.add(kind);
  }
  const {read: catalog, values} = useBrowseCatalog(source, revision, [...required].join(','));

  useEffect(() => {
    let active = true;
    setParts([]);
    setSummary(null);
    setDetailError('');
    if (!detail || detail.kind === 'live') return;
    const readSummary = raw => {
      const info = raw?.info;
      const plot = typeof info?.plot === 'string' ? info.plot.trim() : '';
      const tags = [info?.genre, info?.duration].filter(value => typeof value === 'string' && value.trim());
      return {key: itemKey(detail), plot, tags};
    };
    if (detail.kind === 'series') {
      async function loadEpisodes() {
        let reason = 'Bölüm bulunamadı.';
        for (const id of [detail.id, ...(detail.aliases || [])]) {
          if (!active) return;
          try {
            const raw = await catalog.cached('series-info:' + id, () => catalog.request('get_series_info', {series_id: id}));
            if (!active) return;
            const list = episodes(source, detail, raw);
            if (!list.length) continue;
            setSummary(readSummary(raw));
            setParts(list);
            return;
          } catch (error) {
            reason = error.message;
          }
        }
        if (active) setDetailError(reason);
      }
      void loadEpisodes();
    } else {
      catalog.cached('movie-info:' + detail.id, () => catalog.request('get_vod_info', {vod_id: detail.id})).then(raw => {
        if (active) setSummary(readSummary(raw));
      }).catch(() => {});
    }
    return () => { active = false; };
  }, [detail, catalog, source]);

  const channels = values.live?.rows ?? empty;
  const liveView = useMemo(() => liveFilters(channels, country, channelCategory), [channels, country, channelCategory]);
  const baseKey = baseKinds.join(',');
  const rows = useMemo(() => {
    if (showHome || account) return empty;
    const usePreview = home && query && !category;
    const candidates = live ? liveView.rows : baseKey.split(',').filter(Boolean).flatMap(kind =>
      values[kind]?.rows ?? (usePreview ? values['preview:' + kind]?.rows : null) ?? empty
    );
    const matchesQuery = queryMatcher(query);
    return candidates.filter(item =>
      matchesCategory(item, category) && matchesQuery(item) &&
      (!saved || matchingFavoriteIds(favorites.keys, item).length > 0)
    );
  }, [showHome, home, account, live, liveView.rows, baseKey, values, category, query, saved, favorites.keys]);
  const pageView = useMemo(() => slicePage(rows, page), [rows, page]);
  const categoryScope = menuKinds.join(',');
  const choices = useMemo(() => home || vod
    ? catalogChoices(values, categoryScope.split(',')) : empty, [home, vod, values, categoryScope]);
  const categoryTitle = category ? choices.find(entry => entry.id === category)?.title : undefined;
  const currentReady = baseKinds.some(kind => values[kind]?.rows) || saved && favorites.ready && !baseKinds.length;
  const pending = baseKinds.some(kind => !values[kind]) || saved && favorites.loading;
  const catalogErrors = baseKinds.filter(kind => values[kind]?.error);
  const categoryPending = menuKinds.some(kind => !values[kind]);
  const categoryFailure = menuKinds.some(kind => values[kind]?.error);

  const movieShelf = useMemo(() => shelf('movie', values['preview:movie']?.rows ?? values.movie?.rows ?? empty), [values]);
  const seriesShelf = useMemo(() => shelf('series', values['preview:series']?.rows ?? values.series?.rows ?? empty), [values]);
  const homeChannels = useMemo(() => channels.slice(0, 14), [channels]);
  const featured = useMemo(() => spotlights(movieShelf.rows, seriesShelf.rows), [movieShelf, seriesShelf]);
  const channelGrid = live || rows.length > 0 && rows.every(item => item.kind === 'live');
  const columns = channelGrid ? (availableWidth >= 630 ? 3 : 2) : posterColumns;
  const gap = channelGrid ? 12 : 9;
  const cellWidth = Math.floor((availableWidth - gap * (columns - 1)) / columns);
  const shelfWidth = Math.floor((availableWidth - 9 * (posterColumns - 1)) / posterColumns);
  const prefix = showHome ? 'home' : screen;
  const channelRows = useMemo(() => showHome ? homeChannels : rows.filter(item => item.kind === 'live'), [showHome, homeChannels, rows]);
  const channelIndex = playing?.live ? channelRows.findIndex(item => item.id === playing.id) : -1;
  const playingEpisodes = playing?.kind === 'episode' ? parts : empty;
  const episodeIndex = playingEpisodes.findIndex(item => item.id === playing?.id);
  const nextEpisode = episodeIndex >= 0 ? playingEpisodes[episodeIndex + 1] : undefined;
  const focusedDetail = detail && summary?.key === itemKey(detail) ? summary : null;

  function focus(id) {
    initialFocus.current = false;
    if (restore === id) setRestore(null);
    cue.current?.focus(id).catch(() => {});
  }
  const controls = id => ({onFocus: () => focus(id), preferred: restore === id});
  const isFavorite = item => matchingFavoriteIds(favorites.keys, item).length > 0;
  const canFavorite = () => favorites.ready;

  function navigate(next) {
    if (next === screen && !query && !category) return;
    setScreen(next);
    setQuery('');
    setCategory('');
    setPage(1);
    setRestore('rail:' + next);
    if (next === 'favorites') favorites.reload();
  }

  function closeDialog() {
    setDialog(null);
    setRestore(dialog.origin);
  }

  function back() {
    if (playing) {
      setPlaying(null);
      if (!detail) setRestore(returnTo.current);
      return true;
    }
    if (detail) {
      setDetail(null);
      setRestore(returnTo.current);
      return true;
    }
    if (!home || query || category) {
      navigate('home');
      return true;
    }
    return false;
  }
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', back);
    return () => listener.remove();
  }, [playing, detail, screen, query, category]);

  function start(item, channelChange = false) {
    try {
      const uri = media(source, item);
      const measurementId = beginPlayback(item.kind, channelChange);
      cue.current?.stop().catch(() => {});
      if (item.kind === 'episode') lastEpisode.current = item.id;
      setPlaying({
        uri, id: item.id, title: item.title, kind: item.kind, live: item.kind === 'live',
        audioOnly: item.liveCategory === 'radio', expiresAt: Date.parse(source.expiresAt), measurementId,
      });
    } catch (error) {
      if (detail) setDetailError(error.message);
      else Alert.alert('Yayın açılamadı', error.message);
    }
  }
  function open(item, inspect, origin) {
    setDialog(null);
    setRestore(null);
    returnTo.current = origin;
    if (inspect || item.kind === 'series') {
      lastEpisode.current = null;
      setDetail(item);
    } else {
      start(item);
    }
  }
  function changeChannel(index) {
    const item = channelRows[index];
    if (!item) return;
    if (!showHome) setPage(pageForIndex(rows.indexOf(item)));
    if (detail) setDetail(null);
    returnTo.current = prefix + ':' + itemKey(item);
    start(item, true);
  }
  function refresh() {
    reload(value => value + 1);
    if (saved || favorites.error) favorites.reload();
  }
  function chooseCategory(entry) {
    setCategory(entry.id);
    setPage(1);
    closeDialog();
  }
  function chooseCountry(entry) {
    setCountry(entry.id);
    setPage(1);
    closeDialog();
  }
  function commitSearch(text) {
    if (dialog.global) {
      setScreen('home');
      setCategory('');
    }
    setQuery(text);
    setPage(1);
    closeDialog();
  }

  const tileActions = {
    open, controls, prefix, more: (item, origin) => setDialog({type: 'item', item, origin}),
  };
  const favoriteActions = {favorite: isFavorite, canFavorite, toggleFavorite: favorites.toggle};
  const spotlightActions = {...favoriteActions, controls, open, details: (item, origin) => open(item, true, origin)};
  const count = showHome || account || (!home && !currentReady) ? undefined
    : live && !query ? channels.length : rows.length;
  const prompt = category ? 'Bu kategoride ara' : prompts[screen];
  const listId = [screen, columns, category, live ? country : '', live ? liveView.selected : '', query, pageView.page].join('|');
  const pager = <Pager {...pageView} select={setPage} controls={controls} jump={() => setDialog({type: 'page', origin: 'jump'})}/>;
  const showArchive = !showHome && !account;
  const categoryRows = categoryPending || categoryFailure ? choices.filter(entry => entry.id) : choices;

  return <View style={styles.app}>
    <View style={[styles.shell, (detail || playing) && styles.hidden]}>
      <Rail screen={screen} width={railWidth} compact={height < 470} packageTitle={packageTitle} controls={controls} initial={initialFocus.current}
        navigate={navigate} search={() => setDialog({type: 'search', global: true, origin: 'rail:search'})}/>
      <TVFocusGuideView autoFocus style={[styles.main, {paddingHorizontal: gutter}]}>
        <BrowseHeader screen={screen} count={count} query={query} prompt={prompt} category={categoryTitle}
          country={country ? countryLabel(country) : null} controls={controls} refresh={refresh}
          search={() => setDialog({type: 'search', origin: 'search'})}
          openCategories={home || vod ? () => setDialog({type: 'categories', origin: 'categories'}) : undefined}
          openCountries={() => setDialog({type: 'countries', origin: 'countries'})}/>
        {favorites.writeError && !dialog && <Status>{favorites.writeError}</Status>}
        {showHome && <ScrollView scrollAnimationEnabled={false} showsVerticalScrollIndicator={false} contentContainerStyle={styles.home}>
          <Spotlight items={featured} index={featuredIndex} select={setFeaturedIndex} {...spotlightActions}/>
          {[movieShelf, seriesShelf, {title: 'Canlı TV', rows: homeChannels}].map((section, index) =>
            <Shelf key={index} {...section} width={shelfWidth}
              renderItem={(item, cardWidth) => <PosterTile item={item} width={cardWidth} {...tileActions}/>}/>
          )}
          {previews.some(key => !values[key]) && <Status>İçerikler yükleniyor…</Status>}
          {previews.some(key => values[key]?.error) && <Status>Bazı içerikler alınamadı. Yenilemeyi dene.</Status>}
          {previews.every(key => values[key]?.rows?.length === 0) && <Status>Gösterilecek içerik bulunamadı.</Status>}
        </ScrollView>}
        {account && <Account load={loadAccount} logout={logout}/>}
        {showArchive && <>
          {live && !!liveView.pills.length && <View style={styles.pills}>
            <ScrollView horizontal scrollAnimationEnabled={false} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pillList}>
              {liveView.pills.map(entry => <Action key={entry.id} title={entry.title} count={entry.count} variant="pill"
                selected={entry.id === liveView.selected} {...controls('live-pill:' + entry.id)} onPress={() => {
                  setChannelCategory(entry.id);
                  setPage(1);
                }}/>)}
            </ScrollView>
          </View>}
          {pending && <Status>{query ? 'Katalog aranıyor…' : 'İçerikler yükleniyor…'}</Status>}
          {!!catalogErrors.length && <Status>{catalogErrors.map(kind => destinations[kind][0]).join(', ')} yüklenemedi.</Status>}
          {catalogErrors.length > 0 && !currentReady && <Button onPress={recheck}>Hattı doğrula</Button>}
          {saved && favorites.error && <Status>Favoriler alınamadı. Yenilemeyi dene.</Status>}
          {currentReady && !pending && !rows.length && <Status>
            {saved && !query && !favorites.keys.size ? 'Favori listen henüz boş.' : 'Sonuç bulunamadı.'}
          </Status>}
          {pager}
          {!!pageView.rows.length && <FlatList key={listId} numColumns={columns} data={pageView.rows}
            keyExtractor={itemKey} initialNumToRender={columns * 3} windowSize={5} extraData={restore}
            scrollAnimationEnabled={false} removeClippedSubviews={false}
            contentContainerStyle={styles.grid} columnWrapperStyle={{gap}} showsVerticalScrollIndicator={false}
            renderItem={({item}) => channelGrid
              ? <ChannelRow item={item} width={cellWidth} {...tileActions} {...favoriteActions}/>
              : <PosterTile item={item} width={cellWidth} {...tileActions}/>}/>}
        </>}
      </TVFocusGuideView>
    </View>
    {detail && !playing && <View style={styles.detail}>
      {!!detail.art && <Image source={{uri: detail.art}} resizeMode="contain" style={styles.detailArt}/>}
      <View style={styles.detailScroll}>
        <ScrollView scrollAnimationEnabled={false} style={parts.length ? styles.seriesSummary : styles.detailScroll}
          contentContainerStyle={styles.detailContent}>
          <Copy>{groupLabel(detail.category)}</Copy>
          <Title size={38}>{detail.title}</Title>
          {!!focusedDetail?.tags.length && <Copy>{focusedDetail.tags.join(' · ')}</Copy>}
          {!!(focusedDetail?.plot || detail.description) && <Copy>{focusedDetail?.plot || detail.description}</Copy>}
          <Action title={isFavorite(detail) ? 'Favorilerden çıkar' : 'Favorilere ekle'} icon={isFavorite(detail) ? 'heartFill' : 'heart'}
            disabled={!canFavorite(detail)} onPress={() => favorites.toggle(detail)} style={styles.detailFavorite}/>
          {!!favorites.writeError && <Status>{favorites.writeError}</Status>}
          {detail.kind === 'series'
            ? !parts.length && !detailError && <Copy>Bölümler yükleniyor…</Copy>
            : <Button preferred onPress={() => start(detail)}>İzle</Button>}
          {!!detailError && <><Copy>{detailError}</Copy><Button onPress={refresh}>Tekrar dene</Button></>}
          {!parts.length && <Button onPress={back}>Geri</Button>}
        </ScrollView>
        {!!parts.length && <EpisodeList parts={parts} lastId={lastEpisode.current} start={start} back={back}/>}
      </View>
    </View>}
    {playing && <Player key={playing.live ? 'live' : playing.measurementId} {...playing} close={back}
      options={playerOptions} changeOptions={setPlayerOptions}
      episodes={playingEpisodes} currentEpisode={playing.id}
      chooseEpisode={item => { if (item.id !== playing.id) start(item); }}
      nextEpisode={nextEpisode && (() => start(nextEpisode))}
      previousChannel={channelIndex > 0 ? () => changeChannel(channelIndex - 1) : undefined}
      nextChannel={channelIndex >= 0 && channelIndex < channelRows.length - 1 ? () => changeChannel(channelIndex + 1) : undefined}/>}
    {dialog?.type === 'categories' && <ChoiceDialog title="Kategoriler" entries={categoryRows} selected={category}
      status={categoryPending ? 'Kategoriler hazırlanıyor…' : categoryFailure ? 'Bazı kategoriler alınamadı.' : undefined}
      close={closeDialog} choose={chooseCategory} focus={focus}/>}
    {dialog?.type === 'countries' && <ChoiceDialog title="Ülkeler" dropdown entries={liveView.countries} selected={country}
      close={closeDialog} choose={chooseCountry} focus={focus}/>}
    {dialog?.type === 'search' && <EntryDialog title="Ara" prompt={dialog.global ? prompts.home : prompt}
      initial={dialog.global && !home ? '' : query} action="Ara" close={closeDialog} submit={commitSearch} focus={focus}/>}
    {dialog?.type === 'page' && <EntryDialog title="Sayfaya git" prompt="Sayfa numarası" initial=""
      action="Git" close={closeDialog} submit={value => {setPage(value); closeDialog();}} max={pageView.pages} focus={focus}/>}
    {dialog?.type === 'item' && <ItemDialog item={dialog.item} favorite={isFavorite(dialog.item)} disabled={!canFavorite(dialog.item)}
      open={() => open(dialog.item, false, dialog.origin)} inspect={() => open(dialog.item, true, dialog.origin)}
      close={closeDialog} focus={focus} toggle={() => favorites.toggle(dialog.item)} status={favorites.writeError}/>}
  </View>;
}

const styles = StyleSheet.create({
  app: {flex: 1, backgroundColor: colors.background},
  shell: {flex: 1, flexDirection: 'row'},
  hidden: {display: 'none'},
  main: {flex: 1, paddingTop: 17, gap: 13},
  home: {gap: 16, paddingBottom: 20},
  pills: {height: 38},
  pillList: {gap: 7, alignItems: 'center', paddingRight: 4},
  grid: {gap: 12, paddingBottom: 19},
  detail: {flex: 1, flexDirection: 'row', padding: 36, gap: 30, backgroundColor: colors.rail},
  detailArt: {width: '26%', height: '94%'},
  detailScroll: {flex: 1},
  seriesSummary: {maxHeight: '52%', flexGrow: 0},
  episode: {height: episodeHeight, justifyContent: 'center'},
  detailContent: {gap: 12, paddingVertical: 12},
  detailFavorite: {alignSelf: 'flex-start'},
});
