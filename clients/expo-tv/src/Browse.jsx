import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {ActivityIndicator, Alert, BackHandler, FlatList, Image, ScrollView, StyleSheet, TVFocusGuideView, View, useWindowDimensions} from 'react-native';
import {requireOptionalNativeModule} from 'expo';
import {episodes, titleItem} from './catalog.mjs';
import {
  allowedKinds, catalogChoices, countryLabel, groupLabel, itemKey, liveFilters, liveShortcuts, matchesCategory,
  queryMatcher, matchingFavoriteIds, pageForIndex, shelf, slicePage, spotlights,
} from './browseCatalog.mjs';
import {Action, ChoiceDialog, EntryDialog, ItemDialog, colors} from './browseControls';
import {BrowseHeader, ChannelRow, Pager, PosterTile, Rail, Status, destinations} from './browsePresentation';
import useBrowseCatalog from './useBrowseCatalog';
import useFavorites from './useFavorites';
import {Title, Copy, Button} from './ui';
import {resolvePlayback} from './montanaPlayback.mjs';
import {beginMoviePage, beginPlayback} from './timing';
import Player, {initialPlayerOptions} from './Player';
import Account from './Account';
import TvHome from './TvHome';
import TvLive from './TvLive';
import useProgramGuide from './useProgramGuide';
import {homeWindow} from './programGuide.mjs';

