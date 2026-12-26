import React, {useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {ActivityIndicator, AppState, Image, Pressable, StyleSheet, Text, View, useTVEventHandler, useWindowDimensions} from 'react-native';
import {requireNativeView} from 'expo';
import {TvControl} from './browseControls';
import useSceneSeek from './useSceneSeek';
import ScenePreview from './ScenePreview';
import {canPreview, clock} from './scenePreview.mjs';
import PlayerTimeline from './PlayerTimeline';
import PlayerPanel from './PlayerPanel';
import {PlayerIdentity, RadioBackdrop} from './PlayerIdentity';
import PlayerGuide, {LiveInfo} from './PlayerGuide';
import {firstData, firstFrame, recovered, startupStages} from './timing';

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
  guide: require('../assets/browse/live.png'),
  muted: require('../assets/player/muted.png'),
  audio: require('../assets/player/audio.png'),
  subtitles: require('../assets/player/captions.png'),
  episodes: require('../assets/player/episodes.png'),
  settings: require('../assets/browse/filter.png'),
  fullscreen: require('../assets/player/fullscreen.png'),
};
const shade = require('../assets/player/overlay.png');
const messages = {
  buffering: 'Yayın yükleniyor…',
  reconnecting: 'Canlı yayına yeniden bağlanılıyor…',
  error: 'Yayın açılamadı.',
  expired: 'Yayın erişim süresi doldu.',
  ended: 'Yayın sona erdi.',
};
const initialProgress = {positionMs: 0, durationMs: 0, seekable: false};
export const initialPlayerOptions = {volume: 100, audibleVolume: 100, speed: 1, fillScreen: false};
let playerView;

class SurfaceBoundary extends React.Component {
  state = {failed: false};
  static getDerivedStateFromError() { return {failed: true}; }
  componentDidCatch() { this.props.onFailure(); }
  componentDidUpdate(previous) {
    if (this.state.failed && previous.selection !== this.props.selection) this.setState({failed: false});
  }
  render() { return this.state.failed ? null : this.props.children; }
}

const PlayerSurface = React.forwardRef(function PlayerSurface(props, ref) {
  playerView ??= requireNativeView('FlixifyPlayer');
  const Surface = playerView;
  return <Surface {...props} ref={ref}/>;
});

function Control({icon, label, onPress, onFocus, preferred, disabled, compact, ...props}) {
  const seconds = icon === 'rewind' || icon === 'forward';
  const play = icon === 'play' || icon === 'pause' || icon === 'retry';
  const guide = icon === 'guide';
  const expanded = !compact && guide;
  return <TvControl label={label} preferred={preferred} disabled={disabled} focusable={!disabled}
    onPress={onPress} onFocus={onFocus} focusStyle={styles.focused}
    style={[styles.control, play && styles.primary, compact && styles.compact, expanded && styles.pill]} {...props}>
    {focused => {
      const tintColor = focused ? '#0a0b0d' : '#fff';
      return <>
        {focused && play && <View style={styles.halo}/>}
        <Image source={icons[icon]} accessible={false} resizeMode="contain"
          style={[styles.icon, (seconds || play) && styles.mainIcon, {tintColor}]}/>
        {seconds && <Text accessible={false} style={[styles.seconds, {color: tintColor}]}>10</Text>}
        {expanded && <Text numberOfLines={1} style={[styles.buttonLabel, {color: tintColor}]}>
          {label}
        </Text>}
        {expanded && <Image source={require('../assets/browse/down.png')} accessible={false}
          style={[styles.arrow, {tintColor}]}/>}
      </>;
    }}
  </TvControl>;
}

