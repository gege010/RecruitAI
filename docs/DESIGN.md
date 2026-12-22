# Design system

The tokens live at the top of `web/styles.css`. This page explains the decisions behind them.

## The idea: Sidik

*Sidik* is Indonesian for a print, as in fingerprint, and for an inquiry. RecruitAI's mark is a print made of evidence: five nested arches, one for each criterion.

- **Thickness** is the weight of the criterion.
- **Inked length** is how far the CV fulfils it.
- **Order** from the outside in: see `ORDER` in `web/js/sidik.js`. It never changes, so shapes can be compared.

The same drawing is the logo, the candidate's avatar, the large chart on a profile and the preview while weights are set. Do not use it as decoration without data, except as the logo and in empty states. The figures it shows must always be available as text.

## Colour

| Token | Use |
|---|---|
| `--manggis` `#6b1b42` | Ink: the print, primary buttons, scores, focus |
| `--ground` `#f3f1f2`, `--surface` `#fff` | Desk and paper |
| `--ink`, `--text`, `--muted` | Headings, body, secondary text |
| `--green`, `--amber`, `--red` | Decision states only, always with a word or icon |

One accent. No gradients, glows or glass. The theme is light only.

## Type

Mona Sans, self-hosted under the OFL. Large headings are wide and tight; body text is 14 px. Do not turn on tabular figures, because Mona's slashed zero makes scores hard to read. Do not use all-caps labels.

## Layout

- One white sheet on a tinted desk. Separate content with space and hairlines, not cards inside cards.
- Candidates use a list and a detail pane. Below 860 px the list and detail become separate screens, with a tab bar at the bottom.
- The decision bar stays in reach while evidence scrolls.

## Motion

Ink is drawn once when a print first appears, in about 0.6 s. Everything else is short feedback. All motion respects `prefers-reduced-motion`. Never delay a task for an animation.

## Words

Plain Indonesian, sentence case. Name the action on the button ("Tambah CV"), and say what happened and what to do next in an error. Method names such as TOPSIS stay out of the main flow and appear only in the score details.

## Accessibility

WCAG 2.2 AA is the target. Use native `<dialog>`, real buttons and labels, and visible focus. Main controls are at least 40 px high, and the decision buttons 44 px or more on phones. Colour is never the only signal. The browser tests run axe on the screens.
