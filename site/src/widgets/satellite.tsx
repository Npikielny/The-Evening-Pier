import { useRef, useState, type PointerEvent } from 'react';
import { useConfig, type Place } from '../config';
import { dataUrl, useData } from '../data';
import { longDate, monthYear } from '../dates';
import { Empty, Pill, usePlayer } from '../ui';
import type { Widget } from '.';

type Picture = { date: string; file: string };
type Listing = Record<string, { folder: string; newest: string | null }>;
type Archive = { latitude: number; longitude: number; width_km: number; pictures: Picture[] };
type Aerial = { folder: string; latitude: number; longitude: number; width_km: number; about: string; note: string; pictures: Picture[] };

const LAST_PLACE = 'last-place';

function distanceKm(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const east = (a.longitude - b.longitude) * Math.cos(a.latitude * Math.PI / 180);
  return Math.hypot(a.latitude - b.latitude, east) * 111.2;
}

/** Close-ups only fit places that still cover the spot they were taken. */
const closeUp = (place: Place, aerials: Aerial[]) => aerials.find((set) => distanceKm(place, set) < place.width_km / 2);

const isYear = (date: string) => date.length === 4;
const long = (date: string) => isYear(date) ? date : longDate(date);
const short = (date: string) => isYear(date) ? date : monthYear(date);
const wide = (km: number) => `The frame is about ${km < 3 ? km : Math.round(km)} km wide.`;

/** The place whose newest picture is the most recent. */
function freshest(places: Place[], listing: Listing) {
  return places.filter((place) => listing[place.id]?.newest)
    .sort((a, b) => listing[b.id].newest!.localeCompare(listing[a.id].newest!))[0];
}

function Card({ open }: { open: () => void }) {
  const { places } = useConfig(), listing = useData<Listing>('satellite/index.json');
  const found = listing.state === 'ready' ? listing.value : {}, star = freshest(places, found);
  const newest = (place: Place) => { const entry = found[place.id]; return entry?.newest ? dataUrl(`${entry.folder}/${entry.newest}.webp`) : null; };
  if (!star) return <button type="button" className="card space" onClick={open}><div className="label"><b>Satellite</b><span>{listing.state === 'loading' ? 'Loading…' : 'The first pictures arrive with the first daily refresh.'}</span></div></button>;
  const go = () => { sessionStorage.setItem(LAST_PLACE, star.id); open(); };
  return (
    <button type="button" className="card space" onClick={go}>
      <img className="cover" src={newest(star)!} alt={`Satellite picture of ${star.name}`} />
      <div className="label"><b>{star.name}</b><span>From space on {longDate(found[star.id].newest!)}</span></div>
      <div className="thumbs">{places.map((place) => newest(place) && <img key={place.id} className={place === star ? 'on' : ''} src={newest(place)!} alt={place.name} />)}</div>
    </button>
  );
}

function useZoom() {
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 }), drag = useRef<{ px: number; py: number; x: number; y: number; w: number; h: number } | null>(null);
  const keep = (zoom: number, x: number, y: number) => {
    const most = (zoom - 1) / (2 * zoom) * 100, clamp = (v: number) => Math.max(-most, Math.min(most, v));
    setView({ zoom, x: clamp(x), y: clamp(y) });
  };
  return {
    zoom: view.zoom, reset: () => setView({ zoom: 1, x: 0, y: 0 }),
    by: (step: number) => keep(Math.max(1, Math.min(4, view.zoom + step)), view.x, view.y),
    style: { transform: `scale(${view.zoom}) translate(${view.x}%, ${view.y}%)` },
    handlers: {
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        if (view.zoom === 1 || (event.target as Element).closest('button')) return;
        const box = event.currentTarget.getBoundingClientRect();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { px: event.clientX, py: event.clientY, x: view.x, y: view.y, w: box.width, h: box.height };
      },
      onPointerMove: (event: PointerEvent<HTMLElement>) => {
        const from = drag.current;
        if (from) keep(view.zoom, from.x + (event.clientX - from.px) / from.w * 100 / view.zoom, from.y + (event.clientY - from.py) / from.h * 100 / view.zoom);
      },
      onPointerUp: () => { drag.current = null; },
      onPointerCancel: () => { drag.current = null; },
    },
  };
}