// D-pad moves only need to repaint the two focus rings and the text between
// them. Keep the caption update local even when the video has a large guide.
const ControlCaption = React.forwardRef(function ControlCaption({target, compact, playLabel, previewable}, ref) {
  const [label, setLabel] = useState(() => {
    if (target === 'previous') return 'Önceki kanal';
    if (target === 'next') return 'Sonraki kanal';
    return target === 'play' ? 'play' : '';
  });
  useImperativeHandle(ref, () => setLabel, []);
  const focusCaption = label === 'play' ? playLabel : label === 'guide' ? 'Mini rehber' : label;
  const hasButtonText = !compact && label === 'guide';
  return <View style={styles.captionSlot} pointerEvents="none">
    {previewable && label === 'play' && !compact ? <>
      <View style={styles.key}><Image source={require('../assets/browse/down.png')} style={styles.up}/></View>
      <Text numberOfLines={1} style={styles.controlLabel}>Sahne seç</Text>
    </> : <Text numberOfLines={1} style={styles.controlLabel}>{!hasButtonText && focusCaption}</Text>}
  </View>;
});

function channelFocus(previous, canGoBack, canGoForward) {
  if ((previous === 'previous' && canGoBack) || (previous === 'next' && canGoForward)) return previous;
  return canGoForward ? 'next' : canGoBack ? 'previous' : 'play';
}

