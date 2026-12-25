import {clock} from './programGuide.mjs';

// The guide is a preview. Only an explicit selection may change the stream.
export function guideSelection(channels, playingIndex, channelId) {
  const index = channels.findIndex(channel => channel.id === channelId);
  return index < 0 || index === playingIndex ? null : index;
}

export function slotTime(slot, at = Date.now()) {
  const {start, end} = slot ?? {};
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || at < start || at >= end) return null;
  return {
    range: clock(start) + ' – ' + clock(end),
    remaining: Math.ceil((end - at) / 60000),
    width: (at - start) * 100 / (end - start) + '%',
  };
}
