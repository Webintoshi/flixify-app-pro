import React, {useState} from 'react';
import {FlatList, Modal, StyleSheet, Text, TVFocusGuideView, View} from 'react-native';
import {Action, colors, Icon, TvControl} from './browseControls';

const labels = {
  volume: 'Ses seviyesi',
  audio: 'Ses parçaları',
  subtitles: 'Altyazılar',
  episodes: 'Sezonlar ve bölümler',
  settings: 'Oynatıcı ayarları',
};

const speeds = [0.75, 1, 1.25, 1.5, 2];
const rowHeight = 46;

function OptionList({rows, selected, shown, emptyMessage, choose, disabled}) {
  const selectedIndex = rows.findIndex(row => row.id === selected);
  return <FlatList
    data={rows}
    scrollAnimationEnabled={false}
    style={styles.list}
    keyExtractor={row => String(row.id)}
    initialScrollIndex={selectedIndex > 3 ? selectedIndex - 2 : undefined}
    getItemLayout={(_, index) => ({length: rowHeight, offset: index * rowHeight, index})}
    ListEmptyComponent={<Text style={styles.note}>{emptyMessage}</Text>}
    renderItem={({item}) => <TvControl label={item.title} selected={item.id === selected} disabled={disabled}
      preferred={shown && (item.id === selected || selectedIndex < 0 && item.id === rows[0]?.id)}
      style={focused => [styles.option, item.id === selected && styles.activeOption, focused && styles.optionFocus]}
      onPress={() => choose(item.id)}>
      <Text numberOfLines={1} style={styles.optionTitle}>{item.title}</Text>
      {item.id === selected && <Icon name="check" size={18}/>}
    </TvControl>}
  />;
}

