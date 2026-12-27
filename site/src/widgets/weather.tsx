import { lazy, Suspense, useMemo, useState } from 'react';
import { useConfig } from '../config';
import { useJson } from '../data';
import { Empty } from '../ui';
import type { Widget } from '.';
import { clock, describe, forecastUrl, isSnow, isWet, rainSentence, readForecast, splitDays, total, windFrom, type Forecast, type Hour } from './weather-data';

const Radar = lazy(() => import('./radar'));

function useForecast(): Forecast | 'loading' | 'missing' {
  const reply = useJson<Parameters<typeof readForecast>[0]>(forecastUrl(useConfig()));
  return useMemo(() => {
    if (reply.state !== 'ready') return reply.state;
    try { return readForecast(reply.value); } catch { return 'missing'; }
  }, [reply]);
}

function useUnits() {
  const us = useConfig().weather.units !== 'metric';
  return {
    enough: us ? 0.01 : 0.2, wind: us ? 'mph' : 'km/h', short: us ? 'in' : 'mm', snowShort: us ? 'in' : 'cm', tall: us ? 0.3 : 8,
    amount: (value: number) => us ? value.toFixed(2) : value.toFixed(1),
    depth: (value: number) => `${us ? value.toFixed(1) : Math.round(value)} ${us ? 'inches' : 'mm'}`,
  };
}

const deg = (value: number) => `${Math.round(value)}°`.replace('-', '−');

export function SkyIcon({ code, day, onBlue = false, size = 34 }: { code: number; day: boolean; onBlue?: boolean; size?: number }) {
  const cloudy = code >= 2, dull = code >= 3, light = day ? (onBlue ? '#ffd24a' : '#f2a600') : (onBlue ? '#d9d6ff' : '#8d86d8');
  const drop = onBlue ? '#a9cdff' : '#257de0';
  return (
    <svg width={size} height={size * 30 / 34} viewBox="0 0 34 30" role="img" aria-label={describe(code, day)}>
      {!dull && <path fill={light} d={day ? (cloudy ? 'M22 1a8 8 0 1 0 .01 0z' : 'M17 3a11 11 0 1 0 .01 0z') : (cloudy ? 'M27 1a7 7 0 1 0 5 10 6 6 0 0 1-5-10z' : 'M22 4a11 11 0 1 0 5 17 9 9 0 0 1-5-17z')} />}
      {cloudy && <path fill={onBlue ? '#ffffff' : '#8aa0ab'} d="M9 22a6 6 0 0 1 0-12 9 9 0 0 1 17-1 6.500 6.500 0 0 1 0 13z" />}
      {isWet(code) && <path fill="none" stroke={drop} strokeLinecap="round" strokeWidth={isSnow(code) ? 3.4 : 2.6} d={isSnow(code) ? 'M10 27h.01M17 27h.01M24 27h.01' : 'M11 25l-1 3M18 25l-1 3M25 25l-1 3'} />}
    </svg>
  );
}

function Card({ open }: { open: () => void }) {
  const { weather } = useConfig(), units = useUnits(), forecast = useForecast();
  if (typeof forecast === 'string') {
    return <button type="button" className="card weather" onClick={open}><strong>{weather.name}</strong><p className="summary">{forecast === 'loading' ? 'Getting the forecast…' : 'The weather service isn’t answering right now.'}</p></button>;
  }
  const { now, hours } = forecast, rain = total(hours.slice(0, 24));
  return (
    <button type="button" className="card weather" onClick={open}>
      <div className="split">
        <div><strong>{weather.name}</strong><div className="huge">{deg(now.temp)}</div></div>
        <SkyIcon code={now.code} day={now.day} onBlue size={112} />
      </div>
      <p className="summary">Feels like {deg(now.feels)}. {rainSentence(hours, units.enough)}{rain >= units.enough && ` About ${units.depth(rain)} in all.`}</p>
      <div className="chips">
        {[1, 3, 6, 9].map((n) => hours[n]).filter(Boolean).map((hour) => (
          <div key={hour.time}><span>{clock(hour.time)}</span><SkyIcon code={hour.code} day={hour.day} onBlue /><b>{deg(hour.temp)}</b><small>feels {deg(hour.feels)}</small><span className="chance">{hour.chance}%</span></div>
        ))}
      </div>
    </button>
  );
}

function Row({ label, hours, className = '', children }: { label: string; hours: Hour[]; className?: string; children: (hour: Hour) => React.ReactNode }) {
  return <tr className={className}><th scope="row">{label}</th>{hours.map((hour) => <td key={hour.time}>{children(hour)}</td>)}</tr>;
}

