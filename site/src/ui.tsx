import { useEffect, useRef, useState, type ReactNode } from 'react';

export function Pill({ on, children, onClick, className = '' }: { on: boolean; children: ReactNode; onClick: () => void; className?: string }) {
  return <button type="button" className={`pill ${on ? 'on' : ''} ${className}`} aria-pressed={on} onClick={onClick}>{children}</button>;
}

/** Shown when a widget has no data yet, or a live source is not answering. */
export function Empty({ children }: { children: ReactNode }) {
  return <section className="panel empty"><p>{children}</p></section>;
}

/** Steps through frames 0..count-1, for time-lapses and radar. */
export function usePlayer(count: number, speed: number, loop = false) {
  const last = Math.max(0, count - 1);
  const [picked, setPicked] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const index = Math.min(picked ?? last, last);
  const at = useRef(index);
  at.current = index;
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      const next = at.current + 1;
      if (next > last) { if (loop) setPicked(0); else setPlaying(false); return; }
      setPicked(next);
      if (next === last && !loop) setPlaying(false);
    }, speed);
    return () => clearInterval(timer);
  }, [playing, last, speed, loop]);
  return {
    index, playing,
    show: (n: number | null) => { setPlaying(false); setPicked(n); },
    toggle: () => { if (!playing && index === last) setPicked(0); setPlaying(!playing); },
  };
}

/** An embedded page from another site, loaded only when it is near the screen. */
export function Embed({ src, title, className }: { src: string; title: string; className?: string }) {
  return <iframe src={src} title={title} className={className} loading="lazy" allowFullScreen
    allow="autoplay; encrypted-media; picture-in-picture; fullscreen" referrerPolicy="strict-origin-when-cross-origin" />;
}

export function Out({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return <a href={href} className={className} target="_blank" rel="noopener noreferrer">{children}</a>;
}
