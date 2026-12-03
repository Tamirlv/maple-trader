import { describe, it, expect } from 'vitest';
import { toLabel, toDisplayName } from '../src/naming.js';
import { defaultDb } from '../src/store.js';

const map = defaultDb().settings.labelMap;

describe('toLabel', () => {
  it('maps the mesos.watch suffixes to success %', () => {
    expect(toLabel('Hat Accuracy Scroll: Greater', map)).toBe('10%');
    expect(toLabel('Hat Accuracy Scroll: Intermediate', map)).toBe('60%');
    expect(toLabel('Hat Accuracy Scroll: Lesser', map)).toBe('100%');
    expect(toLabel('Earring DEX Scroll: Chaos', map)).toBe('Chaos');
  });

  it('uses the given map, so settings can override', () => {
    expect(toLabel('Hat Accuracy Scroll: Greater', { ...map, Greater: '60%' })).toBe('60%');
  });

  it('throws on an unknown suffix', () => {
    expect(() => toLabel('Weird Scroll', map)).toThrow('unknown scroll suffix: Weird Scroll');
  });
});

describe('toDisplayName', () => {
  it('drops " Scroll" and the suffix, appends the label', () => {
    expect(toDisplayName('Overall Armor DEX Scroll: Greater', '10%')).toBe('Overall Armor DEX 10%');
    expect(toDisplayName('Hat Accuracy Scroll: Chaos', 'Chaos')).toBe('Hat Accuracy Chaos');
  });
});
