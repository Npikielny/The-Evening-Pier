import { lazy, Suspense, useEffect, useState, type CSSProperties } from 'react';
import { ConfigContext, savedConfig } from './config';
import { useData } from './data';
import { localToday, longDate } from './dates';
import { Pill } from './ui';
import { WIDGETS } from './widgets';

const Settings = lazy(() => import('./settings/Settings'));

const readTab = () => location.hash.replace(/^#\/?/, '') || 'home';

function useTab() {
  const [tab, setTab] = useState(readTab);
  useEffect(() => {
    const onChange = () => { setTab(readTab()); window.scrollTo(0, 0); };
    addEventListener('hashchange', onChange);
    return () => removeEventListener('hashchange', onChange);
  }, []);
  return [tab, (id: string) => { location.hash = id === 'home' ? '/' : `/${id}`; }] as const;
}

type Status = { finished: string };

function Updated() {
  const status = useData<Status>('status.json');
  if (status.state !== 'ready') return null;
  const when = new Date(status.value.finished);
  const old = Date.now() - when.getTime() > 48 * 36e5;
  return <span>{old ? 'The home computer has not sent new data since ' : 'Updated '}{longDate(localToday(when))} at {when.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. </span>;
}

export function App() {
  const [config, setConfig] = useState(savedConfig);
  const [tab, go] = useTab();
  const widgets = config.widgets.flatMap((id) => WIDGETS.find((widget) => widget.id === id) ?? []);
  const open = widgets.find((widget) => widget.id === tab);
  const settings = tab === 'settings';

  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  useEffect(() => { document.title = open ? `${open.name}, ${config.title}` : config.title; }, [open, config.title]);
  useEffect(() => { document.body.style.background = config.look.background; }, [config.look.background]);

  // On a phone the tabs scroll sideways, so bring the chosen one into view.
  useEffect(() => { document.querySelector('nav .on')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, [tab]);

  const top = widgets.filter((widget) => widget.wide), rest = widgets.filter((widget) => !widget.wide);
  return (
    <ConfigContext value={config}>
      <div className="page" style={{ '--r': `${config.look.roundness}px` } as CSSProperties}>
        <header className="top">
          <h1>{today}</h1>
          <div className="bar">
            <nav aria-label="Dashboard sections">
              <Pill on={!open && !settings} onClick={() => go('home')}>Home</Pill>
              {widgets.map((widget) => <Pill key={widget.id} on={widget === open} onClick={() => go(widget.id)}>{widget.name}</Pill>)}
            </nav>
            <button type="button" className={`gear ${settings ? 'on' : ''}`} aria-label="Settings" aria-pressed={settings} onClick={() => go('settings')}>
              <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                <path d="M4 7h7M17 7h3M4 17h3M13 17h7" /><circle cx="14" cy="7" r="2.8" /><circle cx="10" cy="17" r="2.8" />
              </svg>
            </button>
          </div>
        </header>
        <main>
          {settings ? <Suspense fallback={null}><Settings config={config} onChange={setConfig} /></Suspense>
            : open ? <open.Page />
            : <>
                {top.length > 0 && <div className="row">{top.map(({ id, Card, wide }) => <div key={id} className={`cell ${wide}`}><Card open={() => go(id)} /></div>)}</div>}
                <div className="tiles">{rest.map(({ id, Card }) => <Card key={id} open={() => go(id)} />)}</div>
              </>}
        </main>
        <footer>
          <Updated />
          Satellite: contains modified Copernicus Sentinel data. Aerial photos: NOAA and the State of New Jersey. Ocean temperatures: NOAA OISST. Weather by <a href="https://open-meteo.com/">Open-Meteo.com</a>. Map data © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>. Radar: Iowa Environmental Mesonet, NWS and RainViewer.
        </footer>
      </div>
    </ConfigContext>
  );
}
