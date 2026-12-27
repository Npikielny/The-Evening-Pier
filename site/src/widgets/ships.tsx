import { useState } from 'react';
import { useConfig, type Ship } from '../config';
import { useData } from '../data';
import { dateRange, daysAgo, localToday, longDate, MONTHS } from '../dates';
import { Embed, Out, Pill } from '../ui';
import type { Widget } from '.';
import { monthGrid, status, upcoming, type Trip } from './ship-dates';

type Video = { id: string; title: string; date: string };
type Listing = { videos: Record<string, Video[]>; expeditions: Trip[] };

const COLOURS = ['#1f55d0', '#e8603f', '#0f7f84', '#7a4fd0'];
const EMPTY: Listing = { videos: {}, expeditions: [] };

function useShips() {
  const { ships } = useConfig(), listing = useData<Listing>('ships/index.json');
  const { videos, expeditions } = listing.state === 'ready' ? listing.value : EMPTY, today = localToday();
  return { ships, videos, expeditions, today, state: (ship: Ship) => status(expeditions.filter((trip) => trip.ship === ship.id), today) };
}

function line(state: ReturnType<typeof status>) {
  switch (state.kind) {
    case 'diving': return `Diving now, day ${state.day} of ${state.days}`;
    case 'at-sea': return `At sea, day ${state.day} of ${state.days}`;
    case 'soon': return `Sails ${state.wait === 1 ? 'tomorrow' : `in ${state.wait} days`}`;
    default: return 'In port, no dates yet';
  }
}

function Card({ open }: { open: () => void }) {
  const { ships, state } = useShips(), live = ships.find((ship) => state(ship).kind === 'diving');
  return (
    <button type="button" className="card ships" onClick={open}>
      <div><small>Deep-sea ships</small><strong>{live ? `${live.name} is diving right now` : 'Watch robots explore the deep'}</strong>
        <ul>{ships.map((ship) => <li key={ship.id}><b>{ship.name}</b><span>{line(state(ship))}</span></li>)}</ul></div>
      <svg viewBox="0 0 400 120" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <path d="M95 44h170l-18 34H112z" fill="#ffffff" /><path d="M135 22h62v22h-62z" fill="#ffd95a" /><path d="M160 4h8v18h-8zM214 14h6v30h-6z" fill="#10292e" /><path d="M217 16l36 18" stroke="#10292e" strokeWidth="4" />
        <path d="M0 74q25-14 50 0t50 0 50 0 50 0 50 0 50 0 50 0 50 0v46H0z" fill="#0f7f84" /><path d="M253 34v58" stroke="#ffffff" strokeWidth="2.500" strokeDasharray="5 4" /><rect x="238" y="90" width="30" height="18" rx="7" fill="#ff8a70" /><circle cx="262" cy="99" r="4" fill="#ffffff" />
      </svg>
    </button>
  );
}

function Player({ ship, videos, state }: { ship: Ship; videos: Video[]; state: ReturnType<typeof status> }) {
  const [picked, setPicked] = useState<string | null>(null);
  const showing = picked ?? (state.kind === 'diving' ? 'live' : videos[0]?.id ?? 'live');
  const live = showing === 'live', video = videos.find(({ id }) => id === showing);
  return (
    <div className="row">
      <section className="cell big night">
        <Embed key={showing} className="screen" title={live ? `${ship.name} live video` : video?.title ?? ship.name}
          src={live ? `https://www.youtube.com/embed/live_stream?channel=${ship.youtube_channel}` : `https://www.youtube-nocookie.com/embed/${showing}?rel=0`} />
        <div className="split wrap">
          <div><h2 className="title">{live ? `${ship.name}, live` : video?.title}</h2>
            <p>{live ? (state.kind === 'diving' ? 'The picture may pause while the robot is on deck between dives.' : 'There is only a picture here while the ship is streaming.') : video && `Posted ${longDate(video.date)}`}</p></div>
          {live ? <Out className="round yellow" href={`https://www.youtube.com/channel/${ship.youtube_channel}/streams`}>All cameras on YouTube</Out>
            : <button type="button" className="round yellow" onClick={() => setPicked('live')}>Try the live feed</button>}
        </div>
      </section>
      <section className="cell side panel stack">
        <div><h2 className="title">{ship.name}</h2><p>{ship.about}</p></div>
        <div className={`status ${state.kind}`}><b>{line(state)}</b>{'trip' in state && <span>{state.trip!.name}, {dateRange(state.trip!.start, state.trip!.end)}</span>}</div>
        {videos.length > 0 && <div className="videos"><h3>Recent videos</h3>{videos.slice(0, 5).map((entry) => (
          <button type="button" key={entry.id} className={entry.id === showing ? 'on' : ''} aria-pressed={entry.id === showing} onClick={() => setPicked(entry.id)}><b>{entry.title}</b><span>{daysAgo(entry.date)}</span></button>
        ))}</div>}
        <Out href={ship.website}>{ship.name}’s website</Out>
      </section>
    </div>
  );
}

