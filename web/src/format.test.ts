import { describe, it, expect } from 'vitest';
import { needsFetch } from './format';
import type { Price } from './api';

const p: Price = {
  typical: 150000,
  rangeLow: null,
  rangeHigh: null,
  cheapestNow: null,
  sampleSize: null,
  windowHours: 24,
  fetchedAt: '2026-12-02T10:00:00Z',
  source: 'meowdb',
};

describe('needsFetch', () => {
  it('a MeowDB price is fresh for 15 minutes', () => {
    expect(needsFetch(p, new Date('2026-12-02T10:14:00Z'))).toBe(false);
    expect(needsFetch(p, new Date('2026-12-02T10:16:00Z'))).toBe(true);
  });
  it('never refetches a price set by hand', () => {
    expect(needsFetch({ ...p, source: 'manual', fetchedAt: '2026-11-01T00:00:00Z' }, new Date())).toBe(false);
  });
  it('fetches when there is no price', () => {
    expect(needsFetch(null, new Date())).toBe(true);
  });
});
