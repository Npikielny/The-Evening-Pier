import type { Config } from '../config';

export type Hour = {
  time: string; temp: number; feels: number; chance: number; amount: number; snow: number; wind: number; humidity: number; code: number; day: boolean;
};
export type Forecast = {
  now: { time: string; temp: number; feels: number; humidity: number; code: number; day: boolean; wind: number; from: number };
  hours: Hour[]; // starts at the current hour
  month: number; // rain and melted snow since the 1st
  sunrise: string; sunset: string;
};

type Reply = {
  current: Record<string, number> & { time: string };
  hourly: Record<string, (number | null)[]> & { time: string[] };
  daily: Record<string, (number | null)[]> & { time: string[]; sunrise: string[]; sunset: string[] };
};

export function forecastUrl({ weather }: Config) {
  const us = weather.units !== 'metric';
  const query = new URLSearchParams({
    latitude: String(weather.latitude), longitude: String(weather.longitude), timezone: 'auto', past_days: '31', forecast_days: '7',
    current: 'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day,wind_speed_10m,wind_direction_10m',
    hourly: 'temperature_2m,apparent_temperature,relative_humidity_2m,precipitation_probability,precipitation,snowfall,weather_code,is_day,wind_speed_10m',
    daily: 'sunrise,sunset,precipitation_sum',
    ...(us && { temperature_unit: 'fahrenheit', wind_speed_unit: 'mph', precipitation_unit: 'inch' }),
  });
  return `https://api.open-meteo.com/v1/forecast?${query}`;
}

export function readForecast({ current, hourly, daily }: Reply): Forecast {
  const at = (key: string, i: number) => hourly[key][i] ?? 0;
  const hour = current.time.slice(0, 13), today = current.time.slice(0, 10);
  const first = hourly.time.findIndex((time) => time.startsWith(hour));
  if (first < 0) throw new Error('The forecast does not cover the current hour');
  const hours = hourly.time.slice(first).map((time, n): Hour => {
    const i = first + n;
    return {
      time, temp: at('temperature_2m', i), feels: at('apparent_temperature', i), chance: at('precipitation_probability', i),
      amount: at('precipitation', i), snow: at('snowfall', i), wind: at('wind_speed_10m', i), humidity: at('relative_humidity_2m', i),
      code: at('weather_code', i), day: at('is_day', i) === 1,
    };
  });
  // Whole days from the daily totals, and today only up to now.
  const past = daily.time.reduce((sum, day, i) => day.slice(0, 7) === today.slice(0, 7) && day < today ? sum + (daily.precipitation_sum[i] ?? 0) : sum, 0);
  const soFar = hourly.time.reduce((sum, time, i) => time.startsWith(today) && i <= first ? sum + at('precipitation', i) : sum, 0);
  const d = daily.time.indexOf(today);
  return {
    now: {
      time: current.time, temp: current.temperature_2m, feels: current.apparent_temperature, humidity: current.relative_humidity_2m,
      code: current.weather_code, day: current.is_day === 1, wind: current.wind_speed_10m, from: current.wind_direction_10m,
    },
    hours, month: past + soFar, sunrise: daily.sunrise[d], sunset: daily.sunset[d],
  };
}

export const isSnow = (code: number) => (code >= 71 && code <= 77) || code === 85 || code === 86;
export const isWet = (code: number) => code >= 51;

export function describe(code: number, day: boolean) {
  if (code === 0) return day ? 'Sunny' : 'Clear';
  if (code === 1) return day ? 'Mostly sunny' : 'Mostly clear';
  if (code === 2) return 'Partly cloudy';
  if (code === 3) return 'Cloudy';
  if (code <= 48) return 'Fog';
  if (code <= 55) return 'Drizzle';
  if (code === 56 || code === 57 || code === 66 || code === 67) return 'Freezing rain';
  if (code <= 65) return 'Rain';
  if (isSnow(code)) return 'Snow';
  if (code <= 82) return 'Showers';
  return 'Thunderstorms';
}

export function clock(time: string) {
  const hour = Number(time.slice(11, 13)), minute = time.slice(14, 16);
  return `${hour % 12 || 12}${minute === '00' ? '' : ':' + minute} ${hour < 12 ? 'AM' : 'PM'}`;
}

const WINDS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
export const windFrom = (degrees: number) => WINDS[Math.round(degrees / 45) % 8];

export const total = (hours: Hour[], key: 'amount' | 'snow' = 'amount') => hours.reduce((sum, hour) => sum + hour[key], 0);

/** One sentence about the next 24 hours, such as "Rain from 8 PM to 1 AM, heaviest around 10 PM." */
export function rainSentence(hours: Hour[], enough: number): string {
  const next = hours.slice(0, 24);
  const wet = next.map((hour) => hour.amount >= enough && hour.chance >= 20);
  const start = wet.indexOf(true);
  if (start < 0) return Math.max(...next.map((hour) => hour.chance)) >= 30 ? 'A slight chance of rain or snow in the next 24 hours.' : 'Dry for the next 24 hours.';
  let end = start; // gaps of up to two dry hours count as the same rain
  for (let i = start; i < next.length && i - end <= 3; i++) if (wet[i]) end = i;
  const spell = next.slice(start, end + 1);
  const snowy = spell.filter((hour) => isSnow(hour.code)).length;
  const kind = snowy === 0 ? 'Rain' : snowy > spell.length * 0.7 ? 'Snow' : 'Rain and snow';
  const peak = spell.reduce((most, hour) => hour.amount > most.amount ? hour : most);
  const later = wet.lastIndexOf(true) > end ? ' More later.' : '';
  const from = start === 0 ? `${kind} until` : `${kind} from ${clock(spell[0].time)} to`;
  const until = hours[start + spell.length] ? clock(hours[start + spell.length].time) : clock(spell.at(-1)!.time);
  return `${from} ${until}${spell.length > 2 ? `, heaviest around ${clock(peak.time)}` : ''}.${later}`;
}

export type Day = { name: string; hours: Hour[]; hi: number; lo: number; feelsHi: number; feelsLo: number; rain: number; snow: number };

/** "Next 24 hours", then each following calendar day. */
export function splitDays(hours: Hour[]): Day[] {
  const dates = [...new Set(hours.map((hour) => hour.time.slice(0, 10)))].slice(1);
  const groups: [string, Hour[]][] = [['Next 24 hours', hours.slice(0, 24)],
    ...dates.map((date): [string, Hour[]] => [
      new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }), hours.filter((hour) => hour.time.startsWith(date))])];
  return groups.map(([name, list]) => {
    const temps = list.map((hour) => hour.temp), feels = list.map((hour) => hour.feels);
    return { name, hours: list, hi: Math.max(...temps), lo: Math.min(...temps), feelsHi: Math.max(...feels), feelsLo: Math.min(...feels), rain: total(list), snow: total(list, 'snow') };
  });
}