export default function Player({
  uri, mediaType, title, kind, live, audioOnly, expiresAt, measurementId, previousChannel, nextChannel,
  initialPositionMs = 0, renewPlayback,
  channels = [], channelIndex = -1, chooseChannel, guideFor, requestGuide, onDisplayed,
  episodes, currentEpisode, chooseEpisode, nextEpisode, options, changeOptions, close,
}) {
  const {width} = useWindowDimensions();
  // An episode has four more actions than live TV. Leave space for the
  // focused action's caption without moving the other buttons on focus.
  const compact = width < (live ? 740 : kind === 'episode' ? 860 : 804);
  const channel = live ? channels[channelIndex] : null;
  const canBrowse = !!channel && !!chooseChannel;
  const surface = useRef(null);
  const preview = useRef(null);
  const serial = useRef(0);
  const progressRef = useRef(initialProgress);
  const [selection, setSelection] = useState(measurementId);
  const lastPosition = useRef(initialPositionMs);
  const displayed = useRef(null);
  const trackOperation = useRef(0);
  const lastControl = useRef('play');
  const timer = useRef(null);
  const suppressSelectUntil = useRef(0);
  const [paused, setPaused] = useState(false);
  const [status, setStatus] = useState('opening');
  const [progress, setProgress] = useState(initialProgress);
  const caption = useRef(null);
  const [focusTarget, setFocusTarget] = useState('play');
  const [showTools, setShowTools] = useState(true);
  const [immersive, setImmersive] = useState(false);
  const [panel, setPanel] = useState(null);
  const [settingOrigin, setSettingOrigin] = useState(null);
  const [tracks, setTracks] = useState(null);
  const [tracksLoading, setTracksLoading] = useState(false);
  const [trackError, setTrackError] = useState('');

  // Keep the video surface mounted while switching authorized live channels.
  if (selection !== measurementId) {
    const target = channelFocus(lastControl.current, previousChannel, nextChannel);
    progressRef.current = initialProgress;
    lastPosition.current = initialPositionMs;
    setSelection(measurementId);
    setPaused(false);
    setStatus('opening');
    setProgress(initialProgress);
    setFocusTarget(target);
    setShowTools(true);
    setImmersive(false);
    setPanel(null);
    setSettingOrigin(null);
    setTracks(null);
    setTracksLoading(false);
    setTrackError('');
  }

  const terminal = ['error', 'expired', 'ended'].includes(status);
  const waiting = status === 'opening' || status === 'reconnecting';
  const buffering = status === 'buffering' && !paused;
  const playLabel = terminal ? 'Tekrar aç' : paused ? 'Oynat' : waiting ? 'Açılırken duraklat' : 'Duraklat';
  const canHide = status === 'playing' && !paused && !panel;
  // A quick seek can momentarily report paused and buffering before playing.
  // Keep a hidden toolbar hidden through that transition.
  const visible = terminal || waiting || (live && buffering) || (!immersive && (paused || showTools));
  const [showBuffering, setShowBuffering] = useState(false);
  useEffect(() => {
    if (!buffering) {
      setShowBuffering(false);
      return;
    }
    const delay = setTimeout(() => setShowBuffering(true), 650);
    return () => clearTimeout(delay);
  }, [buffering, measurementId]);
  const loading = waiting || (buffering && (live || showBuffering));

  const previewable = canPreview({live, audioOnly, status, progress});
  const previewOpen = panel === 'preview';
  const effectivePause = paused || previewOpen;
  const scrub = useSceneSeek({
    measurementId, surface, progress:progressRef,
    allowed:() => !panel && canPreview({live, audioOnly, status, progress:progressRef.current}),
    enter:() => {
      clearTimeout(timer.current);
      setProgress(progressRef.current);
      openPanel('preview');
    },
    leave:(positionMs, quick, fromHold) => {
      if (positionMs != null) {
        lastPosition.current = positionMs;
        progressRef.current = {...progressRef.current, positionMs};
      }
      // A held direction may have moved native focus before long-press
      // detection. OK after a paused scrub should resume, not skip again.
      if (fromHold) lastControl.current = 'play';
      closePanel();
      if (quick && !paused) setShowTools(false);
    },
  });

  function scheduleHide() {
    clearTimeout(timer.current);
    if (canHide) timer.current = setTimeout(() => setShowTools(false), 4300);
  }

  function reveal() {
    if (!visible) {
      setProgress(progressRef.current);
      setFocusTarget(lastControl.current);
    }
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
    if ((!panel || previewOpen) && scrub.handle(event, !visible)) return;
    if (previewOpen && event.eventType === 'down' && Number(event.eventKeyAction) !== 0) scrub.cancel();
    if (panel) return;
    // Android may emit both ACTION_DOWN and ACTION_UP. Switch once on release.
    if (Number(event.eventKeyAction) === 0) return;
    if (event.eventType === 'up' && canPreview({live, audioOnly, status, progress: progressRef.current})) {
      scrub.open();
    } else if (canBrowse && status !== 'expired' && (event.eventType === 'down' || event.eventType === 'longDown')) {
      reveal();
      openPanel('guide');
    } else if (live && status !== 'expired' && (event.eventType === 'channelUp' || event.eventType === 'channelDown')) {
      const step = event.eventType === 'channelUp' ? nextChannel : previousChannel;
      step?.();
    } else if (['left', 'right', 'up', 'down', 'longLeft', 'longRight', 'longUp', 'longDown'].includes(event.eventType)) {
      reveal();
    } else if (event.eventType === 'select' && !visible) {
      // The OK press that shows the controls must not activate the restored button.
      suppressSelectUntil.current = performance.now() + 100;
      reveal();
    } else if (event.eventType === 'playPause' && !terminal) {
      reveal();
      setPaused(value => !value);
    }
  });

  function button(id, icon, title, action, disabled = false) {
    return <Control icon={icon} label={title} disabled={disabled} compact={compact}
      preferred={!disabled && id === (terminal ? (renewPlayback ? 'play' : 'back') : focusTarget)}
      onFocus={() => {
        lastControl.current = id;
        if (focusTarget) setFocusTarget(null);
        caption.current?.(id === 'play' || id === 'guide' ? id : title);
        scheduleHide();
      }}
      onPress={() => {
        reveal();
        if (!visible || disabled || performance.now() < suppressSelectUntil.current) return;
        lastControl.current = id;
        action();
      }}/>;
  }

  async function openPanel(mode) {
    const operation = ++trackOperation.current;
    setTrackError('');
    setSettingOrigin(null);
    setPanel(mode);
    if (mode !== 'audio' && mode !== 'subtitles') return;
    setTracks(null);
    setTracksLoading(true);
    try {
      const info = await surface.current?.tracks();
      if (!info) throw Error();
      if (operation === trackOperation.current) setTracks(info);
    } catch {
      if (operation === trackOperation.current) setTrackError('Yayın parçaları alınamadı. Yeniden dene.');
    } finally {
      if (operation === trackOperation.current) setTracksLoading(false);
    }
  }

  useEffect(() => {
    if (panel === 'guide' && (!canBrowse || status === 'expired')) closePanel();
    if (panel === 'preview' && (terminal || !progress.seekable)) scrub.cancel();
  }, [panel, canBrowse, status, terminal, progress.seekable, scrub.cancel]);

  function closePanel() {
    trackOperation.current++;
    if (live && !audioOnly && ['volume', 'audio', 'subtitles'].includes(panel)) {
      setSettingOrigin(panel);
      setPanel('settings');
      return;
    }
    setSettingOrigin(null);
    setProgress(progressRef.current);
    setPanel(null);
    setImmersive(false);
    setFocusTarget(lastControl.current);
    setShowTools(true);
  }

  async function selectTrack(type, id) {
    const operation = ++trackOperation.current;
    setTracksLoading(true);
    try {
      if (!await surface.current?.selectTrack(type, id)) throw Error();
      if (operation === trackOperation.current) closePanel();
    } catch {
      if (operation === trackOperation.current) setTrackError('Bu yayın parçası seçilemedi.');
    } finally {
      if (operation === trackOperation.current) setTracksLoading(false);
    }
  }

  function restart() {
    // A retry needs fresh authorization. Never reopen a stale CDN ticket.
    renewPlayback?.(!live && status !== 'ended' ? lastPosition.current : 0);
  }

  function fullscreen() {
    clearTimeout(timer.current);
    setImmersive(true);
    setShowTools(false);
  }

  function reportProgress(value) {
    if (live || !Number.isFinite(value.positionMs) || !Number.isFinite(value.durationMs) || value.durationMs <= 0) return;
    // Keep exact progress for a retry, but repaint the clock at most once per second.
    const {positionMs, durationMs, seekable} = value;
    if (seekable && positionMs >= 0 && positionMs < durationMs) lastPosition.current = positionMs;
    progressRef.current = {positionMs, durationMs, seekable};
    // Keep exact time for reopening, without redrawing hidden controls.
    if (!visible || panel) return;
    setProgress(previous => previous.seekable === seekable && previous.durationMs === durationMs &&
      Math.floor(previous.positionMs / 1000) === Math.floor(positionMs / 1000)
      ? previous : {positionMs, durationMs, seekable});
  }

  // A progress tick or a remote focus change never changes native props.
  // Read the latest committed handlers without resending props to the decoder.
  const callbacks = useRef(null);
  useLayoutEffect(() => {
    callbacks.current = {onDisplayed, reportProgress};
  });

  // A previous decoder may still have queued events when the next channel opens.
  const current = handle => ({nativeEvent}) => {
    if (nativeEvent.measurementId === measurementId) handle(nativeEvent);
  };

  const video = useMemo(() => (
    <SurfaceBoundary selection={measurementId} onFailure={() => setStatus('error')}>
      <PlayerSurface ref={surface} source={uri} mediaType={mediaType} live={live} paused={effectivePause}
        expiresAt={expiresAt} audioOnly={audioOnly} style={styles.surface}
        measurementId={measurementId} initialPositionMs={initialPositionMs}
        volume={options.volume} speed={options.speed} fillScreen={options.fillScreen}
        onPlaybackState={current(event => setStatus(event.state))}
        onFirstData={current(() => firstData(measurementId))}
        onFirstFrame={current(() => {
          if (displayed.current === measurementId) return;
          displayed.current = measurementId;
          firstFrame(measurementId);
          callbacks.current?.onDisplayed?.();
        })}
        onStartup={current(event => startupStages(measurementId, event))}
        onPreview={current(event => preview.current?.receive(event))}
        onRecovered={current(event => recovered(measurementId, event.elapsedMs))}
        onProgress={current(event => callbacks.current?.reportProgress(event))}/>
    </SurfaceBoundary>
  ), [measurementId, uri, mediaType, live, effectivePause, expiresAt, audioOnly, initialPositionMs,
    options.volume, options.speed, options.fillScreen]);

  return <View style={styles.screen}>
    {video}
    {audioOnly && <RadioBackdrop title={title} playing={status === 'playing'} paused={paused}/>}
    {!visible && !panel && <Pressable accessibilityLabel="Oynatıcı kontrollerini göster" accessibilityRole="button"
      hasTVPreferredFocus focusable style={StyleSheet.absoluteFill} onPress={reveal}/>}
    {visible && !panel && <>
      <PlayerIdentity kind={audioOnly ? 'radio' : live ? 'live' : kind} compact={compact}/>
      <Image source={shade} accessible={false} pointerEvents="none" resizeMode="stretch" style={styles.shade}/>
      <View style={[styles.bottom, compact && styles.narrow]}>
        {audioOnly ? null : live
          // Cache only the small static programme strip while the overlay is
          // visible. Video, full-screen shade and buttons stay outside it.
          ? <View renderToHardwareTextureAndroid style={compact ? styles.compactProgram : styles.program}>
              <LiveInfo channel={channel} title={title} guide={channel && guideFor?.(channel)}
                paused={paused} terminal={terminal} compact={compact}/>
            </View>
          : <>
            <View style={styles.heading}>
              <View style={styles.marker}/>
              <Text numberOfLines={1} ellipsizeMode="tail" style={[styles.title, compact && styles.smallTitle]}>{title}</Text>
              {progress.durationMs > 0 && <View style={styles.clock}>
                <Text style={styles.elapsed}>{clock(progress.positionMs)}</Text>
                <Text style={styles.duration}>  /  {clock(progress.durationMs)}</Text>
              </View>}
            </View>
            {progress.durationMs > 0 && <PlayerTimeline start={clock(progress.positionMs)} end={clock(progress.durationMs)}
              width={Math.max(0, Math.min(100, progress.positionMs * 100 / progress.durationMs)) + '%'}
              seekable={progress.seekable} inlineTimes={false}/>}
          </>}
        <View style={[styles.controls, compact && styles.tight]}>
          {terminal
            ? button('play', 'retry', 'Tekrar aç', restart, !renewPlayback)
            : button('play', paused ? 'play' : 'pause', playLabel, () => setPaused(value => !value))}
          {live ? <>
            {button('previous', 'previous', 'Önceki kanal', previousChannel, !previousChannel)}
            {button('next', 'next', 'Sonraki kanal', nextChannel, !nextChannel)}
          </> : <>
            {button('rewind', 'rewind', '10 saniye geri sar', () => scrub.skip(-10000), !previewable)}
            {button('forward', 'forward', '10 saniye ileri sar', () => scrub.skip(10000), !previewable)}
            {kind === 'episode' && button('next', 'next', 'Sonraki bölüm', nextEpisode, !nextEpisode || status === 'expired')}
          </>}
          {live
            ? button('guide', 'guide', 'Mini rehber', () => openPanel('guide'), !canBrowse || status === 'expired')
            : button('volume', options.volume ? 'volume' : 'muted', 'Ses seviyesi', () => openPanel('volume'))}
          <ControlCaption key={measurementId} ref={caption} target={focusTarget} compact={compact}
            playLabel={playLabel} previewable={previewable}/>
          {!live && button('audio', 'audio', 'Ses parçaları', () => openPanel('audio'), terminal || waiting)}
          {!live && button('subtitles', 'subtitles', 'Altyazılar', () => openPanel('subtitles'), terminal || waiting)}
          {kind === 'episode' && button('episodes', 'episodes', 'Sezonlar ve bölümler', () => openPanel('episodes'))}
          {!audioOnly && !compact && <View style={styles.divider}/>}
          {audioOnly && button('volume', options.volume ? 'volume' : 'muted', 'Ses seviyesi', () => openPanel('volume'))}
          {!audioOnly && button('settings', 'settings', 'Oynatıcı ayarları', () => openPanel('settings'))}
          {!audioOnly && button('fullscreen', 'fullscreen', 'Tam ekran', fullscreen, terminal || waiting)}
          {button('back', 'back', 'Oynatıcıyı kapat', close)}
        </View>
      </View>
    </>}
    {(loading || terminal) && <View pointerEvents="none" style={styles.messageArea}>
      {loading && <ActivityIndicator color="#f6f6f8"/>}
      {(!buffering || live) && <Text accessibilityLiveRegion="polite" style={styles.message}>
        {status === 'opening' ? 'Açılıyor…' : messages[status]}
      </Text>}
    </View>}
    {panel === 'guide' && canBrowse && status !== 'expired' && <PlayerGuide
      channels={channels} channelIndex={channelIndex} chooseChannel={chooseChannel}
      guideFor={guideFor} requestGuide={requestGuide} close={closePanel}/>}
    {previewOpen && scrub.view && !terminal && <ScenePreview ref={preview} surface={surface} serial={serial}
      measurementId={measurementId} view={scrub.view} close={scrub.cancel} commit={scrub.commit}/>}
    {panel && panel !== 'guide' && !previewOpen && <PlayerPanel key={panel} mode={panel} close={closePanel} options={options} changeOptions={changeOptions}
      openPanel={openPanel} settingOrigin={settingOrigin} tracksDisabled={terminal || waiting}
      tracks={tracks} selectTrack={selectTrack} tracksLoading={tracksLoading} trackError={trackError}
      episodes={episodes} currentEpisode={currentEpisode} live={live}
      chooseEpisode={item => { closePanel(); chooseEpisode(item); }}/>}
  </View>;
}