export default function PlayerPanel({
  openPanel, settingOrigin, tracksDisabled, mode, close, options, changeOptions, tracks, selectTrack, tracksLoading, trackError, episodes, currentEpisode, chooseEpisode, live,
}) {
  const [shown, setShown] = useState(false);
  const setVolume = volume => changeOptions(previous => ({
    ...previous, volume, audibleVolume: volume > 0 ? volume : previous.audibleVolume,
  }));
  const episodeRows = mode === 'episodes' ? episodes : [];
  const trackRows = mode === 'audio'
    ? (tracks?.audio ?? []).map((track, i) => ({id: track.id, title: track.name || 'Ses ' + (i + 1)}))
    : [{id: -1, title: 'Altyazı kapalı'}, ...(tracks?.subtitles ?? []).map((track, i) => ({
      id: track.id, title: track.name || 'Altyazı ' + (i + 1),
    }))];
  const availableTracks = mode === 'audio' ? tracks?.audio?.length : tracks?.subtitles?.length;

  return <Modal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent
    onShow={() => setShown(true)} onRequestClose={close}>
    <View style={styles.overlay}>
      <TVFocusGuideView autoFocus trapFocusUp trapFocusDown trapFocusLeft trapFocusRight style={styles.panel}>
        <View style={styles.heading}>
          <Text style={styles.title} accessibilityRole="header">{labels[mode]}</Text>
          <Action label="Paneli kapat" icon="close" variant="quiet" onPress={close}/>
        </View>
        {mode === 'volume' && <>
          <View style={styles.meter}>
            <View style={styles.levelTrack}>
              <View style={[styles.levelFill, {width: options.volume + '%'}]}/>
            </View>
            <Text style={styles.level} accessibilityLiveRegion="polite">%{options.volume}</Text>
          </View>
          <View style={styles.settingsRow}>
            <Action title="Azalt" label="Sesi azalt" disabled={options.volume === 0}
              onPress={() => setVolume(Math.max(0, options.volume - 10))}/>
            <Action title={options.volume === 0 ? 'Sesi aç' : 'Sessize al'}
              preferred={shown} onPress={() => setVolume(options.volume === 0 ? options.audibleVolume : 0)}/>
            <Action title="Artır" label="Sesi artır" disabled={options.volume === 100}
              onPress={() => setVolume(Math.min(100, options.volume + 10))}/>
          </View>
        </>}
        {mode === 'settings' && <>
          {!live && <>
            <Text style={styles.note}>Oynatma hızı</Text>
            <View style={styles.settingsRow}>
              {speeds.map(speed => <Action variant="pill" key={speed} title={String(speed).replace('.', ',') + '×'}
                selected={options.speed === speed} style={options.speed === speed && styles.chosen} preferred={shown && options.speed === speed}
                onPress={() => changeOptions(previous => ({...previous, speed}))}/>)}
            </View>
          </>}
          {live && <>
            <Text style={styles.note}>Ses ve altyazı</Text>
            <View style={styles.settingsRow}>
              {['volume', 'audio', 'subtitles'].map(mode =>
                <Action key={mode} title={labels[mode]} disabled={mode !== 'volume' && tracksDisabled}
                  preferred={shown && settingOrigin === mode} onPress={() => openPanel(mode)}/>)}
            </View>
          </>}
          <Text style={styles.note}>Görüntü boyutu</Text>
          <View style={styles.settingsRow}>
            <Action variant="pill" title="Ekrana sığdır" selected={!options.fillScreen} style={!options.fillScreen && styles.chosen}
              preferred={shown && live && !settingOrigin && !options.fillScreen}
              onPress={() => changeOptions(previous => ({...previous, fillScreen: false}))}/>
            <Action variant="pill" title="Ekranı doldur" selected={options.fillScreen} style={options.fillScreen && styles.chosen}
              preferred={shown && live && !settingOrigin && options.fillScreen}
              onPress={() => changeOptions(previous => ({...previous, fillScreen: true}))}/>
          </View>
        </>}
        {mode === 'episodes' && <OptionList rows={episodeRows} selected={currentEpisode} shown={shown}
          emptyMessage="Bölüm bulunamadı." choose={id => {
            const episode = episodes.find(item => item.id === id);
            if (episode) chooseEpisode(episode);
          }}/>}
        {(mode === 'audio' || mode === 'subtitles') && <>
          {!tracks && tracksLoading && <Text style={styles.note}>Parçalar yükleniyor…</Text>}
          {tracks && <OptionList rows={availableTracks ? trackRows : []} shown={shown} disabled={tracksLoading}
            selected={mode === 'audio' ? tracks.audioId : tracks.subtitleId}
            emptyMessage={mode === 'audio' ? 'Ses parçası bulunamadı.' : 'Bu yayında altyazı bulunmuyor.'}
            choose={id => selectTrack(mode, id)}/>}
          {!!trackError && <Text style={styles.note} accessibilityLiveRegion="polite">{trackError}</Text>}
        </>}
      </TVFocusGuideView>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  overlay: {flex: 1, backgroundColor: '#05061042', justifyContent: 'flex-end', alignItems: 'flex-end', paddingHorizontal: 36, paddingBottom: 28, paddingTop: 28},
  panel: {
    width: 448, maxWidth: '100%', maxHeight: '100%', gap: 13, padding: 21,
    backgroundColor: '#10131bf9', borderColor: '#ffffff32', borderWidth: 1, borderRadius: 14,
  },
  heading: {flexDirection: 'row', justifyContent: 'space-between', gap: 10, alignItems: 'center'},
  title: {fontSize: 23, color: colors.text, fontWeight: '700', flexShrink: 1},
  list: {maxHeight: 274},
  option: {height: rowHeight, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 9},
  activeOption: {backgroundColor: '#2a2d37'},
  chosen: {backgroundColor: '#bb1234'},
  optionFocus: {backgroundColor: '#ad1734'},
  optionTitle: {flex: 1, color: colors.text, fontSize: 16, fontWeight: '600'},
  note: {color: colors.muted, fontSize: 14},
  meter: {flexDirection: 'row', alignItems: 'center', gap: 18},
  levelTrack: {flex: 1, height: 6, borderRadius: 3, backgroundColor: '#ffffff32'},
  levelFill: {height: 6, borderRadius: 3, backgroundColor: '#ff284c'},
  level: {color: colors.text, fontSize: 23, fontWeight: '700', fontVariant: ['tabular-nums']},
  settingsRow: {flexDirection: 'row', flexWrap: 'wrap', gap: 5},
});