const empty = [];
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
    return () => {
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

export default function Browse({source, logout, recheck, loadAccount, onSelectProfile}) {
  const {width, height} = useWindowDimensions();
  const railWidth = 58;
  const gutter = width >= 850 ? 22 : 15;
  const availableWidth = width - railWidth - gutter * 2;
  const posterColumns = Math.max(3, Math.min(7, Math.floor((availableWidth + 9) / 109)));
  const [screen, setScreen] = useState('home');
  const [category, setCategory] = useState('');
  const [country, setCountry] = useState('');
  const [channelCategory, setChannelCategory] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [railOpen, setRailOpen] = useState(false);
  const [gridCategory, setGridCategory] = useState('');
  const grid = gridCategory !== '';
  const hubOrigin = useRef(null);
  const [homeAnchor, setHomeAnchor] = useState('');
  const [recentChannels, setRecentChannels] = useState([]);
  const [revision, reload] = useState(0);
  const packageTitle = source.profile.name;
  const browseKinds = allowedKinds(source.family);
  const previews = browseKinds.map(kind => kind === 'live' ? kind : 'preview:' + kind);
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
  const favorites = useFavorites(source, screen === 'live' ? 'live' : screen === 'favorites');
  const pendingPlay = useRef(null);
  const [resolving, setResolving] = useState(false);
  const cancelPlayback = useCallback(() => {
    pendingPlay.current?.abort();
    pendingPlay.current = null;
    setResolving(false);
  }, []);
  useEffect(() => () => pendingPlay.current?.abort(), []);
  useEffect(() => { cancelPlayback(); }, [screen, query, category, gridCategory, channelCategory, country, cancelPlayback]);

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
  const {read: catalog, values, pageView: remotePage, total: remoteTotal} = useBrowseCatalog(
    source, revision, [...required].join(','),
    {screen, category, query, page, country, channelCategory:gridCategory || channelCategory, grid, favoriteRows:favorites.rows}
  );

  useEffect(() => {
    let active = true;
    setParts([]);
    setSummary(null);
    setDetailError('');
    if (!detail || detail.kind === 'live') return;
    const path = 'title/' + detail.kind + '/' + detail.id;
    catalog.cached(path, () => catalog.request(path)).then(raw => {
      if (active) setSummary({...titleItem(source, detail, raw), key:itemKey(detail)});
    }).catch(() => {}); // Metadata is optional. Never hold up playback for the description.
    if (detail.kind === 'series') {
      const series = 'series/' + detail.id;
      catalog.cached(series, () => catalog.request(series)).then(raw => {
        if (!active) return;
        const list = episodes(source, detail, raw);
        if (!list.length) throw Error('Bölüm bulunamadı.');
        setParts(list);
      }).catch(error => { if (active) setDetailError(error.message); });
    }
    return () => { active = false; };
  }, [detail, catalog, source]);

  const channels = values.live?.rows ?? empty;
  const favoriteChannels = useMemo(() => !live ? empty : favorites.rows.filter(item =>
    item.kind === 'live' && item.scope === source.sourceVersion && (!country || item.country === country)
  ), [country, favorites.rows, live, source]);
  const baseLive = useMemo(() => liveFilters(channels, country, gridCategory || channelCategory, grid || !!query, values.live?.groups),
    [channels, country, channelCategory, gridCategory, grid, query, values.live?.groups]);
  const liveView = useMemo(() => {
    if (!live || grid || query) return baseLive;
    const recent = country ? recentChannels.filter(item => item.country === country) : recentChannels;
    return liveShortcuts(baseLive, channelCategory, favoriteChannels, recent);
  }, [live, grid, query, baseLive, country, channelCategory, favoriteChannels, recentChannels]);
  const baseKey = baseKinds.join(',');
  const rows = useMemo(() => {
    if (showHome || account) return empty;
    if (remotePage) return remotePage.rows;
    const usePreview = home && query && !category;
    const candidates = live ? liveView.rows : baseKey.split(',').filter(Boolean).flatMap(kind =>
      values[kind]?.rows ?? (usePreview ? values['preview:' + kind]?.rows : null) ?? empty
    );
    const matchesQuery = queryMatcher(query);
    return candidates.filter(item =>
      matchesCategory(item, category) && matchesQuery(item) &&
      (!saved || matchingFavoriteIds(favorites.keys, item).length > 0)
    );
  }, [remotePage, showHome, home, account, live, liveView.rows, baseKey, values, category, query, saved, favorites.keys]);
  const pageView = useMemo(() => remotePage ?? slicePage(rows, page), [remotePage, rows, page]);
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
  const homeChannels = useMemo(() => homeWindow(channels, homeAnchor), [channels, homeAnchor]);
  const liveHub = live && !grid && !query && rows.length > 0;
  const featured = useMemo(() => spotlights(movieShelf.rows, seriesShelf.rows), [movieShelf, seriesShelf]);
  const channelGrid = live || rows.length > 0 && rows.every(item => item.kind === 'live');
  const columns = channelGrid ? (availableWidth >= 630 ? 3 : 2) : posterColumns;
  const gap = channelGrid ? 12 : 9;
  const cellWidth = Math.floor((availableWidth - gap * (columns - 1)) / columns);
  const prefix = showHome ? 'home' : screen;
  const channelRows = useMemo(() => showHome ? channels : live ? rows : rows.filter(item => item.kind === 'live'),
    [showHome, live, channels, rows]);
  const guideChannels = useMemo(() => showHome ? [...channelRows, ...recentChannels] : channelRows,
    [showHome, channelRows, recentChannels]);
  const {guideFor, requestGuide} = useProgramGuide(source, guideChannels, playing?.live ? playing.id : null);
  const channelIndex = playing?.live ? channelRows.findIndex(item => item.id === playing.id) : -1;
  const playingEpisodes = playing?.kind === 'episode' ? parts : empty;
  const episodeIndex = playingEpisodes.findIndex(item => item.id === playing?.id);
  const nextEpisode = episodeIndex >= 0 ? playingEpisodes[episodeIndex + 1] : undefined;
  const focusedDetail = detail && summary?.key === itemKey(detail) ? summary : null;

  const focus = useCallback(id => {
    setRailOpen(id.startsWith('rail:') && !initialFocus.current);
    initialFocus.current = false;
    if (restore === id) setRestore(null);
    cue.current?.focus(id).catch(() => {});
  }, [cue, restore]);
  const controls = useCallback(id => ({onFocus: () => focus(id), preferred: restore === id}), [focus, restore]);
  const isFavorite = item => matchingFavoriteIds(favorites.keys, item).length > 0;
  const canFavorite = () => favorites.ready;

  function navigate(next) {
    if (next === screen && !query && !category && !grid) {
      if (showHome && featured.length) setRestore('spotlight:play');
      else if (liveHub) setRestore('live:' + itemKey(rows[0]));
      return;
    }
    setGridCategory('');
    hubOrigin.current = null;
    setRailOpen(false);
    if (next === 'home') setHomeAnchor('');
    if (next === 'movie') beginMoviePage();
    setScreen(next);
    setQuery('');
    setCategory('');
    setPage(1);
    setRestore(next === 'live' ? 'live:first' : 'rail:' + next);
  }

  useEffect(() => {
    if (!liveHub || restore !== 'live:first') return;
    const previous = hubOrigin.current;
    hubOrigin.current = null;
    const item = previous && rows.find(row => row.id === previous);
    setRestore('live:' + itemKey(item || rows[0]));
  }, [liveHub, restore, rows]);

  function closeDialog() {
    setDialog(null);
    setRestore(dialog.origin);
  }

  function back() {
    if (pendingPlay.current) {
      cancelPlayback();
      if (!playing && !detail) setRestore(returnTo.current);
      return true;
    }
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
    if (live && query && grid) {
      setQuery('');
      setPage(1);
      setRestore('search');
      return true;
    }
    if (live && (grid || query)) {
      setGridCategory('');
      setQuery('');
      setPage(1);
      setRestore('live:first');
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
  }, [playing, detail, screen, query, category, grid]);

  const start = useCallback(async (item, channelChange = false, initialPositionMs = 0) => {
    if (pendingPlay.current?.item === item) return;
    cancelPlayback();
    const controller = new AbortController();
    pendingPlay.current = {item, abort: () => controller.abort()};
    const timer = setTimeout(() => setResolving(true), 250);
    controller.signal.addEventListener('abort', () => clearTimeout(timer), {once:true});
    const measurementId = beginPlayback(item.kind, channelChange);
    try {
      const stream = await resolvePlayback(source, item, controller.signal);
      if (controller.signal.aborted) return;
      cue.current?.stop().catch(() => {});
      if (item.kind === 'episode') lastEpisode.current = item.id;
      setPlaying({
        ...stream, item, id:item.id, title:item.title, kind:item.kind, initialPositionMs,
        audioOnly:item.liveCategory === 'radio', measurementId,
      });
    } catch (error) {
      if (controller.signal.aborted) return;
      Alert.alert('Yayın açılamadı', error.message);
      if (!detail && !playing) setRestore(returnTo.current);
    } finally {
      clearTimeout(timer);
      if (!controller.signal.aborted) {
        pendingPlay.current = null;
        setResolving(false);
      }
    }
  }, [source, cue, detail, playing, cancelPlayback]);
  const open = useCallback((item, inspect, origin) => {
    setDialog(null);
    setRestore(null);
    returnTo.current = origin;
    if (inspect || item.kind === 'series') {
      cancelPlayback();
      lastEpisode.current = null;
      setDetail(item);
    } else {
      start(item);
    }
  }, [start, cancelPlayback]);
  function changeChannel(index) {
    const item = channelRows[index];
    if (!item) return;
    if (showHome) setHomeAnchor(item.id);
    else if (!remotePage && !liveHub) setPage(pageForIndex(rows.indexOf(item)));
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
    setChannelCategory('');
    if (grid) setGridCategory('all');
    setPage(1);
    closeDialog();
  }
  function commitSearch(text) {
    if (dialog.global) {
      setGridCategory('');
      setScreen('home');
      setCategory('');
    }
    if (!dialog.global && liveHub && !channelCategory) setChannelCategory(liveView.selected || '');
    setQuery(text);
    setPage(1);
    closeDialog();
  }

  const more = useCallback((item, origin) => setDialog({type: 'item', item, origin}), []);
  const tileActions = {open, controls, prefix, more};
  const favoriteActions = {favorite: isFavorite, canFavorite, toggleFavorite: favorites.toggle};
  const showOptions = (item, origin) => open(item, true, origin);
  const showSearch = () => setDialog({type: 'search', origin: 'search'});
  const showCategories = () => setDialog({type: 'categories', origin: 'categories'});
  const showCountries = () => setDialog({type: 'countries', origin: 'countries'});
  const count = showHome || account || (!home && !currentReady) ? undefined : remoteTotal ?? rows.length;
  const prompt = category ? 'Bu kategoride ara' : prompts[screen];
  const listId = [screen, columns, category, live ? country : '', live ? liveView.selected : '', query, pageView.page].join('|');
  const pager = <Pager {...pageView} select={next => { cancelPlayback(); setPage(next); }} controls={controls} jump={() => setDialog({type: 'page', origin: 'jump'})}/>;
  const showArchive = !showHome && !account && !liveHub;
  const categoryRows = categoryPending || categoryFailure ? choices.filter(entry => entry.id) : choices;

  return <View style={styles.app}>
    <View style={[styles.shell, (detail || playing) && styles.hidden]}>
      <Rail kinds={browseKinds} screen={screen} expanded={railOpen} compact={height < 470} packageTitle={packageTitle} controls={controls} initial={initialFocus.current}
        navigate={navigate} search={() => setDialog({type: 'search', global: true, origin: 'rail:search'})}/>
      <TVFocusGuideView autoFocus style={[styles.main, !showHome && !liveHub && [styles.archive, {paddingHorizontal:gutter}]]}>
        {!showHome && !liveHub && <BrowseHeader screen={screen} count={count} query={query} prompt={prompt} category={categoryTitle}
          country={country ? countryLabel(country) : null} controls={controls} refresh={refresh}
          search={showSearch} openCategories={home || vod ? showCategories : undefined} openCountries={showCountries}/>}
        {favorites.writeError && !dialog && <Status>{favorites.writeError}</Status>}
        {showHome && <TvHome {...tileActions} {...favoriteActions} details={showOptions} featured={featured}
          movieShelf={movieShelf} seriesShelf={seriesShelf} homeChannels={homeChannels} recentChannels={recentChannels}
          guideFor={guideFor} requestGuide={playing || detail ? undefined : requestGuide} refresh={refresh} search={showSearch} openCategories={showCategories}
          pending={previews.some(key => !values[key])} failed={previews.some(key => values[key]?.error)}/>}
        {liveHub && <TvLive key={country + '|' + liveView.selected} channels={rows} selected={liveView.selected}
          pills={liveView.pills} {...tileActions} {...favoriteActions} restore={restore}
          changeCategory={id => {setChannelCategory(id); setPage(1); setRestore('live:first');}}
          guideFor={guideFor} requestGuide={playing || detail ? undefined : requestGuide} countries={showCountries} refresh={refresh}
          search={channel => {hubOrigin.current = channel.id; showSearch();}}
          all={channel => {
            hubOrigin.current = channel.id;
            setGridCategory('all');
            setPage(1);
            setRestore('live-pill:all');
          }}/>}
        {account && <Account profile={source.profile} onSelectProfile={onSelectProfile} load={loadAccount} logout={logout}/>}
        {showArchive && <>
          {live && !!liveView.pills.length && <View style={styles.pills}>
            <ScrollView horizontal scrollAnimationEnabled={false} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pillList}>
              {liveView.pills.map(entry => <Action key={entry.id} title={entry.title} count={entry.count} variant="pill"
                selected={entry.id === liveView.selected} {...controls('live-pill:' + entry.id)} onPress={() => {
                  if (grid) setGridCategory(entry.id);
                  else setChannelCategory(entry.id);
                  setPage(1);
                }}/>)}
            </ScrollView>
          </View>}
          {pending && <Status>{query ? 'Katalog aranıyor…' : 'İçerikler yükleniyor…'}</Status>}
          {!!catalogErrors.length && <Status>{catalogErrors.map(kind => destinations[kind][0]).join(', ')} yüklenemedi.</Status>}
          {catalogErrors.length > 0 && !currentReady && <Button onPress={recheck}>Profili doğrula</Button>}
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
    {playing && <Player renewPlayback={position => start(playing.item, false, position)} key={playing.live ? 'live' : playing.measurementId} {...playing} close={back}
      options={playerOptions} changeOptions={setPlayerOptions}
      channels={channelRows} channelIndex={channelIndex} chooseChannel={changeChannel}
      guideFor={guideFor} requestGuide={requestGuide}
      onDisplayed={() => {
        // Preserve ordering when the viewer is zapping through the history itself.
        if (playing.live && !(live && liveView.selected === 'recent')) {
          setRecentChannels(list => list[0]?.id === playing.id ? list : [playing.item, ...list.filter(row => row.id !== playing.id)].slice(0, 8));
        }
      }}
      episodes={playingEpisodes} currentEpisode={playing.id}
      chooseEpisode={item => { if (item.id !== playing.id) start(item); }}
      nextEpisode={nextEpisode && (() => start(nextEpisode))}
      previousChannel={channelIndex > 0 ? () => changeChannel(channelIndex - 1) : undefined}
      nextChannel={channelIndex >= 0 && channelIndex < channelRows.length - 1 ? () => changeChannel(channelIndex + 1) : undefined}/>}
    {resolving && <View pointerEvents="none" style={styles.progress}>
      <ActivityIndicator size="large" color="#ff3456" accessibilityLabel="Yayın hazırlanıyor"/>
    </View>}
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
  progress: {...StyleSheet.absoluteFillObject, alignItems:'center', justifyContent:'center', backgroundColor:'#0005'},
  shell: {flex: 1, flexDirection: 'row'},
  hidden: {display: 'none'},
  main: {flex: 1},
  archive: {paddingTop:17, gap:13},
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
