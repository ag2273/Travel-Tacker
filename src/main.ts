import './styles.css';
import type { Snapshot } from './snapshot';
import { renderApp } from './ui/render';

// The collector (T3) will write the real snapshot to public/data/snapshot.json.
async function main(): Promise<void> {
  const root = document.getElementById('app')!;
  try {
    const res = await fetch('data/snapshot.json');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    renderApp(root, (await res.json()) as Snapshot, new Date());
  } catch {
    root.textContent = 'تعذّر تحميل البيانات';
  }
}

void main();
