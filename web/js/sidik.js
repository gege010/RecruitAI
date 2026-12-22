/**
 * Sidik: the evidence print. Nested arches, one per criterion the role requires.
 * Thickness is the criterion's weight; the inked length is how much of the
 * requirement the résumé proves. It is the product's mark, avatar and chart.
 */
import { CRITERIA, html } from "./lib.js";

export const ORDER = Object.keys(CRITERIA);
const EDGE = 48;
const CORE = 7;
const GAP = 2.4;
const THINNEST = 2;

export function arches(weights) {
  const active = ORDER.filter((k) => weights[k] > 0);
  const total = active.reduce((sum, k) => sum + weights[k], 0);
  const room = EDGE - CORE - GAP * (active.length - 1) - THINNEST * active.length;
  let edge = EDGE;
  return active.map((key) => {
    const width = THINNEST + (room * weights[key]) / total;
    const r = edge - width / 2;
    edge -= width + GAP;
    return { key, width, d: `M${50 - r} 98V50A${r} ${r} 0 0 1 ${50 + r} 50V98` };
  });
}

/** `values` maps criteria to 0–1, or is null when nothing has been analysed yet. */
export function sidik(values, weights, { label = "", className = "" } = {}) {
  return html`<svg
    class="sidik ${className}"
    viewBox="0 0 100 100"
    ${label ? html`role="img" aria-label="${label}"` : html`aria-hidden="true"`}
  >
    ${arches(weights).map(
      ({ key, width, d }) =>
        html`<g data-k="${key}" stroke-width="${width.toFixed(2)}">
          <path class="track" d="${d}" />
          ${values?.[key] > 0 &&
          html`<path
            class="ink"
            d="${d}"
            pathLength="100"
            stroke-dasharray="${(values[key] * 100).toFixed(1)} 200"
          />`}
        </g>`,
    )}
  </svg>`;
}

const still = matchMedia("(prefers-reduced-motion: reduce)");

/** Ink the print once, outermost arch first. */
export function draw(svg) {
  if (still.matches || !svg) return;
  svg.querySelectorAll(".ink").forEach((path, i) => {
    const length = parseFloat(path.getAttribute("stroke-dasharray"));
    path.animate([{ strokeDashoffset: length }, { strokeDashoffset: 0 }], {
      duration: 620,
      delay: i * 45,
      easing: "cubic-bezier(.16,1,.3,1)",
      fill: "backwards",
    });
  });
}

export const mark = html`<svg class="mark" viewBox="0 0 60 60" aria-hidden="true">
  <path d="M4 58V30a26 26 0 0 1 52 0v11" />
  <path d="M15 58V30a15 15 0 0 1 30 0v28" />
  <path d="M26 58V30a4 4 0 0 1 8 0v15" />
</svg>`;