function Hourly({ hours }: { hours: Hour[] }) {
  const units = useUnits();
  const all = hours.flatMap((hour) => [hour.temp, hour.feels]), low = Math.min(...all) - 2, high = Math.max(...all) + 2;
  const line = (key: 'temp' | 'feels') => hours.map((hour, i) => `${i ? 'L' : 'M'}${i * 10 + 5} ${(100 - (hour[key] - low) / (high - low) * 100).toFixed(1)}`).join('');
  const tallest = Math.max(units.tall, ...hours.map((hour) => hour.amount));
  return (
    <div className="scroll">
      <table className="hourly" style={{ minWidth: 100 + hours.length * 44 }}>
        <thead><tr><td />{hours.map((hour) => <th scope="col" key={hour.time}>{clock(hour.time)}</th>)}</tr></thead>
        <tbody>
          <Row label="Sky" hours={hours}>{(hour) => <SkyIcon code={hour.code} day={hour.day} />}</Row>
          <tr className="lines" aria-hidden="true"><td /><td colSpan={hours.length}>
            <svg viewBox={`0 0 ${hours.length * 10} 100`} preserveAspectRatio="none"><path className="feels" d={line('feels')} /><path className="temp" d={line('temp')} /></svg>
          </td></tr>
          <Row label="Temperature" hours={hours} className="big">{(hour) => deg(hour.temp)}</Row>
          <Row label="Feels like" hours={hours}>{(hour) => deg(hour.feels)}</Row>
          <Row label="Chance" hours={hours} className="rule">{(hour) => <span className={hour.chance >= 20 ? 'wet' : 'dry'}>{hour.chance}%</span>}</Row>
          <Row label={`Amount, ${units.short}`} hours={hours} className="bars">{(hour) => hour.amount >= units.enough && <><span>{units.amount(hour.amount)}</span><i style={{ height: Math.max(4, hour.amount / tallest * 44) }} /></>}</Row>
          <Row label={`Wind, ${units.wind}`} hours={hours} className="rule light">{(hour) => Math.round(hour.wind)}</Row>
          <Row label="Humidity" hours={hours} className="light">{(hour) => `${Math.round(hour.humidity)}%`}</Row>
        </tbody>
      </table>
    </div>
  );
}

function Page() {
  const { weather } = useConfig(), units = useUnits(), forecast = useForecast(), [picked, setPicked] = useState(0);
  const radar = <Suspense fallback={<section className="panel grow" />}><Radar key={`${weather.latitude},${weather.longitude}`} /></Suspense>;
  if (typeof forecast === 'string') return <>{forecast === 'missing' && <Empty>The weather service isn’t answering right now. The radar comes from somewhere else and may still work.</Empty>}{radar}</>;
  const { now, hours } = forecast, days = splitDays(hours), day = days[Math.min(picked, days.length - 1)];
  const snow = total(hours.slice(0, 24), 'snow'), month = new Date(`${now.time.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
  return (
    <>
      <div className="row">
        <div className="cell big">{radar}</div>
        <section className="cell side panel blue">
          <div>
            <strong>{weather.name}, now</strong>
            <div className="temps"><div className="huge">{deg(now.temp)}</div><div><small>Feels like</small><b>{deg(now.feels)}</b></div></div>
            <p className="summary">{describe(now.code, now.day)}</p>
          </div>
          <div className="inset">
            <h2>Rain and snow</h2>
            <p>{rainSentence(hours, units.enough)}</p>
            <dl>
              <div><dt>Next 24 hours</dt><dd>{units.amount(total(hours.slice(0, 24)))} {units.short}</dd></div>
              {snow >= 0.1 && <div><dt>Snow, next 24 hours</dt><dd>{snow.toFixed(1)} {units.snowShort}</dd></div>}
              <div><dt>Through {days.at(-1)!.name}</dt><dd>{units.amount(total(hours))} {units.short}</dd></div>
              <div><dt>{month} so far</dt><dd>{units.amount(forecast.month)} {units.short}</dd></div>
            </dl>
          </div>
          <dl>
            <div><dt>Wind</dt><dd>{Math.round(now.wind)} {units.wind} from the {windFrom(now.from)}</dd></div>
            <div><dt>Humidity</dt><dd>{Math.round(now.humidity)}%</dd></div>
            <div><dt>Sun</dt><dd>{clock(forecast.sunrise)} to {clock(forecast.sunset)}</dd></div>
          </dl>
        </section>
      </div>
      <section className="panel stack">
        <div className="split wrap"><h2 className="title">Hour by hour</h2>
          <div className="legend"><span><i style={{ background: '#f47230' }} />Temperature</span><span><i style={{ background: '#257de0' }} />Feels like</span></div></div>
        <div className="days">
          {days.map((entry, i) => (
            <button type="button" key={entry.name + i} className={entry === day ? 'on' : ''} aria-pressed={entry === day} onClick={() => setPicked(i)}>
              <b>{entry.name}</b><strong>{deg(entry.hi)} / {deg(entry.lo)}</strong><span>Feels {deg(entry.feelsHi)} / {deg(entry.feelsLo)}</span>
              <span>{entry.snow >= 0.1 ? `${entry.snow.toFixed(1)} ${units.snowShort} snow` : entry.rain >= units.enough ? `${units.amount(entry.rain)} ${units.short} rain` : 'Dry'}</span>
            </button>
          ))}
        </div>
        <Hourly hours={day.hours} />
      </section>
    </>
  );
}

export const weather: Widget = { id: 'weather', name: 'Weather', Card, Page, wide: 'side' };
