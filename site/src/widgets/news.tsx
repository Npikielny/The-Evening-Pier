import { useState } from 'react';
import { useData } from '../data';
import { daysAgo, localToday } from '../dates';
import { Empty, Out, Pill } from '../ui';
import type { Widget } from '.';

type Story = { title: string; summary: string; link: string; source: string; date: string; topic: string };

const COLOURS = ['#ffd95a', '#ffffff', '#ff9d86', '#8fd0f5', '#ffffff', '#b9ead0'];
const useStories = () => { const listing = useData<{ stories: Story[] }>('news/index.json'); return listing.state === 'ready' ? listing.value.stories : []; };

function Card({ open }: { open: () => void }) {
  const story = useStories()[0];
  return (
    <button type="button" className="card news" onClick={open}>
      <div><small>Ocean news</small><strong>{story?.title ?? 'Stories arrive with the first daily refresh.'}</strong></div>
      <svg viewBox="0 0 400 190" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><path d="M186 190C192 150 192 118 178 96 150 92 112 84 92 44c34-4 74 4 104 34 30-30 70-38 104-34-20 40-58 48-86 52-14 22-14 54-8 94z" fill="#10292e" /><path d="M196 78c30-30 70-38 104-34-20 40-58 48-86 52-6 9-9 20-10 32z" fill="#2b5560" /><path d="M0 150q25-18 50 0t50 0 50 0 50 0 50 0 50 0 50 0 50 0V190H0z" fill="#23a3a0" /><path d="M-25 168q25-16 50 0t50 0 50 0 50 0 50 0 50 0 50 0 50 0 50 0V190H-25z" fill="#0f7f84" /></svg>
    </button>
  );
}

function Page() {
  const stories = useStories(), [topic, setTopic] = useState('All');
  if (!stories.length) return <Empty>Stories arrive with the first daily refresh.</Empty>;
  const topics = ['All', ...['Wildlife', 'Reefs', 'Deep sea', 'Ocean'].filter((name) => stories.some((story) => story.topic === name))];
  const shown = stories.filter((story) => topic === 'All' || story.topic === topic).slice(0, 24);
  return (
    <>
      <div className="places plain">{topics.map((name) => <Pill key={name} on={name === topic} onClick={() => setTopic(name)}>{name === 'Ocean' ? 'Everything else' : name}</Pill>)}</div>
      <div className="stories">{shown.map((story, i) => (
        <article key={story.link} style={{ background: COLOURS[i % COLOURS.length] }}>
          <div><h2><Out href={story.link}>{story.title}</Out></h2>{story.summary && <p>{story.summary}</p>}</div>
          <footer>{story.source}, {daysAgo(localToday(new Date(story.date)))}</footer>
        </article>
      ))}</div>
    </>
  );
}

export const news: Widget = { id: 'news', name: 'Ocean news', Card, Page };
