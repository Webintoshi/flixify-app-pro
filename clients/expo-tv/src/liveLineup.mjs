import {finishCatalog, titleOrder} from './catalogWork.mjs';
import {projectLiveChannels} from './vendor/live-catalog-curation.ts';
import data from './liveLineupData.mjs';

export const channelCategories = [
  ['national', 'Ulusal'], ['news', 'Haber'], ['sports', 'Spor'], ['kids', 'Çocuk'],
  ['documentary', 'Belgesel'], ['music', 'Müzik'], ['local', 'Yerel'],
  ['themed', '7/24'], ['radio', 'Radyo'], ['adult', '+18'],
];
export const channelCountries = data.countryOrder.map(id => [id, data.countryTitles[id]]);

const fold = value => value.normalize('NFKD').replace(/\p{M}/gu, '').replace(/ı/g, 'i').toLowerCase();
const station = value => {
  const key = fold(value).replace(/[^\p{L}\p{N}]/gu, '');
  return data.stationNames[key] ?? key;
};
const positionByStation = new Map(Object.entries(data.referencePositions).map(([name, position]) => [station(name), position]));
const aliasByStation = new Map(Object.entries(data.aliases).map(([from, to]) => [station(from), station(to)]));
const national = new Set(['trt1','kanald','atv','showtv','now','startv','kanal7','tv8','beyaztv','cnbce','diyanettv','a2','teve2','tv85','trt2','360','tlc','dmax','trt4k']);
const news = new Set(['trthaber','cnnturk','ntv','ahaber','haberturk','sozcutv','halktv','tele1','tv100','24','tgrthaber','apara','ekoturk','bloomberght','ulusal1','ulusalkanal']);
const brands = { trt1:'TRT 1', startv:'Star TV', tv85:'TV8.5' };
const namedBein = ['beinsport1','beinsport2','beinsport3','beinsport4','beinsport5','beinsportmax1','beinsportmax2','beinsport4k'];
const fallbackPosition = { national:48.9, news:69.9, sports:94.9, documentary:117.9, kids:136.9, music:199.9, local:299.9 };
const adultGroup = /(?:^|[^\p{L}\p{N}])(?:xxx|adults?|yetiskin(?:ler)?|erotik|\+18|18\+)(?=$|[^\p{L}\p{N}])/u;

function identifyCountry(code, group, title) {
  const known = code === 'CO' ? 'latam' : code?.toLowerCase();
  if (data.countryOrder.includes(known)) return known;
  if (/^(?:arabic|arabia|middle east)(?:\W|$)/.test(group)) return 'arabic';
  if (/^(?:kurdish|ku)(?:\W|$)/.test(group)) return 'kurdish';
  if (/^(?:latin america|latam)(?:\W|$)/.test(group)) return 'latam';
  if (code) return 'other';
  if (/^(?:turkish|turkce|turkiye|turkey)(?:\W|$)/.test(group)) return 'tr';
  const prefix = /^(tr|de|fr|uk|gb|us|usa|it|es|pt|bg|gr|se|dk|ru|br|col|ku)(?=[\s•·|:\-])/i.exec(title.trim())?.[1].toLowerCase();
  return { uk:'gb', usa:'us', col:'latam', ku:'kurdish' }[prefix] ?? prefix ?? 'other';
}

function identifyCategory(group, name, title) {
  if (adultGroup.test(group)) return 'adult';
  if (national.has(name)) return 'national';
  if (/radyo|radio/.test(group)) return 'radio';
  if (/muzik|music/.test(group)) return 'music';
  if (/yoresel|yerel|local|regional/.test(group)) return 'local';
  if (/7\s*[/x]\s*24|sinema|cinema|yerli dizi|yabanci dizi|ambiyans/.test(group)) return 'themed';
  const text = group + ' ' + title;
  if (/belgesel|documenta(?:ry|ire)|nature|discovery|nat geo/.test(text)) return 'documentary';
  if (/cocuk|kids?|child|cartoon|nick(?:elodeon)?|minika|baby/.test(text)) return 'kids';
  if (news.has(name) || /haber|news|cnn|bbc world|bulten/.test(text)) return 'news';
  if (/spor|sport|futbol|football|bein|dazn|nfl|nba|laliga|liga de campeones|eurosport/.test(text)) return 'sports';
  return 'national';
}

function position(name, category, group) {
  const rank = positionByStation.get(aliasByStation.get(name) ?? name);
  if (rank !== undefined) return rank;
  if (category === 'sports') {
    const bein = namedBein.indexOf(name);
    if (bein >= 0) return 76 + (bein + 1) / 100;
    if (/^beinsport(?:max|plus)?\d+$/.test(name)) return 76.9;
    const tivibu = /^tivibusport?(\d+|4k)?$/.exec(name);
    if (tivibu) return 84 + (tivibu[1] === '4k' ? 0.9 : Number(tivibu[1] ?? 0) / 100);
    if (/^ssportplus\d+$/.test(name)) return 88.5;
    if (/^exxen(?:sports?)?\d+$/.test(name)) return 89.5;
    if (/^beinconne?ct|^beinconnet/.test(name)) return 91.5;
  }
  return /dini|religio|diyanet/.test(group) ? 247.5 : fallbackPosition[category] ?? 1000;
}

export function curateChannels(channels) {
  return finishCatalog(channelSteps(channels));
}

export function* channelSteps(channels) {
  let processed = 0;
  const general = [], grownup = [];
  for (const channel of channels) {
    if (++processed % 64 === 0) yield;
    const row = { ...channel, groupTitle: channel.category || '' };
    const destination = adultGroup.test(fold(row.groupTitle)) ? grownup : general;
    destination.push(row);
  }
  // Keep mature and general categories distinct when choosing each station's stream.
  const countryCodes = new Map();
  const project = rows => projectLiveChannels(rows, undefined, (row, description) => {
    countryCodes.set(row.id, description.countryCode);
  });
  const projections = [yield* project(grownup), yield* project(general)];
  const aliasesById = new Map();
  for (const { canonicalById } of projections) {
    for (const [id, canonical] of canonicalById) {
      if (++processed % 128 === 0) yield;
      if (id === canonical) continue;
      const aliases = aliasesById.get(canonical) ?? [];
      aliases.push(id);
      aliasesById.set(canonical, aliases);
    }
  }
  const ordered = [];
  for (const {items} of projections) for (const channel of items) {
    if (++processed % 16 === 0) yield;
    const name = station(channel.title);
    if (name === 'trt4k' || name.includes('sifirpanelbilgilendirme')) continue;
    const group = fold(channel.groupTitle);
    const country = identifyCountry(countryCodes.get(channel.id), group, channel.sourceTitle);
    const liveCategory = identifyCategory(group, name, fold(channel.title));
    ordered.push({
      ...channel, title: brands[name] ?? channel.title, country, liveCategory, aliases: aliasesById.get(channel.id),
      position: position(name, liveCategory, group),
    });
  }
  ordered.sort((left, right) => {
    if (left.country !== 'tr') return right.country === 'tr' ? 1 : 0;
    if (right.country !== 'tr') return -1;
    return left.position - right.position || titleOrder.compare(left.title, right.title) || Number(left.id) - Number(right.id);
  });
  return ordered;
}

export const findChannelText = value => fold(value).replace(/[^\p{L}\p{N}]/gu, '');
