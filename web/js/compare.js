/** Compare: two to four people against the same requirements, line by line. */
import {
  $,
  CRITERIA,
  duration,
  html,
  icon,
  LEVELS,
  number,
  put,
  STATUS,
  wholePercent,
  wire,
} from "./lib.js";
import { ORDER, sidik } from "./sidik.js";
import { effective, nameOf, path, S } from "./store.js";

const MOST = 4;

export function renderCompare(main) {
  document.title = `Bandingkan · ${S.job.title} · RecruitAI`;
  const ranked = S.data.items.filter((c) => c.result);
  if (ranked.length < 2) {
    put(
      main,
      html`<section class="sheet-surface empty">
        ${sidik(null, effective(S.job), { className: "large" })}
        <h1>Bandingkan</h1>
        <p>Perbandingan tersedia setelah sedikitnya dua kandidat diberi peringkat.</p>
        <div class="actions"><a class="button primary" href="${path()}">Buka kandidat</a></div>
      </section>`,
    );
    return;
  }
  S.compare = S.compare.filter((id) => ranked.some((c) => c.id === id));
  if (S.compare.length < 2) S.compare = ranked.slice(0, 3).map((c) => c.id);
  const people = S.compare.map((id) => ranked.find((c) => c.id === id));
  const rest = ranked.filter((c) => !S.compare.includes(c.id));
  const weights = effective(S.job);
  const shares = wholePercent(weights);
  const job = S.job;
  const criteria = ORDER.filter((k) => weights[k] > 0);
  const best = Object.fromEntries(
    criteria.map((k) => {
      const values = people.map((c) => c.result.dimensions[k]);
      // Highlight a lead only where there is one.
      return [k, new Set(values).size > 1 ? Math.max(...values) : null];
    }),
  );
  const cell = (ok) =>
    html`<td class="${ok ? "yes" : "no"}">
      ${icon(ok ? "check" : "minus")}<span class="sr-only">${ok ? "Ada" : "Belum terlihat"}</span>
    </td>`;
  const has = (list, item) => (list ?? []).includes(item);
  const detail = {
    skills: (c) => `${c.result.evidence.matched.length} dari ${job.required_skills.length}`,
    experience: (c) => duration(c.profile.experience_months),
    education: (c) => LEVELS[c.profile.education] ?? "Belum diketahui",
    languages: (c) =>
      `${job.required_languages.length - c.result.evidence.missing_languages.length} dari ${job.required_languages.length}`,
    certifications: (c) =>
      `${job.required_certifications.length - c.result.evidence.missing_certifications.length} dari ${job.required_certifications.length}`,
  };
  const group = (title, items, matched) =>
    items.length > 0 &&
    html`<tbody>
      <tr class="group">
        <th scope="rowgroup" colspan="${people.length + 1}">${title}</th>
      </tr>
      ${items.map(
        (s) =>
          html`<tr>
            <th scope="row">${s}</th>
            ${people.map((c) => cell(has(c.result.evidence[matched], s)))}
          </tr>`,
      )}
    </tbody>`;
  put(
    main,
    html`<section class="sheet-surface page compare">
      <header class="page-head">
        <div>
          <h1>Bandingkan</h1>
          <p>
            ${S.data.stale
              ? "Memakai peringkat terakhir. Ada perubahan yang belum dihitung."
              : "Persyaratan yang sama, bukti yang berbeda."}
          </p>
        </div>
        ${people.length < MOST &&
        rest.length > 0 &&
        html`<label class="adder"
          >${icon("plus")}<span class="sr-only">Tambah kandidat ke perbandingan</span>
          <select>
            <option value="">Tambah kandidat</option>
            ${rest.map(
              (c) => html`<option value="${c.id}">${c.result.rank}. ${nameOf(c)}</option>`,
            )}
          </select></label
        >`}
      </header>
      <div class="table-frame" tabindex="0" role="region" aria-label="Tabel perbandingan">
        <table class="n${people.length}">
          <thead>
            <tr>
              <td></td>
              ${people.map(
                (c) =>
                  html`<th scope="col">
                    ${people.length > 2 &&
                    html`<button
                      type="button"
                      class="icon-button"
                      data-act="drop"
                      data-id="${c.id}"
                      aria-label="Keluarkan ${nameOf(c)}"
                    >
                      ${icon("x")}
                    </button>`}
                    ${sidik(c.result.dimensions, weights, { className: "large" })}
                    <a href="${path("kandidat", c.id)}">${nameOf(c)}</a>
                    <span>Peringkat ${c.result.rank}</span>
                  </th>`,
              )}
            </tr>
          </thead>
          <tbody class="measures">
            <tr class="total">
              <th scope="row">Kesesuaian</th>
              ${people.map((c) => html`<td><strong>${number(c.result.score)}</strong></td>`)}
            </tr>
            ${criteria.map(
              (k) =>
                html`<tr>
                  <th scope="row">${CRITERIA[k]}<small>bobot ${shares[k]}%</small></th>
                  ${people.map((c) => {
                    const v = c.result.dimensions[k];
                    return html`<td>
                      <span class="${v === best[k] ? "best" : ""}">${detail[k](c)}</span
                      ><progress
                        max="1"
                        value="${v}"
                        aria-label="${CRITERIA[k]} ${Math.round(v * 100)} persen"
                      ></progress>
                    </td>`;
                  })}
                </tr>`,
            )}
          </tbody>
          ${group("Keahlian", job.required_skills, "matched")}
          ${group("Bahasa", job.required_languages, "matched_languages")}
          ${group("Sertifikasi", job.required_certifications, "matched_certifications")}
          <tbody>
            <tr class="group">
              <th scope="rowgroup" colspan="${people.length + 1}">Keputusan</th>
            </tr>
            <tr>
              <th scope="row">Status</th>
              ${people.map(
                (c) => html`<td><span class="status ${c.status}">${STATUS[c.status]}</span></td>`,
              )}
            </tr>
          </tbody>
        </table>
      </div>
    </section>`,
  );
  const adder = $(".adder select", main);
  if (adder)
    adder.onchange = () => {
      S.compare.push(adder.value);
      renderCompare(main);
    };
  wire(main, {
    drop: (button) => {
      S.compare = S.compare.filter((id) => id !== button.dataset.id);
      renderCompare(main);
    },
  });
}
