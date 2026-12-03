import { describe, it, expect } from 'vitest';
import { matchesSearch } from './search';

const AXE = 'One-Handed Axe Attack 10%';

describe('matchesSearch', () => {
  it('treats hyphens and spaces the same', () => {
    expect(matchesSearch(AXE, 'one handed')).toBe(true);
    expect(matchesSearch(AXE, 'one-handed')).toBe(true);
    expect(matchesSearch('Two-handed Sword Attack 60%', 'two handed sword')).toBe(true);
  });

  it('ignores case and word order', () => {
    expect(matchesSearch(AXE, 'AXE one')).toBe(true);
  });

  it('matches word starts, so short forms work', () => {
    expect(matchesSearch('Hat Accuracy 10%', 'hat acc')).toBe(true);
    expect(matchesSearch('Overall Armor DEX 10%', 'ov dex')).toBe(true);
  });

  it('every word must match', () => {
    expect(matchesSearch(AXE, 'one handed sword')).toBe(false);
  });

  it('a number means that exact %', () => {
    expect(matchesSearch('Hat Accuracy 10%', 'hat 10')).toBe(true);
    expect(matchesSearch('Hat Accuracy 100%', 'hat 10')).toBe(false);
    expect(matchesSearch('Hat Accuracy 100%', 'hat 100%')).toBe(true);
    expect(matchesSearch('Hat Accuracy 60%', '60%')).toBe(true);
  });

  it('empty search matches everything', () => {
    expect(matchesSearch(AXE, '   ')).toBe(true);
  });
});
