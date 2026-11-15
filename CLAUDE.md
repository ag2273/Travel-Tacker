# Travel Tracker: Cairo ⇄ Riyadh flights

A free, read-only PWA (web + installable on Android) that tracks flights between Cairo (CAI) and Riyadh (RUH) in both directions: tomorrow's schedule, lowest economy fares, and a history of actual runway takeoff times.

The owner writes in Egyptian Arabic. The UI is Arabic-first (RTL) with English.

## Hard constraints

- **Everything must be free.** No paid API tier, hosting or database. Hosting is Cloudflare Pages; the repo is private. See `docs/adr/0001-free-only-stack.md` before adding any service.
- API keys live only in GitHub Actions secrets. Never commit them.

## Working method

We use Matt Pocock's skills, vendored in `.claude/skills/` (MIT, upstream github.com/mattpocock/skills):
`grill-me` / `grilling` → `to-spec` → `to-tickets` → `implement` (with `tdd`) → `code-review`.

## Agent skills

### Issue tracker

Issues and specs live in this repo's GitHub Issues (`gh` CLI). See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
