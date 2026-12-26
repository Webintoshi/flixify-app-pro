"""In an isolated emulator build, launch the unmodified TV player with loopback media.

Run in clients/expo-tv before prebuild. Use adb reverse tcp:18733 tcp:18733
and an Android network-security config that trusts only the fixture cert for
localhost. Switch by KEYCODE_MEDIA_NEXT or launch via an explicit VIEW intent
with flixifytest://player/{movie,live,radio,episode}.
"""
import os
from pathlib import Path


def prepare():
    app = Path("src/App.jsx")
    if os.environ.get("GITHUB_ACTIONS") != "true" and Path("../../.git").exists():
        raise SystemExit("Run only on a disposable copy of clients/expo-tv.")
    if not app.is_file() or Path("android").exists():
        raise SystemExit("Run before prebuild in a clean clients/expo-tv copy.")

    source = Path("modules/flixify-player/android/src/main/java/vip/flixify/player/PlaybackSource.kt")
    text = source.read_text()
    # Preserve TLS, URI validation, session expiry and the player's redirect checks.
    for old, new in [
        ('setOf("montanaserver-alparslan.com", "montanaserver-kursad.com")', 'setOf("localhost")'),
        ('(authority == host || authority == "$host:443")', 'authority == "$host:18733"'),
    ]:
        if text.count(old) != 1:
            raise SystemExit("Unexpected PlaybackSource host or port policy.")
        text = text.replace(old, new)
    source.write_text(text)
    app.write_text(FIXTURE)


FIXTURE = """import React, {useEffect, useState} from 'react';
import {BackHandler, Linking, StatusBar, useTVEventHandler, View} from 'react-native';
import Player, {initialPlayerOptions} from './Player';
import {beginPlayback} from './timing';

const origin = 'https://localhost:18733';
const modes = ['movie', 'live', 'radio', 'episode'];
const start = Math.floor(Date.now() / 900000) * 900000 - 900000;
const channels = [
  ['Flixify Doğa', 'Gün Batımının Renkleri', 'Gecenin Kanatları', ''],
  ['Flixify Rota', 'Göller Yöresi', 'Dağların Ötesi', '-2'],
  ['Flixify Bilim', 'Gökyüzü Atlası', 'Yıldız Haritaları', '-3'],
  ['Flixify Haber', 'Günün Özeti', 'Hava Durumu', ''],
  ['Radyo Flixify', 'Akşam Kuşağı', 'Gece Yolculuğu', '-3'],
].map(([title, now, next, art], index) => {
  const end = start + (45 + 5 * index) * 60000;
  return {id:String(index + 1), title, country:'tr', kind:'live',
    liveCategory:index === 4 ? 'radio' : 'tv',
    guide:{now, next, start, end, nextStart:end, art:origin + '/backdrop' + art + '.jpg'}};
});
const guideFor = item => item.guide;
const episodes = ['Kıyıya Dönüş', 'Sisli Geçit', 'Şafak Vakti'].map((name, i) =>
  ({id:String(i+1), title:'S1 B' + (i+1) + ' · ' + name}));

export default function App() {
  const [play, setPlay] = useState(null);
  const [options, setOptions] = useState(initialPlayerOptions);
  function open(mode, index = 0, initialPositionMs = 0) {
    const live = mode === 'live' || mode === 'radio';
    const audioOnly = mode === 'radio';
    const kind = live ? 'live' : mode;
    const channelIndex = audioOnly ? channels.length - 1 : index;
    const title = live ? channels[channelIndex].title : mode === 'episode'
      ? 'Kuzey Yolu · ' + episodes[index].title : 'Gün Batımında Bir Yolculuk';
    setPlay({mode, index, channelIndex, title, kind, live, audioOnly, initialPositionMs,
      measurementId:beginPlayback(kind), expiresAt:Date.now() + 3600000,
      mediaType:live ? 'hls' : 'mp4',
      uri:origin + (audioOnly ? '/radio.m3u8' : live ? '/live.m3u8' : '/clip.mp4')});
  }
  useEffect(() => {
    function launch(url) {
      open(modes.find(mode => url === 'flixifytest://player/' + mode) || 'movie');
    }
    Linking.getInitialURL().then(launch);
    const subscription = Linking.addEventListener('url', event => launch(event.url));
    return () => subscription.remove();
  }, []);
  useTVEventHandler(event => {
    if (event.eventType === 'next' && Number(event.eventKeyAction) !== 0) {
      open(modes[(modes.indexOf(play?.mode) + 1) % modes.length]);
    }
  });

  if (!play) return null;
  const {mode, index, channelIndex, measurementId, live, ...source} = play;
  const chooseChannel = i => open(channels[i].liveCategory === 'radio' ? 'radio' : 'live', i);
  return <View style={{flex:1, backgroundColor:'#000'}}>
    <StatusBar hidden/>
    <Player key={live ? 'live' : measurementId} {...source} live={live} measurementId={measurementId}
      close={() => BackHandler.exitApp()} options={options} changeOptions={setOptions}
      renewPlayback={at => open(mode, index, at)}
      channels={channels} channelIndex={channelIndex} chooseChannel={chooseChannel} guideFor={guideFor}
      previousChannel={channelIndex > 0 ? () => chooseChannel(channelIndex - 1) : undefined}
      nextChannel={channelIndex < channels.length - 1 ? () => chooseChannel(channelIndex + 1) : undefined}
      episodes={episodes} currentEpisode={episodes[index]?.id}
      chooseEpisode={item => open('episode', episodes.indexOf(item))}
      nextEpisode={episodes[index+1] ? () => open('episode', index+1) : undefined}
      onDisplayed={() => console.info('FlixifyFixture displayed ' + mode + ' ' + measurementId)}/>
  </View>;
}
"""


if __name__ == "__main__":
    prepare()
