import type { Label } from './types.js';

function split(sourceName: string): { base: string; suffix: string | null } {
  const i = sourceName.lastIndexOf(': ');
  if (i === -1) return { base: sourceName, suffix: null };
  return { base: sourceName.slice(0, i), suffix: sourceName.slice(i + 2) };
}

/** "Hat Accuracy Scroll: Greater" -> "10%" (via the settings label map). */
export function toLabel(sourceName: string, labelMap: Record<string, Label>): Label {
  const { suffix } = split(sourceName);
  const label = suffix === null ? undefined : labelMap[suffix];
  if (!label) throw new Error(`unknown scroll suffix: ${sourceName}`);
  return label;
}

/** "Overall Armor DEX Scroll: Greater" + "10%" -> "Overall Armor DEX 10%". */
export function toDisplayName(sourceName: string, label: Label): string {
  const base = split(sourceName).base.replace(/ Scroll$/, '');
  return `${base} ${label}`;
}
