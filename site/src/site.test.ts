import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { findProblems, instagramPost, newPlaceId, savedConfig, savedText, writeConfig } from './config';
import { dateRange, daysAgo, longDate } from './dates';
import { place } from './widgets/ocean-heat';
import { monthGrid, status, type Trip } from './widgets/ship-dates';
import { clock, forecastUrl, rainSentence, readForecast, splitDays, type Hour } from './widgets/weather-data';

describe('settings', () => {
  it('starts out valid', () => expect(findProblems(savedConfig)).toEqual([]));
  it('changes one value and keeps every note', () => {
    const next = structuredClone(savedConfig);
    next.places[1].latitude = 40.81;
    const text = writeConfig(savedText, next);
    expect(parse(text)).toEqual(next);
    const changed = text.split('\n').filter((line, i) => line !== savedText.split('\n')[i]);
    expect(changed).toEqual(['    latitude: 40.81']);
  });
  it('adds, removes and reorders', () => {
    const next = structuredClone(savedConfig);
    next.places = [next.places[2], { id: 'reef', name: 'Reef: "north"', latitude: -1.5, longitude: 2, width_km: 8 }];
    next.widgets = ['weather'];
    next.photos.instagram_posts = ['https://www.instagram.com/p/abc_-1/'];
    delete next.places[0].about;
    const text = writeConfig(savedText, next);
    expect(parse(text)).toEqual(next);
    expect(text).toContain('# Regions listed under the ocean heat map');
  });
  it('explains problems', () => {
    const next = structuredClone(savedConfig);
    next.places[0].latitude = NaN;
    next.news.feeds[0].url = 'http://x';
    next.photos.instagram_posts = ['https://evil.example/p/x'];
    expect(findProblems(next)).toHaveLength(3);
  });
  it('only embeds real Instagram posts', () => {
    expect(instagramPost('https://www.instagram.com/some.one/reel/AbC-1_/?x=1')).toBe('https://www.instagram.com/reel/AbC-1_/embed/');
    expect(instagramPost('https://instagram.com.evil.example/p/AbC')).toBeNull();
  });
  it('makes unique ids', () => expect([newPlaceId('Côte d’Azur', []), newPlaceId('A b', ['a-b'])]).toEqual(['cote-dazur', 'a-b-2']));
});

describe('dates', () => {
  it('formats', () => {
    expect(longDate('2026-12-21')).toBe('December 21, 2026');
    expect(dateRange('2026-07-19', '2026-08-13')).toBe('July 19 to August 13');
    expect(dateRange('2026-11-02', '2026-11-16')).toBe('November 2 to 16');
    expect([daysAgo('2026-12-31', '2027-01-01'), daysAgo('2026-12-28', '2027-01-01')]).toEqual(['Yesterday', '4 days ago']);
  });
});

describe('weather', () => {
  const forecast = readForecast(JSON.parse(readFileSync(new URL('../../tests/fixtures/forecast.json', import.meta.url), 'utf8')));
  it('starts at the current hour', () => {
    expect(forecast.hours[0].time).toBe('2026-12-27T17:00');
    expect(splitDays(forecast.hours).map((day) => day.name)).toEqual(['Next 24 hours', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']);
  });
  it('adds up the month', () => expect(forecast.month).toBeCloseTo(1.2));
  it('describes rain', () => {
    expect(rainSentence(forecast.hours, 0.01)).toBe('Rain from 10 PM to 3 AM, heaviest around 12 AM.');
    const dry = forecast.hours.map((hour): Hour => ({ ...hour, amount: 0, chance: 0 }));
    expect(rainSentence(dry, 0.01)).toBe('Dry for the next 24 hours.');
  });
  it('tells the time', () => expect([clock('2026-12-27T00:00'), clock('2026-12-27T16:34')]).toEqual(['12 AM', '4:34 PM']));
  it('follows the settings', () => {
    const metric = structuredClone(savedConfig);
    metric.weather = { ...metric.weather, latitude: -18.1, units: 'metric' };
    expect(forecastUrl(metric)).toContain('latitude=-18.1');
    expect(forecastUrl(metric)).not.toContain('fahrenheit');
  });
});

describe('ships', () => {
  const trip = (start: string, end: string, dives = true): Trip => ({ ship: 'n', code: start, name: '', start, end, dives, url: '' });
  it('knows what a ship is doing', () => {
    const trips = [trip('2027-05-01', '2027-05-20'), trip('2027-06-01', '2027-06-09', false)];
    expect(status(trips, '2027-05-03')).toMatchObject({ kind: 'diving', day: 3, days: 20 });
    expect(status(trips, '2027-06-09')).toMatchObject({ kind: 'at-sea', day: 9 });
    expect(status(trips, '2027-04-30')).toMatchObject({ kind: 'soon', wait: 1 });
    expect(status(trips, '2027-07-01')).toEqual({ kind: 'in-port' });
  });
  it('lays out a month', () => { const grid = monthGrid(2026, 10); expect([grid.length, grid[0], grid[29], grid[30]]).toEqual([35, 1, 30, 0]); });
});

it('places regions on a map that starts at 30°E', () => {
  const map = { west: 30, south: -60, north: 65 };
  expect(place([-94, -87, -4, 4], map).left).toBe(`${236 / 3.6}%`);
  expect(parseFloat(place([174, -172, -24, -14], map).width)).toBeCloseTo(14 / 3.6);
});
