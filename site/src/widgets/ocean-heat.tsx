import { useState } from 'react';
import { dataUrl, useData } from '../data';
import { longDate, MONTHS } from '../dates';
import { Empty, usePlayer } from '../ui';
import type { Widget } from '.';

type Box = [number, number, number, number];
type Entry = { date: string; file: string; regions: Record<string, number> };
type Listing = { map: { west: number; south: number; north: number }; regions: Record<string, Box>; dates: Entry[] };

const colour = (v: number) => v >= 3 ? '#c8342f' : v > 0 ? '#ee8d6c' : v <= -3 ? '#1757ac' : '#6aabf1';
const deg = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}°`;
const url = (entry: Entry) => dataUrl(`ocean-heat/${entry.file}`);
const rank = (entry: Entry) => Object.entries(entry.regions).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));

export function headline(entry: Entry) {
  const [name, value] = rank(entry)[0], degrees = Math.round(Math.abs(value));
  return degrees ? `${name} waters are ${degrees}° ${value > 0 ? 'warmer' : 'cooler'} than usual` : 'Reef waters are close to normal';
}

/** Where a region sits on the map, in percent. The map can wrap around its own edge. */
export function place([west, east, south, north]: Box, map: Listing['map']) {
  const left = ((west - map.west) % 360 + 360) % 360 / 3.6, width = ((east - west) % 360 + 360) % 360 / 3.6, tall = map.north - map.south;
  return { left: `${left}%`, width: `${Math.min(width, 100 - left)}%`, top: `${(map.north - north) / tall * 100}%`, height: `${(north - south) / tall * 100}%` };
}

const useListing = () => { const listing = useData<Listing>('ocean-heat/index.json'); return listing.state === 'ready' && listing.value.dates.length ? listing.value : null; };

function Card({ open }: { open: () => void }) {
  const newest = useListing()?.dates.at(-1);
  return (
    <button type="button" className="card heat" onClick={open}>
      <div><small>Ocean heat</small><strong>{newest ? headline(newest) : 'The map arrives with the first daily refresh.'}</strong></div>
      {newest && <img src={url(newest)} alt="World map of ocean temperature compared with normal" />}
    </button>
  );
}

function Page() {
  const listing = useListing(), dates = listing?.dates ?? [], player = usePlayer(dates.length, 900), [picked, setPicked] = useState<string | null>(null);
  if (!listing) return <Empty>The map arrives with the first daily refresh.</Empty>;
  const entry = dates[player.index], ranked = rank(entry), region = picked && picked in entry.regions ? picked : ranked[0][0];
  const values = dates.map((date) => date.regions[region] ?? 0), high = Math.max(2, ...values), low = Math.min(0, ...values);
  const room = 14, below = low < 0 ? 8 : 0, y = (v: number) => room + (high - v) / (high - low) * (100 - room - below), box = listing.regions[region];
  return (
    <>
      <section className="panel stack">
        <div className="split wrap"><h2 className="title large">{headline(entry)}</h2><strong>{longDate(entry.date)}</strong></div>
        <div className="world"><img src={url(entry)} alt="World map of sea surface temperature compared with normal. Red is warmer, blue is cooler." />{box && <div style={place(box, listing.map)} />}</div>
        <div className="controls">
          <button type="button" className="round dark" onClick={player.toggle}>{player.playing ? 'Pause' : 'Play the year'}</button>
          <input type="range" min={0} max={dates.length - 1} value={player.index} onChange={(event) => player.show(Number(event.target.value))} aria-label="Month" aria-valuetext={longDate(entry.date)} />
          <div className="heat-key"><i /><span>5° cooler</span><span>Normal</span><span>5° warmer</span></div>
        </div>
      </section>
      <div className="row even">
        <section className="panel">
          <h2 className="title small">Furthest from normal, among reef regions</h2>
          <div className="ranking">{ranked.map(([name, value]) => (
            <button type="button" key={name} className={name === region ? 'on' : ''} aria-pressed={name === region} onClick={() => setPicked(name)}>
              <span>{name}</span><i><b style={{ width: `${Math.abs(value) / Math.max(Math.abs(ranked[0][1]), 0.1) * 100}%`, background: colour(value) }} /></i><span>{deg(value)}</span>
            </button>
          ))}</div>
        </section>
        <section className="panel stack">
          <h2 className="title small">{region} over the past year</h2>
          <div className="months">{dates.map((date, i) => {
            const v = values[i], month = Number(date.date.slice(5, 7)) - 1;
            return <button type="button" key={date.date} title={`${longDate(date.date)}: ${deg(v)}`} aria-label={`${longDate(date.date)}, ${deg(v)}`} aria-pressed={i === player.index} onClick={() => player.show(i)}>
              <span className="column">
                <i style={{ top: `${y(Math.max(v, 0))}%`, height: `${Math.max(1, Math.abs(v) / (high - low) * (100 - room - below))}%`, background: colour(v) }} />
                <em style={{ top: `${y(0)}%` }} />
                {i === player.index && <b style={{ top: `calc(${y(Math.max(v, 0))}% - 24px)` }}>{deg(v)}</b>}
              </span>{MONTHS[month].slice(0, 1)}
            </button>;
          })}</div>
          <p>Degrees Fahrenheit above or below the 1971–2000 average for the time of year. Corals start to bleach when water stays about 2° above its usual summer peak.</p>
        </section>
      </div>
    </>
  );
}

export const oceanHeat: Widget = { id: 'ocean-heat', name: 'Ocean heat', Card, Page };
