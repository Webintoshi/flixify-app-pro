import React, {useEffect, useRef, useState} from 'react';
import {ActivityIndicator, AppState, Image, Pressable, StyleSheet, Text, View, useTVEventHandler, useWindowDimensions} from 'react-native';
import {requireNativeView} from 'expo';
import {TvControl} from './browseControls';
import PlayerPanel from './PlayerPanel';
import {beginPlayback, firstData, firstFrame, recovered, startupStages} from './timing';

const icons = {
  play: require('../assets/player/play.png'),
  pause: require('../assets/player/pause.png'),
  back: require('../assets/player/back.png'),
  previous: require('../assets/player/previous.png'),
  next: require('../assets/player/next.png'),
  rewind: require('../assets/player/seek-back.png'),
  forward: require('../assets/player/seek-forward.png'),
  retry: require('../assets/player/retry.png'),
  volume: require('../assets/player/volume.png'),
  muted: require('../assets/player/muted.png'),
  audio: require('../assets/player/audio.png'),
  subtitles: require('../assets/player/captions.png'),
  episodes: require('../assets/player/episodes.png'),
  settings: require('../assets/browse/filter.png'),
  fullscreen: require('../assets/player/fullscreen.png'),
};
const shade = require('../assets/player/shade.png');
const messages = {
  reconnecting: 'Canlı yayına yeniden bağlanılıyor…',
  error: 'Yayın açılamadı.',
  expired: 'Yayın erişim süresi doldu.',
  ended: 'Yayın sona erdi.',
};
const initialProgress = {positionMs: 0, durationMs: 0, seekable: false};
export const initialPlayerOptions = {volume: 100, audibleVolume: 100, speed: 1, fillScreen: false};
let vlcView;

class SurfaceBoundary extends React.Component {
  state = {failed: false};
  static getDerivedStateFromError() { return {failed: true}; }
  componentDidCatch() { this.props.onFailure(); }
  render() { return this.state.failed ? null : this.props.children; }
}

const PlayerSurface = React.forwardRef(function PlayerSurface(props, ref) {
  vlcView ??= requireNativeView('FlixifyVlc');
  const Surface = vlcView;
  return <Surface {...props} ref={ref}/>;
});

function Control({icon, label, onPress, onFocus, preferred, disabled, compact, ...props}) {
  const seconds = icon === 'rewind' || icon === 'forward';
  const play = icon === 'play' || icon === 'pause';
  return <TvControl label={label} preferred={preferred} disabled={disabled} focusable={!disabled}
    onPress={onPress} onFocus={onFocus}
    style={focused => [styles.control, compact && styles.compact, play && styles.primary, focused && styles.focused]} {...props}>
    {focused => {
      const tintColor = focused ? '#131217' : '#faf7fb';
      return <>
        <Image source={icons[icon]} accessible={false} resizeMode="contain"
          style={[styles.icon, play && styles.playIcon, {tintColor}]}/>
        {seconds && <Text accessible={false} style={[styles.seconds, {color: tintColor}]}>10</Text>}
      </>;
    }}
  </TvControl>;
}

function clock(milliseconds) {
  const seconds = Math.floor(milliseconds / 1_000);
  const hours = Math.floor(seconds / 3_600);
  const minutes = String(Math.floor(seconds / 60) % 60).padStart(hours ? 2 : 1, '0');
  const tail = String(seconds % 60).padStart(2, '0');
  return hours ? hours + ':' + minutes + ':' + tail : minutes + ':' + tail;
}

function Timeline({progress}) {
  const {positionMs, durationMs} = progress;
  return <View style={styles.timeline} accessible accessibilityRole="progressbar" accessibilityLabel="Oynatma konumu"
    accessibilityValue={{text: clock(positionMs) + ' / ' + clock(durationMs)}}>
    <Text style={styles.time}>{clock(positionMs)}</Text>
    <View style={styles.track}><View style={[styles.fill, {width: Math.min(100, positionMs * 100 / durationMs) + '%'}]}/></View>
    <Text style={styles.time}>{clock(durationMs)}</Text>
  </View>;
}

