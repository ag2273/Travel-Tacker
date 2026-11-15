# Travel Tracker: Cairo ⇄ Riyadh

متابعة رحلات القاهرة ⇄ الرياض: مواعيد بكرة، أقل الأسعار، وسجل الإقلاع الفعلي من المدرج.

A free PWA tracking CAI ⇄ RUH flights. See `CLAUDE.md`, `GLOSSARY.md` and `docs/adr/`.

## Development

```
npm install
npm run dev        # local dev server
npm test           # vitest
npm run typecheck
npm run build      # outputs dist/
```

Cloudflare Pages: build command `npm run build`, output directory `dist` (deployment is configured later).
