import React from 'react';
import {StyleSheet, Text, View} from 'react-native';

// A live slot represents schedule time, not a seekable media position.
// Only show a movable playhead when the decoder reports seek support.
export default function PlayerTimeline({start, end, width, seekable = false, live = false}) {
  return <View style={s.timeline} accessible accessibilityRole="progressbar"
    accessibilityLabel={live ? 'Program süresi' : 'Oynatma konumu'}
    accessibilityValue={{text: start + ' / ' + end}}>
    <Text numberOfLines={1} style={s.time}>{start}</Text>
    <View style={s.track}>
      <View style={[s.fill, {width}]}>
        {seekable && !live && <View style={s.head}/>}
      </View>
    </View>
    <Text numberOfLines={1} style={s.time}>{end}</Text>
  </View>;
}

const s = StyleSheet.create({
  timeline: {flexDirection: 'row', alignItems: 'center', gap: 14},
  time: {color: '#f4f5f9', fontSize: 14, fontWeight: '500', fontVariant: ['tabular-nums']},
  track: {flex: 1, height: 4, backgroundColor: '#ffffff52', borderRadius: 2},
  fill: {height: 4, backgroundColor: '#ff284c', borderRadius: 2, justifyContent: 'center'},
  head: {position: 'absolute', right: -5, height: 11, width: 11, borderRadius: 6, backgroundColor: '#fff'},
});
