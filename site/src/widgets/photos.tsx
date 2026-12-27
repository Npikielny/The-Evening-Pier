import { useState } from 'react';
import { instagramPost, useConfig } from '../config';
import { useData } from '../data';
import { daysAgo } from '../dates';
import { Embed, Empty, Out } from '../ui';
import type { Widget } from '.';

type Photo = { id: string; title: string; about: string; artist: string; licence: string; licence_url: string; page: string; image: string; source: string; shown?: string };
type Listing = { date: string; today: Photo[]; earlier: Photo[] };

const useToday = () => { const listing = useData<Listing>('photos/index.json'); return listing.state === 'ready' && listing.value.today.length ? listing.value : null; };

function Card({ open }: { open: () => void }) {
  const listing = useToday(), photo = listing?.today[0];
  if (!photo) return <button type="button" className="card space photo" onClick={open}><div className="label"><b>Photos</b><span>The first one arrives with the first daily refresh.</span></div></button>;
  return (
    <button type="button" className="card space photo" onClick={open}>
      <img className="cover" src={photo.image} alt={photo.about || photo.title} />
      <div className="label"><b>{photo.title}</b><span>{photo.artist}</span></div>
    </button>
  );
}

function Credit({ photo }: { photo: Photo }) {
  return <p className="credit">
    <Out href={photo.page}>{photo.artist}</Out>
    {photo.licence && <>, {photo.licence_url ? <Out href={photo.licence_url}>{photo.licence}</Out> : photo.licence}</>}
    {photo.source && <>, from {photo.source}</>}
  </p>;
}

function Instagram() {
  const { instagram_accounts: accounts, instagram_posts: posts } = useConfig().photos;
  const frames = [
    ...accounts.map((name) => ({ name: `@${name}`, src: `https://www.instagram.com/${encodeURIComponent(name)}/embed/` })),
    ...posts.flatMap((link, i) => { const src = instagramPost(link); return src ? [{ name: `Instagram post ${i + 1}`, src }] : []; }),
  ];
  // One a day gets the spot next to the photo.
  const day = Math.floor(Date.now() / 864e5), [step, setStep] = useState(0);
  if (!frames.length) return null;
  const frame = frames[(day + step) % frames.length];
  return (
    <section className="cell side panel stack insta">
      <div className="split"><h2 className="title">{frame.name}</h2>{frames.length > 1 && <button type="button" className="round yellow" onClick={() => setStep(step + 1)}>Next</button>}</div>
      <Embed key={frame.src} src={frame.src} title={`${frame.name} on Instagram`} />
    </section>
  );
}

function Page() {
  const listing = useToday(), [at, setAt] = useState<string | null>(null);
  const all = listing ? [...listing.today, ...listing.earlier] : [], photo = all.find(({ id }) => id === at) ?? all[0];
  const today = listing?.today ?? [];
  return (
    <>
      <div className="row">
        {photo ? <section className="cell big night">
          <Out href={photo.page} className="shot"><img src={photo.image} alt={photo.about || photo.title} /></Out>
          <div className="split wrap">
            <div><h2 className="title">{photo.title}</h2><Credit photo={photo} />{photo.about && <p>{photo.about}</p>}</div>
            {today.length > 1 && <button type="button" className="round yellow" onClick={() => setAt(today[(today.indexOf(photo) + 1) % today.length].id)}>Show another</button>}
          </div>
        </section> : <div className="cell big"><Empty>The first photos arrive with the first daily refresh.</Empty></div>}
        <Instagram />
      </div>
      {!!listing?.earlier.length && <section className="panel">
        <h2 className="title small">Already shown, so they won’t come up again</h2>
        <div className="seen">{listing.earlier.map((entry) => (
          <button type="button" key={entry.id} onClick={() => { setAt(entry.id); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
            <img src={entry.image} alt="" loading="lazy" /><b>{entry.title}</b><span>{entry.shown && daysAgo(entry.shown)}</span>
          </button>
        ))}</div>
      </section>}
    </>
  );
}

export const photos: Widget = { id: 'photos', name: 'Photos', Card, Page };
