import { useMemo, useState, type ReactNode } from 'react';
import { findProblems, newPlaceId, savedConfig, savedText, writeConfig, type Config, type Place } from '../config';
import { Out } from '../ui';
import { WIDGETS } from '../widgets';
import { PlacePicker } from './PlacePicker';

type Props = { config: Config; onChange: (config: Config) => void };

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return <section className="panel stack"><div><h2 className="title">{title}</h2>{note && <p>{note}</p>}</div>{children}</section>;
}

const lines = (text: string) => text.split('\n').map((line) => line.trim()).filter(Boolean);

/** A box with one entry per line. It keeps what was typed, blank lines included. */
function Lines({ label, value, onChange, placeholder }: { label: string; value: string[]; onChange: (value: string[]) => void; placeholder?: string }) {
  const [text, setText] = useState(value.join('\n'));
  return <label>{label}<textarea rows={Math.max(2, Math.min(8, text.split('\n').length + 1))} value={text} placeholder={placeholder} spellCheck={false} onChange={(event) => { setText(event.target.value); onChange(lines(event.target.value)); }} /></label>;
}

function Places({ config, onChange }: Props) {
  const [open, setOpen] = useState<string | null>(config.places[0]?.id ?? null);
  const set = (places: Place[]) => onChange({ ...config, places });
  const update = (id: string, change: Partial<Place>) => set(config.places.map((place) => place.id === id ? { ...place, ...change } : place));
  const place = config.places.find(({ id }) => id === open);
  const add = () => {
    const from = place ?? config.weather, id = newPlaceId('New place', [...config.places, ...savedConfig.places].map((entry) => entry.id));
    set([...config.places, { id, name: '', latitude: from.latitude, longitude: from.longitude, width_km: 8 }]);
    setOpen(id);
  };
  return (
    <Section title="Satellite places" note="The yellow box is what each picture covers. After a move, the home computer collects a fresh set of pictures for the new spot.">
      <div className="places plain">
        {config.places.map((entry) => <button type="button" key={entry.id} className={`pill gray ${entry.id === open ? 'on' : ''}`} aria-pressed={entry.id === open} onClick={() => setOpen(entry.id)}>{entry.name || 'New place'}</button>)}
        <button type="button" className="pill add" onClick={add}>Add a place</button>
      </div>
      {place && <div className="editor" key={place.id}>
        <PlacePicker value={place} onChange={(spot) => update(place.id, spot)} />
        <div className="stack">
          <label>Name<input value={place.name} onChange={(event) => update(place.id, { name: event.target.value })} /></label>
          <label>How wide, in km<div className="slide"><input type="range" min={2} max={40} step={0.2} value={place.width_km} onChange={(event) => update(place.id, { width_km: Number(event.target.value) })} /><output>{place.width_km}</output></div></label>
          <label>Skip pictures with more cloud than<div className="slide"><input type="range" min={1} max={40} value={place.cloud_limit ?? 6} onChange={(event) => update(place.id, { cloud_limit: Number(event.target.value) })} /><output>{place.cloud_limit ?? 6}%</output></div></label>
          <label>Description<textarea rows={3} value={place.about ?? ''} onChange={(event) => update(place.id, { about: event.target.value })} /></label>
          <button type="button" className="round gray" disabled={config.places.length === 1} onClick={() => { const rest = config.places.filter((entry) => entry !== place); set(rest); setOpen(rest[0]?.id ?? null); }}>Remove this place</button>
        </div>
      </div>}
    </Section>
  );
}

function Cards({ config, onChange }: Props) {
  const set = (widgets: string[]) => onChange({ ...config, widgets });
  const move = (id: string, step: number) => { const list = [...config.widgets], at = list.indexOf(id); [list[at], list[at + step]] = [list[at + step], list[at]]; set(list); };
  const name = (id: string) => WIDGETS.find((widget) => widget.id === id)?.name ?? id;
  const hidden = WIDGETS.filter(({ id }) => !config.widgets.includes(id));
  return (
    <Section title="Cards and tabs">
      <ul className="order">{config.widgets.map((id, i) => (
        <li key={id}><b>{name(id)}</b>
          <button type="button" className="step" aria-label={`Move ${name(id)} up`} disabled={i === 0} onClick={() => move(id, -1)}>↑</button>
          <button type="button" className="step" aria-label={`Move ${name(id)} down`} disabled={i === config.widgets.length - 1} onClick={() => move(id, 1)}>↓</button>
          <button type="button" className="round gray" onClick={() => set(config.widgets.filter((entry) => entry !== id))}>Hide</button></li>
      ))}{hidden.map(({ id }) => <li key={id} className="hidden"><b>{name(id)}</b><button type="button" className="round yellow" onClick={() => set([...config.widgets, id])}>Show</button></li>)}</ul>
    </Section>
  );
}

