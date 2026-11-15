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

function applyLang(lang: Lang, toggle: HTMLButtonElement): void {
  const html = document.documentElement;
  html.lang = lang;
  html.dir = lang === 'en' ? 'ltr' : 'rtl';
  toggle.textContent = lang === 'en' ? 'العربية' : 'English';
  toggle.lang = lang === 'en' ? 'ar' : 'en';
}

// The collector (T3) writes the real snapshot to public/data/snapshot.json.
async function main(): Promise<void> {
  const root = document.getElementById('app')!;
  const toggle = document.getElementById('lang-toggle') as HTMLButtonElement;
  let lang = loadLang();
  let snapshot: Snapshot | undefined;

  const show = (): void => {
    applyLang(lang, toggle);
    if (snapshot) renderApp(root, snapshot, new Date(), lang);
    else if (root.dataset.failed) root.textContent = STRINGS[lang].loadError;
  };
  toggle.addEventListener('click', () => {
    lang = lang === 'en' ? 'ar' : 'en';
    saveLang(lang);
    show();
  });
  applyLang(lang, toggle);

  try {
    const res = await fetch('data/snapshot.json');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    snapshot = (await res.json()) as Snapshot;
  } catch {
    root.dataset.failed = '1';
  }
  show();
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}

void main();
