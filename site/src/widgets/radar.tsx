import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useConfig } from '../config';
import { usePlayer } from '../ui';

type Frame = { time: number; url: string };
const STEP = 5 * 60_000;

/** Sharp US radar covers the last 50 minutes. Elsewhere, RainViewer covers two hours more coarsely. */
const inUS = (lat: number, lon: number) => lat > 24 && lat < 50 && lon > -126 && lon < -66;

function usFrames(): Frame[] {
  const now = Math.floor(Date.now() / STEP) * STEP;
  return Array.from({ length: 11 }, (_, i) => {
    const minutes = (10 - i) * 5, layer = minutes ? `nexrad-n0q-m${String(minutes).padStart(2, '0')}m` : 'nexrad-n0q';
    return { time: now - minutes * 60_000, url: `https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/${layer}/{z}/{x}/{y}.png?t=${now / STEP}` };
  });
}

async function worldFrames(): Promise<Frame[]> {
  const reply = await (await fetch('https://api.rainviewer.com/public/weather-maps.json')).json() as { host: string; radar: { past: { time: number; path: string }[] } };
  return reply.radar.past.map((frame) => ({ time: frame.time * 1000, url: `${reply.host}${frame.path}/256/{z}/{x}/{y}/2/1_1.png` }));
}

export default function Radar() {
  const { weather } = useConfig(), us = inUS(weather.latitude, weather.longitude);
  const box = useRef<HTMLDivElement>(null), layers = useRef<L.TileLayer[]>([]);
  const [map, setMap] = useState<L.Map | null>(null), [frames, setFrames] = useState<Frame[] | null>([]);
  const player = usePlayer(frames?.length ?? 0, 450, true);

  useEffect(() => {
    const made = L.map(box.current!, { center: [weather.latitude, weather.longitude], zoom: us ? 8 : 7, minZoom: 4, maxZoom: us ? 11 : 9, scrollWheelZoom: false });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { className: 'soft-map', attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(made);
    L.circleMarker([weather.latitude, weather.longitude], { radius: 8, color: '#fff', weight: 3, fillColor: '#ff5a3c', fillOpacity: 1 }).bindTooltip(weather.name).addTo(made);
    setMap(made);
    return () => { made.remove(); };
  }, [weather, us]);

  useEffect(() => {
    let current = true;
    const load = () => us ? setFrames(usFrames()) : worldFrames().then((list) => current && setFrames(list), () => current && setFrames(null));
    load();
    const timer = setInterval(load, STEP);
    return () => { current = false; clearInterval(timer); };
  }, [us]);

  useEffect(() => {
    if (!map || !frames) return;
    layers.current = frames.map(({ url }) => L.tileLayer(url, { opacity: 0, maxNativeZoom: us ? 11 : 7, zIndex: 10, attribution: us ? 'Radar: <a href="https://mesonet.agron.iastate.edu/">IEM</a>, NWS' : 'Radar: <a href="https://www.rainviewer.com/">RainViewer</a>' }));
    return () => layers.current.forEach((layer) => layer.remove());
  }, [map, frames, us]);

  // Load the frame on screen first; the others wait until someone plays or drags.
  useEffect(() => {
    if (!map) return;
    layers.current.forEach((layer, i) => {
      if ((i === player.index || player.playing) && !map.hasLayer(layer)) layer.addTo(map);
      layer.setOpacity(i === player.index ? 0.75 : 0);
    });
  }, [map, frames, player.index, player.playing]);

  const label = useMemo(() => {
    const frame = frames?.[player.index];
    if (!frame) return '';
    const time = new Date(frame.time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return player.index === frames.length - 1 ? `Latest, ${time}` : time;
  }, [frames, player.index]);

  return (
    <section className="panel stack fill">
      <div className="split wrap"><h2 className="title">Radar around {weather.name}</h2><strong>{frames ? label : 'Radar isn’t answering'}</strong></div>
      <div ref={box} className="map radar" role="region" aria-label={`Radar map around ${weather.name}`} />
      <div className="controls">
        <button type="button" className="round blue" onClick={player.toggle}>{player.playing ? 'Pause' : 'Play'}</button>
        <input type="range" min={0} max={Math.max(0, (frames?.length ?? 0) - 1)} value={player.index} onChange={(event) => player.show(Number(event.target.value))} aria-label="Radar time" style={{ accentColor: '#1f55d0' }} />
        {us && <div className="radar-key"><i /><span>Light</span><span>Heavy</span></div>}
      </div>
    </section>
  );
}
