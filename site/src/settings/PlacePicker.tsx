import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef, useState } from 'react';

type Spot = { latitude: number; longitude: number; width_km?: number };
type Found = { id: number; name: string; latitude: number; longitude: number; admin1?: string; country?: string };

const round = (value: number) => Math.round(value * 1e4) / 1e4;
const wrap = (longitude: number) => ((longitude + 180) % 360 + 360) % 360 - 180;

/** Corners of the ground a satellite picture will cover; it is always 4 wide by 3 tall. */
function frame({ latitude, longitude, width_km = 0 }: Spot): L.LatLngBoundsLiteral {
  const north = width_km * 3 / 8 / 111.2, east = width_km / 2 / (111.2 * Math.max(0.05, Math.cos(latitude * Math.PI / 180)));
  return [[latitude - north, longitude - east], [latitude + north, longitude + east]];
}

/** Type coordinates, search for a name, click the map, or drag the pin. */
export function PlacePicker({ value, onChange }: { value: Spot; onChange: (spot: { latitude: number; longitude: number }) => void }) {
  const box = useRef<HTMLDivElement>(null), parts = useRef<{ map: L.Map; pin: L.Marker; outline: L.Rectangle } | null>(null);
  const change = useRef(onChange);
  change.current = onChange;
  const [query, setQuery] = useState(''), [found, setFound] = useState<Found[] | null | 'failed'>(null);
  const valid = Math.abs(value.latitude) <= 85 && Math.abs(value.longitude) <= 180;

  useEffect(() => {
    const map = L.map(box.current!, { scrollWheelZoom: false }).setView([0, 0], 2);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
    const pin = L.marker([0, 0], { draggable: true, keyboard: false, icon: L.divIcon({ className: 'pin', iconSize: [28, 28] }) }).addTo(map);
    const outline = L.rectangle([[0, 0], [0, 0]], { color: '#10292e', weight: 3, fillColor: '#ffd95a', fillOpacity: 0.25, interactive: false }).addTo(map);
    const pick = ({ lat, lng }: L.LatLng) => change.current({ latitude: round(lat), longitude: round(wrap(lng)) });
    map.on('click', (event) => pick(event.latlng));
    pin.on('dragend', () => pick(pin.getLatLng()));
    parts.current = { map, pin, outline };
    return () => { parts.current = null; map.remove(); };
  }, []);

  useEffect(() => {
    if (!parts.current || !valid) return;
    const { map, pin, outline } = parts.current, at = L.latLng(value.latitude, value.longitude);
    pin.setLatLng(at);
    if (value.width_km && value.width_km > 0) {
      outline.setBounds(L.latLngBounds(frame(value)));
      if (!map.getBounds().contains(outline.getBounds()) || map.getZoom() < 7) map.fitBounds(outline.getBounds().pad(0.4), { animate: false });
    } else if (!map.getBounds().contains(at) || map.getZoom() < 7) map.setView(at, 9, { animate: false });
  }, [value.latitude, value.longitude, value.width_km, valid]);

  const search = async () => {
    if (!query.trim()) return;
    try {
      const reply = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name: query.trim(), count: '6', language: 'en' })}`);
      if (!reply.ok) throw new Error(String(reply.status));
      setFound((await reply.json()).results ?? []);
    } catch { setFound('failed'); }
  };
  const number = (key: 'latitude' | 'longitude') => (event: React.ChangeEvent<HTMLInputElement>) =>
    onChange({ latitude: value.latitude, longitude: value.longitude, [key]: event.target.value === '' ? NaN : Number(event.target.value) });

  return (
    <div className="picker">
      <form className="find" onSubmit={(event) => { event.preventDefault(); search(); }}>
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a town or village" aria-label="Find a town or village" />
        <button type="submit" className="round dark">Find</button>
      </form>
      {found === 'failed' && <p>The place search isn’t answering. You can still click the map or type coordinates.</p>}
      {Array.isArray(found) && <div className="found">
        {!found.length && <p>Nothing by that name. Try a larger town nearby, then drag the pin.</p>}
        {found.map((place) => <button type="button" key={place.id} onClick={() => { onChange({ latitude: round(place.latitude), longitude: round(place.longitude) }); setFound(null); }}>{[place.name, place.admin1, place.country].filter(Boolean).join(', ')}</button>)}
      </div>}
      <div ref={box} className="map" role="region" aria-label="Map. Click to move the place." />
      <div className="fields">
        <label>Latitude<input type="number" step="any" min={-85} max={85} value={Number.isNaN(value.latitude) ? '' : value.latitude} onChange={number('latitude')} /></label>
        <label>Longitude<input type="number" step="any" min={-180} max={180} value={Number.isNaN(value.longitude) ? '' : value.longitude} onChange={number('longitude')} /></label>
      </div>
    </div>
  );
}