function Viewer({ place, folder, archive, aerial }: { place: Place; folder: string | null; archive: Archive | null; aerial?: Aerial }) {
  const [close, setClose] = useState(!!aerial), [comparing, setComparing] = useState(false), zoom = useZoom();
  const sharp = close && !!aerial, pictures = sharp ? aerial.pictures : archive?.pictures ?? [];
  const player = usePlayer(pictures.length, sharp ? 1200 : 500), at = player.index, last = pictures.length - 1;
  const url = (picture: Picture) => dataUrl(`${sharp ? aerial.folder : folder}/${picture.file}`);
  const change = (next: boolean) => { setClose(next); setComparing(false); player.show(null); zoom.reset(); };
  const compare = () => { if (!comparing && at === last) player.show(Math.max(0, last - (sharp ? last : 12))); setComparing(!comparing); };
  const figure = (picture: Picture, newest = false) => (
    <figure className={`${comparing ? 'half' : ''} ${zoom.zoom > 1 ? 'grab' : ''}`} {...zoom.handlers}>
      <img src={url(picture)} alt={`${place.name}, ${long(picture.date)}`} draggable={false} style={zoom.style} />
      <figcaption className={newest ? 'newest' : ''}>{long(picture.date)}</figcaption>
      {!newest && <div className="zoom">
        <button type="button" aria-label="Zoom out" onClick={() => zoom.by(-1)} disabled={zoom.zoom === 1}>−</button>
        <button type="button" aria-label="Zoom in" onClick={() => zoom.by(1)} disabled={zoom.zoom === 4}>+</button>
      </div>}
    </figure>
  );
  return (
    <>
      <div className="row">
        <section className="cell big figures">
          {pictures.length ? <>{figure(pictures[at])}{comparing && figure(pictures[last], true)}</>
            : <Empty>Pictures of {place.name} are on the way. The home computer collects them the next time it checks for changes.</Empty>}
        </section>
        <section className="cell side panel between">
          <div>
            <h2 className="title">{place.name}</h2>
            <p>{sharp ? `${aerial.about} ${wide(aerial.width_km)}` : `${place.about ?? ''} ${wide(place.width_km)}`}</p>
            {aerial && <div className="choices">
              {([['Close-up', aerial.note, true], ['Satellite', 'A new clear picture every week or two', false]] as const).map(([name, note, value]) => (
                <button type="button" key={name} className={value === close ? 'on' : ''} aria-pressed={value === close} onClick={() => change(value)}><b>{name}</b>{note}</button>
              ))}
            </div>}
          </div>
          {pictures.length > 1 && <div className="time">
            <label htmlFor="sat-date">Go back in time</label>
            <input id="sat-date" type="range" min={0} max={last} value={at} aria-valuetext={long(pictures[at].date)} onChange={(event) => player.show(Number(event.target.value))} />
            <div className="buttons">
              <button type="button" className="round dark" onClick={player.toggle}>{player.playing ? 'Pause' : 'Play time-lapse'}</button>
              <button type="button" className="round yellow" aria-pressed={comparing} onClick={compare}>{comparing ? 'Stop comparing' : 'Compare to newest'}</button>
            </div>
          </div>}
        </section>
      </div>
      {pictures.length > 1 && <div className="strip">
        {pictures.map((picture, i) => (
          <button type="button" key={picture.date} className={i === at ? 'on' : ''} aria-pressed={i === at} aria-label={long(picture.date)} onClick={() => player.show(i)}
            ref={i === at ? (node) => { const strip = node?.parentElement; if (node && strip) strip.scrollLeft = node.offsetLeft - strip.offsetLeft - strip.clientWidth / 2 + node.clientWidth / 2; } : undefined}>
            <img src={url(picture)} alt="" loading="lazy" />{short(picture.date)}
          </button>
        ))}
      </div>}
    </>
  );
}

function Page() {
  const { places } = useConfig(), listing = useData<Listing>('satellite/index.json'), aerials = useData<Aerial[]>('aerial/index.json');
  const [picked, setPicked] = useState(() => sessionStorage.getItem(LAST_PLACE));
  const found = listing.state === 'ready' ? listing.value : {};
  const place = places.find(({ id }) => id === picked) ?? freshest(places, found) ?? places[0];
  const folder = found[place.id]?.folder ?? null, archive = useData<Archive>(folder && `${folder}/index.json`);
  if (listing.state === 'loading' || aerials.state === 'loading' || (folder && archive.state === 'loading')) return null;
  // Right after a move, the listing still points at the old spot until the next refresh.
  const current = archive.state === 'ready' && distanceKm(place, archive.value) < 0.05 && Math.abs(place.width_km - archive.value.width_km) < 0.01 ? archive.value : null;
  const sets = aerials.state === 'ready' ? aerials.value : [];
  return (
    <>
      <div className="places">{places.map((entry) => {
        const item = found[entry.id];
        return <Pill key={entry.id} on={entry === place} onClick={() => { sessionStorage.setItem(LAST_PLACE, entry.id); setPicked(entry.id); }}>
          {item?.newest && <img src={dataUrl(`${item.folder}/${item.newest}.webp`)} alt="" />}{entry.name}</Pill>;
      })}</div>
      <Viewer key={place.id} place={place} folder={folder} archive={current} aerial={closeUp(place, sets)} />
    </>
  );
}

export const satellite: Widget = { id: 'satellite', name: 'Satellite', Card, Page, wide: 'big' };
