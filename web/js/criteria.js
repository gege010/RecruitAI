/** Criteria: decide what matters, and see the consequence before saving. */
import {
  $,
  $$,
  api,
  busy,
  CRITERIA,
  duration,
  html,
  icon,
  LEVELS,
  put,
  toast,
  wholePercent,
  wire,
} from "./lib.js";
import { jobSheet } from "./forms.js";
import { ORDER, sidik } from "./sidik.js";
import { analyze, code, effective, needs, path, refresh, S } from "./store.js";

// The server's order; a pair key is always "earlier|later".
const SERVER_ORDER = ["education", "experience", "skills", "certifications", "languages"];
const SCALE = [7, 5, 3, 1, 1 / 3, 1 / 5, 1 / 7];
const WORDS = ["jauh lebih penting dari", "lebih penting dari", "sedikit lebih penting dari"];

export function renderCriteria(main) {
  document.title = `Kriteria · ${S.job.title} · RecruitAI`;
  const job = S.job;
  const required = needs(job);
  const active = ORDER.filter((k) => required[k]);
  const saved = wholePercent(Object.fromEntries(active.map((k) => [k, effective(job)[k]])));
  let weights = { ...saved };
  let mode = Object.keys(job.comparisons ?? {}).length ? "pairs" : "direct";
  let answers = {};
  let verdict = null;
  let dirty = false;
  S.guard = () => dirty;

  const requirement = {
    skills: job.required_skills.join(", "),
    experience: required.experience ? `Minimal ${duration(job.required_experience_months)}` : "",
    education: required.education ? `Minimal ${LEVELS[job.required_education_level]}` : "",
    languages: job.required_languages.join(", "),
    certifications: job.required_certifications.join(", "),
  };
  put(
    main,
    html`<section class="sheet-surface page criteria">
      <header class="page-head">
        <div>
          <h1>Kriteria</h1>
          <p>Tentukan yang paling penting untuk posisi ini.</p>
        </div>
        <button type="button" class="button" data-act="edit">
          ${icon("pencil")}Ubah persyaratan
        </button>
      </header>
      <div class="split">
        <div class="controls">
          ${active.length > 2 &&
          html`<div class="segmented" role="group" aria-label="Cara mengatur bobot">
            <button type="button" data-act="mode" data-mode="direct">Atur bobot</button>
            <button type="button" data-act="mode" data-mode="pairs">Bandingkan berpasangan</button>
          </div>`}
          <div class="editor"></div>
          <p class="form-error" role="alert"></p>
          <div class="actions">
            <button type="button" class="button primary" data-act="save">
              ${S.data.count >= 2 ? "Simpan dan perbarui peringkat" : "Simpan"}
            </button>
            <button type="button" class="button quiet" data-act="reset">Kembalikan</button>
          </div>
        </div>
        <aside class="preview">
          <div class="shape"></div>
          <div class="impact"></div>
        </aside>
      </div>
    </section>`,
  );
  const editor = $(".editor", main);

  function touch() {
    $(".form-error", main).textContent = "";
    dirty = true;
    preview();
  }
  function preview() {
    put(
      $(".shape", main),
      sidik(Object.fromEntries(active.map((k) => [k, 1])), weights, { className: "large" }),
    );
    $("[data-act=save]", main).disabled =
      !dirty || (mode === "pairs" && verdict && !verdict.consistent);
    $("[data-act=reset]", main).hidden = !dirty;
    const ranked = S.data.items.filter((c) => c.result);
    const box = $(".impact", main);
    if (ranked.length < 2)
      return put(
        box,
        html`<p class="hint">Makin tebal lengkungnya, makin besar pengaruhnya pada peringkat.</p>`,
      );
    const score = (c) => active.reduce((sum, k) => sum + c.result.dimensions[k] * weights[k], 0);
    const list = ranked
      .map((c) => ({ c, score: score(c) }))
      .sort((a, b) => b.score - a.score || a.c.result.rank - b.c.result.rank)
      .slice(0, 5);
    const before = new Map(
      $$("li", box).map((li) => [li.dataset.id, li.getBoundingClientRect().top]),
    );
    put(
      box,
      html`<h2>Perkiraan lima teratas</h2>
        <ol>
          ${list.map(
            ({ c, score: s }) =>
              html`<li data-id="${c.id}">
                ${sidik(c.result.dimensions, weights)}<span>${code(c)}</span
                ><strong>${Math.round(s)}</strong>
              </li>`,
          )}
        </ol>
        <p class="hint">
          Nama sengaja tidak ditampilkan agar bobot tidak disesuaikan untuk orang tertentu.
        </p>`,
    );
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const li of $$("li", box)) {
      const shift = (before.get(li.dataset.id) ?? 0) - li.getBoundingClientRect().top;
      if (before.has(li.dataset.id) && shift)
        li.animate([{ transform: `translateY(${shift}px)` }, { transform: "none" }], {
          duration: 260,
          easing: "cubic-bezier(.16,1,.3,1)",
        });
    }
  }

  // ── Direct: moving one weight rebalances the others, so the total is always 100. ──
  function direct() {
    put(
      editor,
      html`${active.map(
        (k) =>
          html`<div class="weight">
            <label for="w-${k}">${CRITERIA[k]}</label><output for="w-${k}">${weights[k]}%</output>
            <input
              id="w-${k}"
              type="range"
              min="0"
              max="100"
              value="${weights[k]}"
              data-k="${k}"
              ${active.length < 2 && html`disabled`}
            />
            <small>${requirement[k]}</small>
          </div>`,
      )}
      ${active.length < ORDER.length &&
      html`<p class="hint">
        Tidak disyaratkan, jadi tidak dihitung:
        ${ORDER.filter((k) => !required[k])
          .map((k) => CRITERIA[k].toLowerCase())
          .join(", ")}.
      </p>`}`,
    );
    let base = null;
    const paint = () => {
      for (const input of $$("input", editor)) {
        const k = input.dataset.k;
        input.value = weights[k];
        input.style.setProperty("--fill", `${weights[k]}%`);
        input.setAttribute("aria-valuetext", `${weights[k]} persen`);
        input.parentElement.querySelector("output").textContent = `${weights[k]}%`;
      }
    };
    for (const input of $$("input", editor)) {
      input.oninput = () => {
        const k = input.dataset.k;
        // Rebalance from where the drag began, so dragging back restores the others.
        if (base?.key !== k) base = { key: k, weights: { ...weights } };
        const others = active.filter((x) => x !== k);
        const room = 100 - Number(input.value);
        const sum = others.reduce((a, x) => a + base.weights[x], 0);
        const share = Object.fromEntries(others.map((x) => [x, sum ? base.weights[x] : 1]));
        const split = wholePercent(share);
        const scaled = Object.fromEntries(others.map((x) => [x, (split[x] * room) / 100]));
        // Hand out rounding so the total stays exact.
        const floor = Object.fromEntries(others.map((x) => [x, Math.floor(scaled[x])]));
        let left = room - Object.values(floor).reduce((a, b) => a + b, 0);
        others
          .toSorted((a, b) => scaled[b] - floor[b] - (scaled[a] - floor[a]))
          .forEach((x) => left-- > 0 && floor[x]++);
        weights = Object.fromEntries(
          active.map((x) => [x, x === k ? Number(input.value) : floor[x]]),
        );
        paint();
        touch();
      };
      input.onchange = () => (base = null);
    }
    paint();
  }

  // ── Pairs: AHP. Ask which of two matters more, and check the answers agree. ──
  const pairs = SERVER_ORDER.flatMap((a, i) => SERVER_ORDER.slice(i + 1).map((b) => [a, b])).filter(
    ([a, b]) => required[a] && required[b],
  );
  const nearest = (ratio) =>
    SCALE.reduce((best, v) =>
      Math.abs(Math.log(v / ratio)) < Math.abs(Math.log(best / ratio)) ? v : best,
    );
  function seed() {
    answers = Object.fromEntries(
      pairs.map(([a, b]) => {
        const stored = job.comparisons?.[`${a}|${b}`];
        return [
          `${a}|${b}`,
          nearest(!dirty && stored ? stored : Math.max(weights[a], 1) / Math.max(weights[b], 1)),
        ];
      }),
    );
  }
  const phrase = ([a, b], value) => {
    const i = SCALE.indexOf(value);
    if (i === 3) return `${CRITERIA[a]} dan ${CRITERIA[b].toLowerCase()} sama penting`;
    return i < 3
      ? `${CRITERIA[a]} ${WORDS[i]} ${CRITERIA[b].toLowerCase()}`
      : `${CRITERIA[b]} ${WORDS[6 - i]} ${CRITERIA[a].toLowerCase()}`;
  };
  let sequence = 0;
  async function solve(changed) {
    const mine = ++sequence;
    try {
      const result = await api("/api/ahp", { method: "POST", body: { comparisons: answers } });
      if (mine !== sequence || mode !== "pairs" || !editor.isConnected) return;
      verdict = result;
      weights = wholePercent(Object.fromEntries(active.map((k) => [k, result.weights[k]])));
      const revisit = result.revisit?.split("|");
      put(
        $(".verdict-line", editor),
        result.consistent
          ? html`${icon("check")}<span
                >Jawaban Anda konsisten. Bobotnya:
                ${active
                  .map((k) => `${CRITERIA[k].toLowerCase()} ${weights[k]}%`)
                  .join(", ")}.</span
              >`
          : html`${icon("info")}<span
                >Beberapa jawaban saling bertentangan. Coba tinjau lagi
                ${CRITERIA[revisit[0]].toLowerCase()} dan
                ${CRITERIA[revisit[1]].toLowerCase()}.</span
              >`,
      );
      $(".verdict-line", editor).dataset.ok = result.consistent;
      for (const row of $$(".pairing", editor))
        row.classList.toggle("revisit", row.dataset.pair === result.revisit);
      if (changed) touch();
      else preview();
    } catch (error) {
      if (mine === sequence) $(".form-error", main).textContent = error.message;
    }
  }
  function compare() {
    seed();
    put(
      editor,
      html`<p class="verdict-line" role="status"></p>
        ${pairs.map(([a, b]) => {
          const key = `${a}|${b}`;
          return html`<fieldset class="pairing" data-pair="${key}">
            <legend>${phrase([a, b], answers[key])}</legend>
            <span>${CRITERIA[a]}</span>
            <div>
              ${SCALE.map(
                (v, i) =>
                  html`<label
                    ><input
                      type="radio"
                      name="${key}"
                      value="${i}"
                      ${v === answers[key] && html`checked`}
                      aria-label="${phrase([a, b], v)}" /><i></i
                  ></label>`,
              )}
            </div>
            <span>${CRITERIA[b]}</span>
          </fieldset>`;
        })}`,
    );
    for (const row of $$(".pairing", editor))
      row.onchange = (event) => {
        answers[row.dataset.pair] = SCALE[event.target.value];
        $("legend", row).textContent = phrase(
          row.dataset.pair.split("|"),
          answers[row.dataset.pair],
        );
        solve(true);
      };
    solve(false);
  }
  function show() {
    $$("[data-mode]", main).forEach((b) => b.setAttribute("aria-pressed", b.dataset.mode === mode));
    if (mode === "pairs") compare();
    else {
      sequence++;
      verdict = null;
      direct();
    }
    preview();
  }

  wire(main, {
    edit: () => jobSheet(S.job),
    mode: (button) => {
      if (button.dataset.mode === mode) return;
      mode = button.dataset.mode;
      // Switching method is itself a change worth saving when one was stored.
      if (Object.keys(job.comparisons ?? {}).length && mode === "direct") dirty = true;
      show();
    },
    reset: () => renderCriteria(main),
    save: (button) =>
      busy(button, async () => {
        try {
          // Keep the share set aside for criteria the role does not need today.
          const idle = ORDER.filter((k) => !required[k]);
          const reserved = idle.reduce((sum, k) => sum + job.weights[k], 0);
          const room = reserved < 100 ? 100 - reserved : 100;
          const body = {
            ...job,
            comparisons: mode === "pairs" ? answers : {},
            weights: Object.fromEntries(
              ORDER.map((k) => [
                k,
                required[k] ? (weights[k] * room) / 100 : reserved < 100 ? job.weights[k] : 0,
              ]),
            ),
          };
          await api(`/api/jobs/${job.id}`, { method: "PUT", body });
          dirty = false;
          const again = S.data.count >= 2;
          if (again) await analyze(job.id);
          await refresh();
          // The recruiter may have moved to another screen while this was saving.
          if (editor.isConnected) renderCriteria(main);
          // That screen shows the old ranking, so draw it again unless work is open there.
          else if (!S.guard?.() && !$("dialog[open]"))
            window.dispatchEvent(new Event("recruitai:render"));
          toast(
            again ? "Kriteria tersimpan dan peringkat diperbarui." : "Kriteria tersimpan.",
            again && {
              label: "Lihat peringkat",
              run: () => (location.hash = path("kandidat", "", job)),
            },
          );
        } catch (error) {
          $(".form-error", main).textContent = error.message;
        }
      }),
  });
  show();
}