function Save({ config, undo }: { config: Config; undo: () => void }) {
  const text = useMemo(() => writeConfig(savedText, config), [config]);
  const problems = findProblems(config), changed = JSON.stringify(config) !== JSON.stringify(savedConfig);
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async () => { try { await navigator.clipboard.writeText(text); setCopied(text); } catch { setCopied('failed'); } };
  if (!changed) return null;
  return (
    <section className="panel save" aria-live="polite">
      {problems.length ? <ul>{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>
        : <p>{copied === text ? <><b>Copied.</b> On GitHub, select everything in the file, paste, and press Commit changes.</>
          : copied === 'failed' ? 'Your browser blocked copying. Use the text under “See the settings file” instead.'
          : 'You’re previewing your changes. To keep them, copy the new settings and paste them into the settings file on GitHub.'}</p>}
      <div className="buttons">
        <button type="button" className="round gray" onClick={undo}>Undo all</button>
        <button type="button" className="round yellow" disabled={!!problems.length} onClick={copy}>{copied === text ? 'Copied' : '1. Copy new settings'}</button>
        {!problems.length && __REPOSITORY__ && <Out className="round dark" href={`https://github.com/${__REPOSITORY__}/edit/main/config.yml`}>2. Open the file on GitHub</Out>}
      </div>
      {!problems.length && <details><summary>See the settings file</summary><textarea readOnly rows={12} value={text} aria-label="New settings file" onFocus={(event) => event.target.select()} /></details>}
    </section>
  );
}

export default function Settings({ config, onChange }: Props) {
  const [round, setRound] = useState(0);
  const undo = () => { onChange(savedConfig); setRound(round + 1); };
  const { weather, look, refresh, photos, news } = config;
  return (
    // A new key after "Undo all" puts the text boxes back to the saved values.
    <div className="settings" key={round}>
      <Save config={config} undo={undo} />
      <Places config={config} onChange={onChange} />
      <Section title="Weather" note="The forecast and the radar follow this pin.">
        <div className="editor">
          <PlacePicker value={weather} onChange={(spot) => onChange({ ...config, weather: { ...weather, ...spot } })} />
          <div className="stack">
            <label>Name<input value={weather.name} onChange={(event) => onChange({ ...config, weather: { ...weather, name: event.target.value } })} /></label>
            <label>Units<select value={weather.units} onChange={(event) => onChange({ ...config, weather: { ...weather, units: event.target.value as 'us' | 'metric' } })}><option value="us">°F, mph, inches</option><option value="metric">°C, km/h, mm</option></select></label>
          </div>
        </div>
      </Section>
      <div className="row even">
        <Cards config={config} onChange={onChange} />
        <Section title="Look and timing">
          <label>Corner roundness<div className="slide"><input type="range" min={0} max={56} step={2} value={look.roundness} onChange={(event) => onChange({ ...config, look: { ...look, roundness: Number(event.target.value) } })} /><output>{look.roundness}</output></div></label>
          <label>Background<input type="color" value={look.background} onChange={(event) => onChange({ ...config, look: { ...look, background: event.target.value } })} /></label>
          <label>Daily refresh time ({refresh.timezone.split('/').at(-1)!.replace('_', ' ')})<input type="time" value={refresh.time} onChange={(event) => onChange({ ...config, refresh: { ...refresh, time: event.target.value } })} /></label>
        </Section>
      </div>
      <div className="row even">
        <Section title="Instagram" note="Accounts and posts appear on the Photos page in Instagram’s own frame.">
          <Lines label="Accounts, one per line" value={photos.instagram_accounts} placeholder="nikonsmallworld" onChange={(list) => onChange({ ...config, photos: { ...photos, instagram_accounts: list.map((name) => name.replace(/^@|^https:\/\/(www\.)?instagram\.com\/|\/.*$/g, '')).filter(Boolean) } })} />
          <Lines label="Links to single posts, one per line" value={photos.instagram_posts} placeholder="https://www.instagram.com/p/…" onChange={(list) => onChange({ ...config, photos: { ...photos, instagram_posts: list } })} />
        </Section>
        <Section title="Ocean news" note="Stories with any of the skipped words are left out.">
          <Lines label="Feeds, one per line: name, then link" value={news.feeds.map((feed) => `${feed.name} ${feed.url}`)} onChange={(list) => onChange({ ...config, news: { ...news, feeds: list.map((line) => { const cut = line.lastIndexOf(' '); return { name: line.slice(0, Math.max(0, cut)).trim(), url: line.slice(cut + 1) }; }) } })} />
          <Lines label="Words to skip, one per line" value={news.skip_words} onChange={(list) => onChange({ ...config, news: { ...news, skip_words: list } })} />
        </Section>
      </div>
    </div>
  );
}
