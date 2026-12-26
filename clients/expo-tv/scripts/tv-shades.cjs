// Static UI gradients for the TV backdrop. Bake horizontal and lower fades
// into a single draw, at the same low resolution for every TV density.
// Regenerate with node scripts/tv-shades.cjs after npm ci.
const {writeFileSync} = require('node:fs');
const {join} = require('node:path');
const {PNG} = require('pngjs');

const width = 256, height = 128;
const side = [255,253,251,249,246,238,226,214,196,166,133,100,69,58,47,36,26];
const floor = [0,17,34,49,66,78,93,107,121,133,147,159,167,176,185,194,203];
function transmission(stops, t) {
  const position = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const i = Math.min(Math.floor(position), stops.length - 2);
  return 1 - (stops[i] + (stops[i + 1] - stops[i]) * (position - i)) / 255;
}
for (const [name, spans] of [['home', [.48, .2]], ['live', [.63]]]) {
  const image = new PNG({width, height});
  for (let y = 0; y < height; y++) {
    const bottom = spans.reduce((v, span) => v * transmission(floor, 1 - (1 - y / (height - 1)) / span), 1);
    for (let x = 0; x < width; x++) {
      const alpha = 255 * (1 - bottom * transmission(side, x / (width - 1)));
      image.data.set([9, 10, 14, Math.round(alpha)], (y * width + x) * 4);
    }
  }
  writeFileSync(join(__dirname, '../assets/browse', name + '-gradient.png'), PNG.sync.write(image));
}

// Keep the upper part of a video unobscured. Ease into the darker area
// behind titles and controls even when the video is almost white.
const player = new PNG({width: 2, height: 256});
const alpha = [0, 4, 15, 36, 64, 98, 136, 169, 191, 204, 214, 222, 230, 237, 241, 244, 246];
for (let y = 0; y < player.height; y++) {
  const opacity = Math.round(255 * (1 - transmission(alpha, y / (player.height - 1))));
  for (let x = 0; x < player.width; x++) {
    player.data.set([7, 9, 14, opacity], (y * player.width + x) * 4);
  }
}
writeFileSync(join(__dirname, '../assets/player/overlay.png'), PNG.sync.write(player));

// Radio has no video. A static waveform and two soft lights keep GPU work
// constant even when a station has no artwork.
const wave = new PNG({width: 960, height: 540});
for (let y = 0; y < wave.height; y++) {
  for (let x = 0; x < wave.width; x++) {
    const u = x / wave.width, v = y / wave.height;
    const glow = (cx, cy, radius) => Math.exp(-((u-cx)**2 + (v-cy)**2) / radius);
    const left = glow(.15,.32,.086), right = glow(.82,.54,.085);
    let lines = 0;
    for (let i = 0; i < 20; i++) {
      const center = .44 + Math.sin(8*u - 1 + i*.079)*(.12 + i*.002) + Math.sin(12*u+i*.15)*.046;
      lines = Math.max(lines, Math.max(0,1-Math.abs(v-center)*480) * (1-i/26));
    }
    lines *= Math.min(1, Math.abs(u-.5)*3.3);
    wave.data.set([12+58*left+32*right+85*lines,13+12*left+9*right+35*lines,
      25+33*left+62*right+65*lines,255].map(Math.round), (y*wave.width+x)*4);
  }
}
writeFileSync(join(__dirname, '../assets/player/radio.png'), PNG.sync.write(wave));

// Keep the middle of guide stills clear, with contrast for both text rows.
const card = new PNG({width:2, height:128});
const stops = [136,116,83,46,18,7,12,28,61,127,178,205,222,231,238,240];
for (let y = 0; y < card.height; y++) {
  const opacity = Math.round(255 * (1 - transmission(stops, y / (card.height - 1))));
  for (let x = 0; x < card.width; x++) {
    card.data.set([7, 9, 14, opacity], (y * card.width + x) * 4);
  }
}
writeFileSync(join(__dirname, '../assets/player/guide-shade.png'), PNG.sync.write(card));