function Calendar({ ships, trips, today }: { ships: Ship[]; trips: Trip[]; today: string }) {
  const thisMonth = Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7)) - 1;
  // Open on the next month with something in it; if nothing is planned, on the last one with dives.
  const next = trips.find((trip) => trip.end >= today) ?? trips.filter((trip) => trip.dives).at(-1) ?? trips.at(-1);
  const [month, setMonth] = useState(() => next && !(next.start <= today && today <= next.end) ? Number(next.start.slice(0, 4)) * 12 + Number(next.start.slice(5, 7)) - 1 : thisMonth);
  const year = Math.floor(month / 12), name = `${MONTHS[month % 12]} ${year}`, prefix = `${year}-${String(month % 12 + 1).padStart(2, '0')}`;
  const shade = (trip: Trip) => COLOURS[Math.max(0, ships.findIndex((ship) => ship.id === trip.ship)) % COLOURS.length];
  const inYear = trips.filter((trip) => Number(trip.start.slice(0, 4)) === year || Number(trip.end.slice(0, 4)) === year);
  const inMonth = (trip: Trip) => trip.start.slice(0, 7) <= prefix && trip.end.slice(0, 7) >= prefix;
  const jump = (trip: Trip) => setMonth(Number(trip.start.slice(0, 4)) * 12 + Number(trip.start.slice(5, 7)) - 1);
  return (
    <section className="panel stack">
      <div className="split wrap">
        <h2 className="title">Expedition calendar</h2>
        <div className="legend">{ships.map((ship, i) => <span key={ship.id}><i style={{ background: COLOURS[i % COLOURS.length] }} />{ship.name}</span>)}</div>
      </div>
      {!upcoming(trips, today).length && !trips.some((trip) => trip.start <= today && today <= trip.end) && <p className="note">Neither ship has announced its next trips. New dates show up here as soon as they are posted. The last season is below.</p>}
      <div className="calendar">
        <div>
          <div className="split"><button type="button" className="step" aria-label="Previous month" onClick={() => setMonth(month - 1)}>‹</button><b aria-live="polite">{name}</b><button type="button" className="step" aria-label="Next month" onClick={() => setMonth(month + 1)}>›</button></div>
          <div className="grid">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => <span key={day} className="weekday">{day}</span>)}
            {monthGrid(year, month % 12).map((day, i) => {
              const date = `${prefix}-${String(day).padStart(2, '0')}`;
              return <div key={i} className={`${day ? '' : 'blank'} ${date === today ? 'today' : ''}`}>{day > 0 && <><span>{day}</span>{ships.map((ship) => {
                const trip = trips.find((entry) => entry.ship === ship.id && entry.start <= date && date <= entry.end);
                return <i key={ship.id} title={trip && `${ship.name}: ${trip.name}`} style={trip && { background: shade(trip) }} className={trip ? `${trip.start === date ? 'first' : ''} ${trip.end === date ? 'last' : ''}` : ''} />;
              })}</>}</div>;
            })}
          </div>
        </div>
        <ol className="trips">
          {inYear.length ? inYear.map((trip) => (
            <li key={trip.code} className={inMonth(trip) ? 'on' : ''}>
              <button type="button" onClick={() => jump(trip)}><i style={{ background: shade(trip) }} /><b>{trip.name}</b><span>{dateRange(trip.start, trip.end)}. {trip.dives ? 'Live dives.' : 'No live dives.'}</span></button>
              {trip.url.startsWith('https://') && <Out href={trip.url}>Details</Out>}
            </li>
          )) : <li className="none">Nothing on the calendar for {year} yet.</li>}
        </ol>
      </div>
    </section>
  );
}

function Page() {
  const { ships, videos, expeditions, today, state } = useShips(), [picked, setPicked] = useState<string | null>(null);
  const ship = ships.find(({ id }) => id === picked) ?? ships.find((entry) => state(entry).kind === 'diving') ?? ships[0];
  if (!ship) return null;
  return (
    <>
      <div className="places plain">{ships.map((entry) => <Pill key={entry.id} on={entry === ship} onClick={() => setPicked(entry.id)}>{entry.name}</Pill>)}</div>
      <Player key={ship.id} ship={ship} videos={videos[ship.id] ?? []} state={state(ship)} />
      <Calendar key={expeditions.length} ships={ships} trips={expeditions} today={today} />
    </>
  );
}

export const ships: Widget = { id: 'ships', name: 'Ships', Card, Page };
