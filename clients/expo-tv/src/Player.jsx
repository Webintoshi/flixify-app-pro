import React, {useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {ActivityIndicator, AppState, Image, Pressable, StyleSheet, Text, View, useTVEventHandler, useWindowDimensions} from 'react-native';
import {requireNativeView} from 'expo';
import {TvControl} from './browseControls';
import ScenePreview from './ScenePreview';
import {canPreview, clock} from './scenePreview.mjs';
import PlayerTimeline from './PlayerTimeline';
import PlayerPanel from './PlayerPanel';
import PlayerGuide, {LiveInfo} from './PlayerGuide';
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
  const play = icon === 'play' || icon === 'pause' || icon === 'retry';
  const guide = icon === 'guide';
  const expanded = !compact && (play || guide);
  return <TvControl label={label} preferred={preferred} disabled={disabled} focusable={!disabled}
    onPress={onPress} onFocus={onFocus}
    style={focused => [styles.control, compact && styles.compact, expanded && styles.pill, play && styles.primary, focused && styles.focused]} {...props}>
    {focused => {
      const tintColor = focused ? '#101117' : '#fff';
      return <>
        <Image source={icons[icon]} accessible={false} resizeMode="contain"
          style={[styles.icon, {tintColor}]}/>
        {seconds && <Text accessible={false} style={[styles.seconds, {color: tintColor}]}>10</Text>}
        {expanded && <Text numberOfLines={1} style={[styles.buttonLabel, {color: tintColor}]}>
          {icon === 'pause' ? 'Duraklat' : label}
        </Text>}
        {expanded && guide && <Image source={require('../assets/browse/down.png')} accessible={false}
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
  const hasButtonText = !compact && (label === 'play' || label === 'guide');
  return <View style={styles.captionSlot} pointerEvents="none">
    <Text numberOfLines={1} style={styles.controlLabel}>
      {previewable && label === 'play' && !compact ? '↑  Sahne önizlemesi' : !hasButtonText && focusCaption}
    </Text>
  </View>;
});

function channelFocus(previous, canGoBack, canGoForward) {
  if ((previous === 'previous' && canGoBack) || (previous === 'next' && canGoForward)) return previous;
  return canGoForward ? 'next' : canGoBack ? 'previous' : 'play';
}

export default function Player({
  uri, title, kind, live, audioOnly, expiresAt, measurementId, previousChannel, nextChannel,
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
  const [request, setRequest] = useState({selection: measurementId, id: measurementId, attempt: 0, initialPositionMs: 0});
  const lastPosition = useRef(0);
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

  // Apply the new channel and its playback state in one commit. Keep the mounted
  // surface (including the retry key) and prefer the button that changed channel.
  if (request.selection !== measurementId) {
    const target = channelFocus(lastControl.current, previousChannel, nextChannel);
    progressRef.current = initialProgress;
    setRequest({selection: measurementId, id: measurementId, attempt: request.attempt, initialPositionMs: 0});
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
  const visible = terminal || waiting || buffering || (!immersive && (!canHide || showTools));

  const previewable = canPreview({live, audioOnly, status, progress});
  const previewOpen = panel === 'preview';
  const effectivePause = paused || previewOpen;

  function scheduleHide() {
    clearTimeout(timer.current);
    if (canHide) timer.current = setTimeout(() => setShowTools(false), 7000);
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
    if (panel) return;
    // Android may emit both ACTION_DOWN and ACTION_UP. Switch once on release.
    if (Number(event.eventKeyAction) === 0) return;
    if (event.eventType === 'up' && canPreview({live, audioOnly, status, progress: progressRef.current})) {
      reveal();
      openPanel('preview');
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
      preferred={!disabled && id === (terminal ? (status === 'expired' ? 'back' : 'play') : focusTarget)}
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
    if (panel === 'preview' && (terminal || !progress.seekable)) closePanel();
  }, [panel, canBrowse, status, terminal, progress.seekable]);

  function closePanel() {
    trackOperation.current++;
    if (live && ['volume', 'audio', 'subtitles'].includes(panel)) {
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
    const initialPositionMs = !live && status === 'error' ? lastPosition.current : 0;
    lastPosition.current = initialPositionMs;
    progressRef.current = initialProgress;
    setRequest({selection: measurementId, id: beginPlayback(kind), attempt: request.attempt + 1, initialPositionMs});
    setShowTools(true);
    setImmersive(false);
    setStatus('opening');
    setPaused(false);
    setProgress(initialProgress);
    setFocusTarget('play');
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
    if (!visible || (panel && !previewOpen)) return;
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
    if (nativeEvent.measurementId === request.id) handle(nativeEvent);
  };

  const video = useMemo(() => (
    <SurfaceBoundary key={request.attempt} onFailure={() => setStatus('error')}>
      <PlayerSurface ref={surface} source={uri} paused={effectivePause} expiresAt={expiresAt} audioOnly={audioOnly} style={styles.surface}
        measurementId={request.id} initialPositionMs={request.initialPositionMs}
        volume={options.volume} speed={options.speed} fillScreen={options.fillScreen}
        onPlaybackState={current(event => setStatus(event.state))}
        onFirstData={current(() => firstData(request.id))}
        onFirstFrame={current(() => {
          if (displayed.current === request.id) return;
          displayed.current = request.id;
          firstFrame(request.id);
          callbacks.current?.onDisplayed?.();
        })}
        onStartup={current(event => startupStages(request.id, event))}
        onPreview={current(event => preview.current?.receive(event))}
        onRecovered={current(event => recovered(request.id, event.elapsedMs))}
        onProgress={current(event => callbacks.current?.reportProgress(event))}/>
    </SurfaceBoundary>
  ), [request, uri, effectivePause, expiresAt, audioOnly, options.volume, options.speed, options.fillScreen]);

  return <View style={styles.screen}>
    {video}
    {!visible && !panel && <Pressable accessibilityLabel="Oynatıcı kontrollerini göster" accessibilityRole="button"
      hasTVPreferredFocus focusable style={StyleSheet.absoluteFill} onPress={reveal}/>}
    {visible && !panel && <>
      <Image source={shade} accessible={false} pointerEvents="none" resizeMode="stretch" style={styles.shade}/>
      <View style={[styles.bottom, compact && styles.narrow]}>
        {live
          // Cache only the small static programme strip while the overlay is
          // visible. Video, full-screen shade and buttons stay outside it.
          ? <View renderToHardwareTextureAndroid style={compact ? styles.compactProgram : styles.program}>
              <LiveInfo channel={channel} title={title} guide={channel && guideFor?.(channel)}
                paused={paused} terminal={terminal} compact={compact}/>
            </View>
          : <>
            <View style={styles.heading}>
              <Text style={styles.eyebrow}>{kind === 'episode' ? 'DİZİ' : 'FİLM'}{paused && !terminal ? '   ·   DURAKLATILDI' : ''}{compact && previewable ? '    ↑ Sahne önizlemesi' : ''}</Text>
              <Text numberOfLines={2} style={[styles.title, compact && styles.smallTitle]}>{title}</Text>
            </View>
            {progress.durationMs > 0 && <PlayerTimeline start={clock(progress.positionMs)} end={clock(progress.durationMs)}
              width={Math.max(0, Math.min(100, progress.positionMs * 100 / progress.durationMs)) + '%'}
              seekable={progress.seekable}/>}
          </>}
        <View style={[styles.controls, compact && styles.tight]}>
          {terminal
            ? button('play', 'retry', 'Tekrar aç', restart, status === 'expired')
            : button('play', paused ? 'play' : 'pause', playLabel, () => setPaused(value => !value))}
          {live ? <>
            {button('previous', 'previous', 'Önceki kanal', previousChannel, !previousChannel)}
            {button('next', 'next', 'Sonraki kanal', nextChannel, !nextChannel)}
          </> : <>
            {button('rewind', 'rewind', '10 saniye geri sar', () => surface.current?.seekBy(-10), !progress.seekable || terminal)}
            {button('forward', 'forward', '10 saniye ileri sar', () => surface.current?.seekBy(10), !progress.seekable || terminal)}
            {kind === 'episode' && button('next', 'next', 'Sonraki bölüm', nextEpisode, !nextEpisode || status === 'expired')}
          </>}
          {live
            ? button('guide', 'guide', 'Mini rehber', () => openPanel('guide'), !canBrowse || status === 'expired')
            : button('volume', options.volume ? 'volume' : 'muted', 'Ses seviyesi', () => openPanel('volume'))}
          <ControlCaption key={request.id} ref={caption} target={focusTarget} compact={compact}
            playLabel={playLabel} previewable={previewable}/>
          {!live && button('audio', 'audio', 'Ses parçaları', () => openPanel('audio'), terminal || waiting)}
          {!live && button('subtitles', 'subtitles', 'Altyazılar', () => openPanel('subtitles'), terminal || waiting)}
          {kind === 'episode' && button('episodes', 'episodes', 'Sezonlar ve bölümler', () => openPanel('episodes'))}
          {button('settings', 'settings', 'Oynatıcı ayarları', () => openPanel('settings'))}
          {button('fullscreen', 'fullscreen', 'Tam ekran', fullscreen, terminal || waiting)}
          {button('back', 'back', 'Oynatıcıyı kapat', close)}
        </View>
      </View>
    </>}
    {(waiting || buffering || terminal) && <View pointerEvents="none" style={styles.messageArea}>
      {(waiting || buffering) && <ActivityIndicator color="#f6f6f8"/>}
      <Text accessibilityLiveRegion="polite" style={styles.message}>{status === 'opening' ? title + ' açılıyor…' : messages[status]}</Text>
    </View>}
    {panel === 'guide' && canBrowse && status !== 'expired' && <PlayerGuide
      channels={channels} channelIndex={channelIndex} chooseChannel={chooseChannel}
      guideFor={guideFor} requestGuide={requestGuide} close={closePanel}/>}
    {previewOpen && !terminal && <ScenePreview ref={preview} surface={surface} serial={serial}
      measurementId={request.id} initial={progress.positionMs} duration={progress.durationMs}
      close={closePanel} onSeek={positionMs => {
        lastPosition.current = positionMs;
        progressRef.current = {...progressRef.current, positionMs};
      }}/>}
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
  heading: {gap: 3},
  eyebrow: {fontSize: 13, fontWeight: '700', letterSpacing: 1.4, color: '#e1e2e7'},
  title: {color: '#fff', fontSize: 31, lineHeight: 37, fontWeight: '700', letterSpacing: -0.6, textShadowColor: '#000', textShadowRadius: 5},
  smallTitle: {fontSize: 24, lineHeight: 29},
  messageArea: {...StyleSheet.absoluteFill, justifyContent: 'center', alignItems: 'center', gap: 10},
  message: {color: '#faf6fa', fontSize: 17, backgroundColor: 'rgba(16,12,17,0.76)', borderRadius: 8, paddingHorizontal: 14, paddingVertical: 8},
  bottom: {position: 'absolute', left: 36, right: 36, bottom: 25, gap: 14},
  narrow: {left: 24, right: 24, bottom: 19, gap: 10},
  shade: {position: 'absolute', bottom: 0, width: '100%', height: 312, maxHeight: '90%'},
  controls: {flexDirection: 'row', alignItems: 'center', gap: 9},
  tight: {gap: 4},
  control: {
    width: 43, height: 43, borderRadius: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#ffffff19',
  },
  compact: {width: 35, height: 35, flexShrink: 1},
  pill: {width: 139, gap: 7},
  primary: {backgroundColor: '#da1238'},
  focused: {backgroundColor: '#fff'},
  icon: {width: 22, height: 22},
  arrow: {width: 13, height: 13},
  buttonLabel: {fontSize: 15, fontWeight: '700', flexShrink: 1},
  seconds: {position: 'absolute', fontSize: 8, fontWeight: '800', fontVariant: ['tabular-nums']},
  program: {gap: 14},
  compactProgram: {gap: 10},
  // A caption change must not affect the positions of the surrounding targets.
  captionSlot: {flex: 1, alignSelf: 'stretch'},
  controlLabel: {...StyleSheet.absoluteFill, textAlignVertical: 'center', textAlign: 'center', color: '#f4f4f6', fontSize: 14, fontWeight: '500'},
});
