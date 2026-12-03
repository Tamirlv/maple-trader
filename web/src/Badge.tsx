import type { Label } from './api';

/** Same colors as the scrolls in the game: 10% yellow, 60% brown, 100% blue, Chaos gray. */
const COLORS: Record<Label, { body: string; edge: string; cls: string }> = {
  '10%': { body: '#f0c24a', edge: '#b8862a', cls: 'b10' },
  '60%': { body: '#c0703c', edge: '#83451f', cls: 'b60' },
  '100%': { body: '#7fa8d8', edge: '#46709f', cls: 'b100' },
  Chaos: { body: '#9a9a9a', edge: '#5f5f5f', cls: 'bchaos' },
  Star: { body: '#b9c3cf', edge: '#5d6b7a', cls: 'bstar' },
  Crafting: { body: '#b48ee0', edge: '#6b4a99', cls: 'bcraft' },
};

const TITLES: Partial<Record<Label, string>> = { Star: 'Throwing star', Crafting: 'Crafting catalyst' };

/** A small round flask for crafting catalysts. */
function FlaskIcon({ body, edge }: { body: string; edge: string }) {
  return (
    <svg className="scroll-icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path d="M9.5 3h5M10.5 3v5.2a7 7 0 1 0 3 0V3" fill="none" stroke={edge} strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M7.2 14.5h9.6a5 5 0 0 1-9.6 0z" fill={body} stroke={edge} strokeWidth="1.1" strokeLinejoin="round" />
      <circle cx="12" cy="11.5" r="0.9" fill={edge} opacity="0.7" />
    </svg>
  );
}

/** A small four-point throwing star. */
function StarIcon({ body, edge }: { body: string; edge: string }) {
  return (
    <svg className="scroll-icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path d="M12 2l2.6 7.4L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6z" fill={body} stroke={edge} strokeWidth="1.3" strokeLinejoin="round" />
      <circle cx="12" cy="12" r="1.8" fill={edge} />
    </svg>
  );
}

/** A small rolled-scroll icon (drawn here; the game's own art isn't used). */
function ScrollIcon({ body, edge }: { body: string; edge: string }) {
  return (
    <svg className="scroll-icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path d="M6 4h11a3 3 0 0 1 0 6h-1v8a3 3 0 0 1-3 3H6a3 3 0 0 1 0-6h1V7a3 3 0 0 1-1-3z" fill={body} stroke={edge} strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M16 4a3 3 0 0 0 0 6M7 15a3 3 0 0 1 0 6" fill="none" stroke={edge} strokeWidth="1.3" />
      <path d="M9.5 9h4M9.5 12h4M9.5 15h3" stroke={edge} strokeWidth="1.1" strokeLinecap="round" opacity="0.7" />
    </svg>
  );
}

export function Badge({ label }: { label: Label }) {
  const c = COLORS[label];
  return (
    <span className={`badge ${c.cls}`} title={TITLES[label] ?? `${label} scroll`}>
      {label === 'Star' ? (
        <StarIcon body={c.body} edge={c.edge} />
      ) : label === 'Crafting' ? (
        <FlaskIcon body={c.body} edge={c.edge} />
      ) : (
        <ScrollIcon body={c.body} edge={c.edge} />
      )}
      {label}
    </span>
  );
}