export default function Player({
  uri, title, kind, live, audioOnly, expiresAt, measurementId, previousChannel, nextChannel,
  episodes, currentEpisode, chooseEpisode, nextEpisode, options, changeOptions, close,
}) {
  const compact = useWindowDimensions().width < 740;
  const surface = useRef(null);
  const measurement = useRef(measurementId);
  const lastControl = useRef('play');
  const timer = useRef(null);
  const suppressSelectUntil = useRef(0);
  const [paused, setPaused] = useState(false);
  const [status, setStatus] = useState('opening');
  const [attempt, retry] = useState(0);
  const [progress, setProgress] = useState(initialProgress);
  const [label, setLabel] = useState('');
  const [focusTarget, setFocusTarget] = useState('play');
  const [showTools, setShowTools] = useState(true);
  const [immersive, setImmersive] = useState(false);
  const [panel, setPanel] = useState(null);
  const [tracks, setTracks] = useState(null);
  const [tracksLoading, setTracksLoading] = useState(false);
  const [trackError, setTrackError] = useState('');

  const terminal = ['error', 'expired', 'ended'].includes(status);
  const waiting = status === 'opening' || status === 'reconnecting';
  const playLabel = terminal ? 'Tekrar aç' : paused || waiting ? 'Oynat' : 'Duraklat';
  const canHide = status === 'playing' && !paused && !panel;
  const visible = !immersive && (!canHide || showTools);

  function scheduleHide() {
    clearTimeout(timer.current);
    if (canHide) timer.current = setTimeout(() => setShowTools(false), 7000);
  }

  function reveal() {
    if (!visible) setFocusTarget(lastControl.current);
    setShowTools(true);
    setImmersive(false);
    scheduleHide();
  }

  useEffect(() => {
    scheduleHide();
    return () => clearTimeout(timer.current);
  }, [canHide]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => { if (state !== 'active') setPaused(true); });
    return () => subscription.remove();
  }, []);

  useTVEventHandler(event => {
    if (panel) return;
    if (['left', 'right', 'up', 'down', 'longLeft', 'longRight', 'longUp', 'longDown'].includes(event.eventType)) {
      reveal();
    } else if (Number(event.eventKeyAction) === 0) {
      return;
    } else if (event.eventType === 'select' && !visible) {
      // The OK press that shows the controls must not activate the restored button.
      suppressSelectUntil.current = performance.now() + 100;
      reveal();
    } else if (event.eventType === 'playPause' && !waiting && !terminal) {
      reveal();
      setPaused(value => !value);
    }
  });

  function button(id, icon, title, action, disabled = false) {
    return <Control icon={icon} label={title} disabled={disabled} compact={compact}
      preferred={focusTarget === id || terminal && id === (status === 'expired' ? 'back' : 'play')}
      onFocus={() => {
        lastControl.current = id;
        setFocusTarget(null);
        setLabel(title);
        scheduleHide();
      }}
      onPress={() => {
        reveal();
        if (visible && performance.now() >= suppressSelectUntil.current) action();
      }}/>;
  }

  async function openPanel(mode) {
    setTrackError('');
    setPanel(mode);
    if (mode !== 'audio' && mode !== 'subtitles') return;
    setTracks(null);
    setTracksLoading(true);
    try {
      const info = await surface.current?.tracks();
      if (!info) throw Error();
      setTracks(info);
    } catch {
      setTrackError('Yayın parçaları alınamadı. Yeniden dene.');
    } finally {
      setTracksLoading(false);
    }
  }

  function closePanel() {
    setPanel(null);
    setFocusTarget(lastControl.current);
    setShowTools(true);
  }

  async function selectTrack(type, id) {
    setTracksLoading(true);
    try {
      if (!await surface.current?.selectTrack(type, id)) throw Error();
      closePanel();
    } catch {
      setTrackError('Bu yayın parçası seçilemedi.');
    } finally {
      setTracksLoading(false);
    }
  }

  function restart() {
    measurement.current = beginPlayback(kind);
    setStatus('opening');
    setPaused(false);
    setProgress(initialProgress);
    setFocusTarget('play');
    retry(number => number + 1);
  }

  function fullscreen() {
    clearTimeout(timer.current);
    setImmersive(true);
    setShowTools(false);
  }

  function reportProgress(event) {
    const value = event.nativeEvent;
    if (Number.isFinite(value.positionMs) && Number.isFinite(value.durationMs) && value.durationMs > 0) setProgress(value);
  }

  return <View style={styles.screen}>
    <SurfaceBoundary key={attempt} onFailure={() => setStatus('error')}>
      <PlayerSurface ref={surface} source={uri} paused={paused} expiresAt={expiresAt} audioOnly={audioOnly} style={styles.surface}
        volume={options.volume} speed={options.speed} fillScreen={options.fillScreen}
        onPlaybackState={event => setStatus(event.nativeEvent.state)}
        onFirstData={() => firstData(measurement.current)} onFirstFrame={() => firstFrame(measurement.current)}
        onStartup={event => startupStages(measurement.current, event.nativeEvent)}
        onRecovered={event => recovered(measurement.current, event.nativeEvent.elapsedMs)} onProgress={reportProgress}/>
    </SurfaceBoundary>
    {!visible && <Pressable accessibilityLabel="Oynatıcı kontrollerini göster" accessibilityRole="button"
      hasTVPreferredFocus focusable style={StyleSheet.absoluteFill} onPress={reveal}/>}
    {visible && <>
      <View pointerEvents="none" style={styles.shadeArea}>
        <Image source={shade} accessible={false} resizeMode="stretch" style={styles.shade}/>
      </View>
      <View pointerEvents="none" style={styles.top}>
        <Text numberOfLines={2} style={styles.title}>{title}</Text>
        {live && <View style={styles.liveFlag}><View style={styles.liveDot}/><Text style={styles.liveText}>Canlı</Text></View>}
      </View>
      <View style={styles.bottom}>
        {!live && progress.durationMs > 0 && <Timeline progress={progress}/>}
        <View style={styles.controls}>
          {terminal
            ? button('play', 'retry', 'Tekrar aç', restart, status === 'expired')
            : button('play', paused || waiting ? 'play' : 'pause', playLabel, () => { if (!waiting) setPaused(value => !value); })}
          {live ? <>
            {button('previous', 'previous', 'Önceki kanal', previousChannel, !previousChannel)}
            {button('next', 'next', 'Sonraki kanal', nextChannel, !nextChannel)}
          </> : <>
            {button('rewind', 'rewind', '10 saniye geri sar', () => surface.current?.seekBy(-10), !progress.seekable || terminal)}
            {button('forward', 'forward', '10 saniye ileri sar', () => surface.current?.seekBy(10), !progress.seekable || terminal)}
            {kind === 'episode' && button('next', 'next', 'Sonraki bölüm', nextEpisode, !nextEpisode || status === 'expired')}
          </>}
          {button('volume', options.volume ? 'volume' : 'muted', 'Ses seviyesi', () => openPanel('volume'))}
          <Text numberOfLines={1} style={styles.controlLabel}>
            {label === 'Duraklat' || label === 'Oynat' ? playLabel : label}
          </Text>
          {button('audio', 'audio', 'Ses parçaları', () => openPanel('audio'), terminal || waiting)}
          {button('subtitles', 'subtitles', 'Altyazılar', () => openPanel('subtitles'), terminal || waiting)}
          {kind === 'episode' && button('episodes', 'episodes', 'Sezonlar ve bölümler', () => openPanel('episodes'))}
          {button('settings', 'settings', 'Oynatıcı ayarları', () => openPanel('settings'))}
          {button('fullscreen', 'fullscreen', 'Tam ekran', fullscreen, terminal || waiting)}
          {button('back', 'back', 'Oynatıcıyı kapat', close)}
        </View>
      </View>
    </>}
    {(waiting || terminal) && <View pointerEvents="none" style={styles.messageArea}>
      {waiting && <ActivityIndicator color="#f6f6f8"/>}
      <Text accessibilityLiveRegion="polite" style={styles.message}>{status === 'opening' ? title + ' açılıyor…' : messages[status]}</Text>
    </View>}
    {panel && <PlayerPanel key={panel} mode={panel} close={closePanel} options={options} changeOptions={changeOptions}
      tracks={tracks} selectTrack={selectTrack} tracksLoading={tracksLoading} trackError={trackError}
      episodes={episodes} currentEpisode={currentEpisode} live={live}
      chooseEpisode={item => { closePanel(); chooseEpisode(item); }}/>}
  </View>;
}

