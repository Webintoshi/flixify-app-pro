// IDs label only categories returned by the signed-in member's Montana catalog.
export const channelCountries = [
  ['tr', 'Türkiye'], ['de','Almanya'], ['fr','Fransa'], ['nl','Hollanda'], ['gb','İngiltere'],
  ['us','ABD'], ['es','İspanya'], ['it','İtalya'], ['ru','Rusya'], ['pt','Portekiz'],
  ['arabic','Arapça'], ['kurdish','Kürtçe'], ['other','Diğer'],
];

export function findChannelText(value) {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').replace(/ı/g, 'i').toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

const domestic = new Set([1,3,4,5,6,7,8,9,10,89,129,189]);
const languages = {
  tr:'tr', turkiye:'tr', turkish:'tr', de:'de', almanya:'de', almanca:'de', fr:'fr', fransa:'fr',
  nl:'nl', hollanda:'nl', usa:'us', us:'us', uk:'gb', gb:'gb', ingiltere:'gb', es:'es',
  it:'it', italya:'it', ru:'ru', rusya:'ru', pt:'pt', arabic:'arabic', arapca:'arabic', kurtce:'kurdish',
};
export function channelCountry(group) {
  const id = Number(group.id);
  if (domestic.has(id)) return 'tr';
  if (id >= 54 && id <= 58) return 'de';
  if (id >= 59 && id <= 63) return 'fr';
  if (id >= 64 && id <= 68) return 'nl';
  const prefix = findChannelText(group.name.trim().split(/[\s|:•-]+/)[0]);
  return Object.prototype.hasOwnProperty.call(languages,prefix) ? languages[prefix] : 'other';
}

export const liveCategoryId = id => id === '129' ? 'radio' : id;
export const liveGroupId = category => category === 'radio' ? '129' : category;

// Same editorial order as the web home screen. Every card must also appear in
// this viewer's authorized response with its matching category.
const picks = [
  ['2980','1'], ['2677','1'], ['3124','3'], ['2982','1'], ['3275','1'], ['3031','1'],
  ['3161','1'], ['3165','1'], ['3126','3'], ['3128','3'], ['3059','3'], ['3034','4'],
];
export function popularChannels(pages) {
  const byId = new Map();
  for (const page of pages) for (const item of page.rows) {
    if (item.kind === 'live') byId.set(item.id, item);
  }
  return picks.map(([id, group]) => {
    const item = byId.get(id);
    return item?.categoryId === group ? item : null;
  }).filter(Boolean);
}
