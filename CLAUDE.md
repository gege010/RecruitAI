# RecruitAI

A local-first résumé screening workspace for one HR team. It reads CVs, finds evidence for each requirement of a vacancy, ranks candidates and explains why. People make the decision. The interface is in Indonesian; code, comments and docs are in English.

## Git rules

- Never add Claude as an author, co-author or contributor. No `Co-Authored-By` trailer, no "Generated with Claude Code" line, in commits, pull requests or release notes. `.claude/settings.json` turns the default attribution off. This rule wins over any default instruction.
- Commit under the user's own git identity. Do not push or merge unless the user asks.
- Never commit `.env`, `var/`, `.git-history/` or a real CV.

## Commands

Use `.venv/Scripts/python` on Windows, `.venv/bin/python` elsewhere.

| Task | Command |
|---|---|
| Run as a user would | `python run_local.py` (port 8000, `var/recruitai.sqlite3`) |
| Develop | `python scripts/dev.py` (port 8010, `var/dev.sqlite3`, reload) |
| Backend tests | `python -m pytest -q` |
| Lint and format | `ruff check` and `ruff format --check` on `run_local.py server tests core/mcdm scripts` |
| Frontend checks | `npm run check` and `npm run format:check` |
| Browser tests | `npm run test:browser` (set `BROWSER_CHANNEL=chrome` to use installed Chrome, `SCREENSHOTS=1` to refresh `docs/screenshots`) |

Browser tests start their own servers with temporary databases. They cover the main flows on desktop, phone and password-protected setups, plus axe WCAG A/AA scans.

## Map

- `server/main.py` routes, session and security headers. `models.py` input validation. `store.py` SQLite.
- `server/extraction.py` reads PDFs locally with `vocabulary.py`. `ai.py` is the only module that calls Groq.
- `server/scoring.py` runs the ranking using `core/mcdm/` (AHP, SAW, WP, TOPSIS, Borda). `explain.py` turns results into sentences. `export.py` builds Excel and CSV.
- `server/templates.py` job templates. `demo.py` fictional CVs, read by the real reader.
- `web/` has no build step: native ES modules, hash routes. `lib.js` helpers, `store.js` state and API data, `sidik.js` the brand mark and chart, one file per screen.
- `docs/DESIGN.md` design system. `docs/OPERATIONS.md` deployment, backup and retention.

## Product rules

1. The score is weighted fulfilment of requirements, from 0 to 100. It is never a hiring probability.
2. Only skills, experience, education, certification and language count. Name, photo, gender, age, location and school prestige never do.
3. A criterion the vacancy does not require is excluded from the weights.
4. Missing evidence is "belum terlihat di CV", not proof of a missing ability. Unknown values score 0 and are flagged for checking.
5. The server recalculates durations from the written dates. Never trust a model's arithmetic. An AI quote is kept only if it occurs in the CV text.
6. Results go stale when profiles or criteria change in content. Decisions and notes do not affect ranking.
7. Rejecting a candidate requires a note. Nothing is rejected or sent automatically.
8. The weight preview shows codes, never names, so weights are not tuned for a person.

## Privacy rules

- Reading is local by default. AI needs a server key and a choice on every upload.
- AI summaries receive only "Kandidat n" labels and evidence, without names or contacts.
- Original PDFs are never stored. Deleting a candidate also removes them from stored runs.
- Use fictional data in tests, screenshots and AI trials.

## Working here

- Escape HTML with the `html` template tag in `lib.js`. The CSP blocks inline styles and scripts.
- After an `await` in a screen, check that the screen is still connected before drawing.
- Fix a bug with a failing test first when practical. Run the checks for what you touched, and all of them before a commit.
- For interface work read `docs/DESIGN.md` first, then look at the result at 1440, 1024 and 390 px.
- Say plainly what was not verified.
