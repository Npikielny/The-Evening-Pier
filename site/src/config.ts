import { createContext, useContext } from 'react';
import { Document, parse, parseDocument } from 'yaml';
import text from '../../config.yml?raw';

export type Place = {
  id: string; name: string; latitude: number; longitude: number; width_km: number; cloud_limit?: number; about?: string;
};
export type Feed = { name: string; url: string };
export type Ship = { id: string; name: string; about: string; youtube_channel: string; website: string };
export type Config = {
  title: string;
  refresh: { time: string; timezone: string };
  look: { roundness: number; background: string };
  widgets: string[];
  places: Place[];
  satellite: { history_years: number };
  weather: { name: string; latitude: number; longitude: number; units: 'us' | 'metric' };
  photos: { per_day: number; instagram_accounts: string[]; instagram_posts: string[] };
  ships: Ship[];
  ocean_heat_regions: Record<string, [number, number, number, number]>;
  news: { keep_days: number; feeds: Feed[]; skip_words: string[] };
};

export const savedText: string = text;
export const savedConfig: Config = parse(text);

export const ConfigContext = createContext<Config>(savedConfig);
export const useConfig = () => useContext(ConfigContext);

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Change only the values that differ, so the notes in config.yml stay where they are. */
function apply(doc: Document, path: (string | number)[], before: unknown, after: unknown) {
  if (same(before, after)) return;
  if (Array.isArray(before) && Array.isArray(after) && before.length === after.length) {
    after.forEach((value, i) => apply(doc, [...path, i], before[i], value));
  } else if (before && after && typeof before === 'object' && typeof after === 'object' && !Array.isArray(before) && !Array.isArray(after)) {
    const old = before as Record<string, unknown>, next = after as Record<string, unknown>;
    for (const key of Object.keys(old)) if (next[key] === undefined) doc.deleteIn([...path, key]);
    for (const key of Object.keys(next)) if (next[key] !== undefined) apply(doc, [...path, key], old[key], next[key]);
  } else {
    doc.setIn(path, doc.createNode(after));
  }
}

export function writeConfig(source: string, next: Config): string {
  const doc = parseDocument(source);
  apply(doc, [], doc.toJS(), next);
  return doc.toString({ lineWidth: 0, flowCollectionPadding: false });
}

/** Problems that would break the site or the daily refresh, in plain words. */
export function findProblems(config: Config): string[] {
  const problems: string[] = [];
  const between = (value: number, low: number, high: number) => Number.isFinite(value) && value >= low && value <= high;
  for (const [i, place] of config.places.entries()) {
    const name = place.name.trim() || `Place ${i + 1}`;
    if (!place.name.trim()) problems.push(`${name} needs a name.`);
    if (!between(place.latitude, -80, 80)) problems.push(`${name} needs a latitude between -80 and 80.`);
    if (!between(place.longitude, -180, 180)) problems.push(`${name} needs a longitude between -180 and 180.`);
    if (!between(place.width_km, 1, 80)) problems.push(`${name} needs a width between 1 and 80 km.`);
  }
  if (!config.places.length) problems.push('Keep at least one satellite place.');
  if (!between(config.weather.latitude, -90, 90) || !between(config.weather.longitude, -180, 180)) problems.push('The weather place needs valid coordinates.');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(config.refresh.time)) problems.push('The refresh time needs to look like 05:30.');
  for (const feed of config.news.feeds) if (!feed.name.trim() || !/^https:\/\/\S+$/.test(feed.url)) problems.push('Each news feed needs a name and a link that starts with https://.');
  for (const post of config.photos.instagram_posts) if (!instagramPost(post)) problems.push(`This is not an Instagram post link: ${post || '(empty)'}`);
  if (!config.widgets.length) problems.push('Keep at least one card on the Home page.');
  return [...new Set(problems)];
}

export function instagramPost(link: string): string | null {
  const match = link.match(/^https:\/\/(?:www\.)?instagram\.com\/(?:[\w.]+\/)?(p|reel)\/([\w-]+)/);
  return match && `https://www.instagram.com/${match[1]}/${match[2]}/embed/`;
}

export function newPlaceId(name: string, taken: string[]): string {
  const base = name.normalize('NFD').replace(/[^\w\s-]/g, '').trim().toLowerCase().replace(/[\s_]+/g, '-').slice(0, 40) || 'place';
  let id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`;
  return id;
}
