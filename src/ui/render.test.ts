import { describe, expect, it } from 'vitest';
import fixture from '../../public/data/snapshot.json';
import type { Snapshot } from '../snapshot';
import { renderApp } from './render';

describe('renderApp', () => {
  it('renders both routes with headings and flight numbers', () => {
    const root = document.createElement('div');
    renderApp(root, fixture as Snapshot);

    const text = root.textContent ?? '';
    expect(text).toContain('القاهرة إلى الرياض');
    expect(text).toContain('الرياض إلى القاهرة');
    expect(text).toContain('CAI → RUH');
    expect(text).toContain('RUH → CAI');
    expect(text).toContain('SV310');
    expect(text).toContain('XY271');
  });
});