const styles = StyleSheet.create({
  screen: {flex: 1, backgroundColor: '#000'},
  surface: StyleSheet.absoluteFill,
  top: {position: 'absolute', top: 0, left: 0, right: 0, paddingTop: 22, paddingHorizontal: 26, paddingBottom: 24, flexDirection: 'row', alignItems: 'center', gap: 12},
  title: {flexShrink: 1, color: '#fff', fontSize: 25, fontWeight: '700', textShadowColor: '#000', textShadowRadius: 8, textShadowOffset: {width: 0, height: 2}},
  liveFlag: {flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 9, paddingVertical: 4, backgroundColor: '#17151c', borderRadius: 12},
  liveDot: {width: 7, height: 7, borderRadius: 4, backgroundColor: '#ff5268'},
  liveText: {color: '#fff', fontSize: 13, fontWeight: '600'},
  messageArea: {...StyleSheet.absoluteFill, justifyContent: 'center', alignItems: 'center', gap: 10},
  message: {color: '#faf6fa', fontSize: 17, backgroundColor: 'rgba(16,12,17,0.76)', borderRadius: 8, paddingHorizontal: 14, paddingVertical: 8},
  bottom: {position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: 29, paddingBottom: 14, paddingHorizontal: 26, gap: 8},
  shade: {width: '100%', height: '100%'},
  shadeArea: {position: 'absolute', left: 0, right: 0, bottom: 0, height: 122},
  controls: {flexDirection: 'row', alignItems: 'center', gap: 4},
  control: {width: 44, height: 43, borderRadius: 9, alignItems: 'center', justifyContent: 'center'},
  compact: {width: 35, height: 40},
  primary: {width: 50},
  focused: {backgroundColor: '#fbf7fc'},
  icon: {width: 25, height: 25},
  playIcon: {width: 30, height: 30},
  seconds: {position: 'absolute', fontSize: 8, fontWeight: '800', fontVariant: ['tabular-nums']},
  controlLabel: {flex: 1, marginHorizontal: 5, color: '#e7dfe8', fontSize: 14, textShadowColor: '#000', textShadowRadius: 4},
  timeline: {flexDirection: 'row', alignItems: 'center', gap: 12},
  time: {color: '#efe9f0', fontSize: 13, fontVariant: ['tabular-nums']},
  track: {flex: 1, height: 4, backgroundColor: 'rgba(244,239,245,0.35)', borderRadius: 2, overflow: 'hidden'},
  fill: {height: '100%', backgroundColor: '#ff5268'},
});
