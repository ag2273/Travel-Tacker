import './styles.css';
import type { Snapshot } from './snapshot';
import { STRINGS } from './ui/i18n';
import type { Lang } from './ui/i18n';
import { renderApp } from './ui/render';

const LANG_KEY = 'lang';

function loadLang(): Lang {
  try {
    return localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'ar';
  } catch {
    return 'ar';
  }
}

function saveLang(lang: Lang): void {
  try {
    localStorage.setItem(LANG_KEY, lang);
  } catch {
    // Storage may be blocked; the choice then lasts for this visit only.
  }
}

function applyLang(lang: Lang): void {
  const html = document.documentElement;
  html.lang = lang;
  html.dir = lang === 'en' ? 'ltr' : 'rtl';
}

/** `?now=2026-11-15T06:00:00Z` shows the page as of that instant (for checking a snapshot); otherwise the real clock. */
function pageNow(): Date {
  const param = new URLSearchParams(location.search).get('now');
  const d = param ? new Date(param) : new Date();
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

// The collector writes the real snapshot to public/data/snapshot.json.
async function main(): Promise<void> {
  const root = document.getElementById('app')!;
  let lang = loadLang();
  let snapshot: Snapshot | undefined;

  const show = (): void => {
    applyLang(lang);
    if (snapshot) renderApp(root, snapshot, pageNow(), lang, { onToggleLang: toggleLang });
    else if (root.dataset.failed) root.textContent = STRINGS[lang].loadError;
  };
  function toggleLang(): void {
    lang = lang === 'en' ? 'ar' : 'en';
    saveLang(lang);
    show();
  }
  applyLang(lang);

  try {
    const res = await fetch('data/snapshot.json');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    snapshot = (await res.json()) as Snapshot;
  } catch {
    root.dataset.failed = '1';
  }
  show();
  // Follow a change of the system theme while the page is open.
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', show);
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}

void main();