const styles = StyleSheet.create({
  screen: {flex: 1, backgroundColor: '#000'},
  surface: StyleSheet.absoluteFill,
  heading: {flexDirection:'row', alignItems:'center', gap:10},
  marker: {width:3, height:18, backgroundColor:'#ff3455', borderRadius:2},
  title: {flex:1, color:'#fff', fontSize:18, lineHeight:23, fontWeight:'600', letterSpacing:-0.2,
    textShadowColor:'#0009', textShadowRadius:4},
  smallTitle: {fontSize:16, lineHeight:21},
  clock: {flexDirection:'row', alignItems:'center'},
  elapsed: {color:'#fff', fontWeight:'600', fontSize:13, fontVariant:['tabular-nums']},
  duration: {color:'#d3d4d9', fontSize:13, fontVariant:['tabular-nums']},
  messageArea: {...StyleSheet.absoluteFill, justifyContent: 'center', alignItems: 'center', gap: 10},
  message: {color: '#faf6fa', fontSize: 17, backgroundColor: 'rgba(16,12,17,0.76)', borderRadius: 8, paddingHorizontal: 14, paddingVertical: 8},
  bottom: {position: 'absolute', left: '4.5%', right: '4.5%', bottom: 26, gap: 15},
  narrow: {left: 24, right: 24, bottom: 19, gap: 10},
  shade: {position: 'absolute', bottom: 0, width: '100%', height: 267, maxHeight: '90%'},
  controls: {flexDirection: 'row', alignItems: 'center', gap: 9},
  tight: {gap: 4},
  control: {
    width: 40, height: 40, borderRadius: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'transparent',
  },
  compact: {width: 35, height: 35, flexShrink: 1},
  pill: {width: 138, gap: 7, backgroundColor:'#ffffff1a'},
  primary: {width:46, height:46, borderRadius:23, backgroundColor:'#ffffff2c'},
  halo: {position:'absolute', top:-6, bottom:-6, left:-6, right:-6, borderRadius:28, borderWidth:1.5, borderColor:'#ffffff78'},
  divider: {width:1, height:20, backgroundColor:'#ffffff42', marginHorizontal:5},
  mainIcon: {width:25, height:25},
  focused: {backgroundColor:'#fff', borderColor:'#fff'},
  icon: {width: 22, height: 22},
  arrow: {width: 13, height: 13},
  buttonLabel: {fontSize: 15, fontWeight: '700', flexShrink: 1},
  seconds: {position: 'absolute', fontSize: 8, fontWeight: '800', fontVariant: ['tabular-nums']},
  program: {gap: 14},
  compactProgram: {gap: 10},
  // A caption change must not affect the positions of the surrounding targets.
  captionSlot: {flex:1, flexDirection:'row', justifyContent:'center', alignItems:'center', gap:7},
  key: {width:21, height:18, borderWidth:1, borderColor:'#ffffff80', borderRadius:5, justifyContent:'center', alignItems:'center'},
  up: {width:13, height:13, tintColor:'#fff', transform:[{rotate:'180deg'}]},
  controlLabel: {flexShrink:1, textAlign: 'center', color: '#e1e2e6', fontSize: 13, fontWeight: '500'},
});
