/** Candidates: a ranked list beside the selected person's evidence. */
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
  number,
  put,
  STATUS,
  toast,
  when,
  wholePercent,
  wire,
} from "./lib.js";
import { confirm } from "./dialogs.js";
import { profileSheet, uploadSheet } from "./forms.js";
import { draw, ORDER, sidik } from "./sidik.js";
import { analyze, code, effective, nameOf, path, redact, refresh, S } from "./store.js";

export const narrow = matchMedia("(max-width: 860px)");
const SOURCES = {
  demo: "Contoh fiktif",
  manual: "Diisi manual",
  local: "Dibaca dari PDF",
  scan: "Dibaca dari hasil scan",
  // Saved by releases that could use an online model.
  groq: "Dibaca dengan AI",
  vision: "Dibaca dari scan dengan AI",
};
const REASONS = [
  "Keahlian inti belum terbukti",
  "Pengalaman di bawah minimum",
  "Kualifikasi wajib belum terpenuhi",
  "Kandidat mengundurkan diri",
];
const STATUS_ICON = { shortlisted: "check", hold: "minus", rejected: "x" };
const statusMark = (status) =>
  status !== "new" &&
  html`<span class="status ${status}">${icon(STATUS_ICON[status])}${STATUS[status]}</span>`;

const visible = () => {
  const q = S.filter.q.trim().toLowerCase();
  return S.data.items.filter(
    (c) =>
      (S.filter.status === "all" || c.status === S.filter.status) &&
      (!q ||
        [nameOf(c), S.blind ? "" : c.profile.headline, ...c.profile.skills]
          .join(" ")
          .toLowerCase()
          .includes(q)),
  );
};

let drawn = null; // The print is inked once per person, not on every re-render.

export function renderCandidates(main, id) {
  document.title = `${S.job.title} · RecruitAI`;
  const { items } = S.data;
  if (!items.length) return renderEmpty(main);
  const chosen = items.find((c) => c.id === id);
  const current = chosen ?? (narrow.matches ? null : (visible()[0] ?? items[0]));
  put(
    main,
    html`<div class="desk ${chosen ? "has-choice" : ""}">
      <section class="pane-list" aria-label="Daftar kandidat">
        ${listHead()}
        <div class="rows"></div>
      </section>
      <article class="sheet-surface dossier" aria-label="Bukti kandidat"></article>
    </div>`,
  );
  const redrawRows = () => {
    const rows = visible();
    put(
      $(".rows", main),
      rows.length
        ? html`<ol>
            ${rows.map((c) => row(c, c.id === current?.id))}
          </ol>`
        : html`<p class="none">
            Tidak ada kandidat yang cocok.
            <button type="button" class="link" data-act="clear">Hapus filter</button>
          </p>`,
    );
    wire($(".rows", main), {
      clear: () => {
        S.filter = { q: "", status: "all" };
        renderCandidates(main, id);
      },
    });
  };
  redrawRows();
  $("#q", main).oninput = (event) => {
    S.filter.q = event.target.value;
    redrawRows();
  };
  $("#status", main).onchange = (event) => {
    S.filter.status = event.target.value;
    renderCandidates(main, id);
    $("#status", main).focus();
  };
  wire(main, {
    upload: () => uploadSheet(),
    analyze: (button) =>
      busy(
        button,
        async () => {
          await analyze();
          await refresh();
          rerender();
          toast("Peringkat diperbarui.");
        },
        "Membandingkan…",
      ),
  });
  const desk = $(".desk", main);
  desk.ondragover = (event) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
  };
  desk.ondrop = (event) => {
    if (!event.dataTransfer.files.length) return;
    event.preventDefault();
    uploadSheet(event.dataTransfer.files);
  };
  if (current) renderDossier($(".dossier", main), current);
  const active = $(".rows [aria-current]", main);
  active?.scrollIntoView({ block: "nearest" });
}

const rerender = () => window.dispatchEvent(new Event("recruitai:render"));

function listHead() {
  const { run, stale, count, counts } = S.data;
  const { department, location, status } = S.job;
  return html`<header class="list-head">
    <h1>${count} kandidat</h1>
    <p class="meta">
      ${[department, location, status === "closed" && "Ditutup"].filter(Boolean).join(" · ")}
    </p>
    ${count < 2
      ? html`<p class="next">Tambahkan satu kandidat lagi untuk mulai membandingkan.</p>`
      : !run || stale
        ? html`<div class="next">
            <p>
              ${run
                ? "Ada perubahan sejak peringkat terakhir dibuat."
                : `${count} kandidat siap dibandingkan.`}
            </p>
            <button type="button" class="button primary small" data-act="analyze">
              ${run ? "Perbarui peringkat" : "Bandingkan"}
            </button>
          </div>`
        : false}
    <div class="tools">
      <div class="search">
        ${icon("search")}<label class="sr-only" for="q">Cari kandidat</label>
        <input
          id="q"
          type="search"
          placeholder="${S.blind ? "Cari keahlian" : "Cari nama atau keahlian"}"
          value="${S.filter.q}"
          autocomplete="off"
        />
      </div>
      <label class="sr-only" for="status">Saring menurut keputusan</label>
      <select id="status">
        ${[
          ["all", "Semua", count],
          ...Object.entries(STATUS).map(([k, l]) => [k, l, counts[k]]),
        ].map(
          ([k, l, n]) =>
            html`<option value="${k}" ${S.filter.status === k && html`selected`}>
              ${l} (${n})
            </option>`,
        )}
      </select>
      <button type="button" class="button ${run && !stale ? "primary" : ""} add" data-act="upload">
        ${icon("plus")}Tambah CV
      </button>
    </div>
  </header>`;
}

function row(c, current) {
  const r = c.result;
  return html`<li>
    <a class="row" href="${path("kandidat", c.id)}" ${current && html`aria-current="true"`}>
      <span class="rank">${r ? r.rank : "–"}</span>
      ${sidik(r?.dimensions ?? null, effective(S.job))}
      <span class="who"
        ><strong>${nameOf(c)}</strong>
        <small>${redact(c.profile.headline, c) || "Jabatan belum diisi"}</small></span
      >
      <span class="result"
        ><strong>${r ? number(r.score) : ""}</strong>${statusMark(c.status) ||
        (!c.verified &&
          c.source !== "demo" &&
          html`<span class="status">Belum diperiksa</span>`)}</span
      >
    </a>
  </li>`;
}

function renderEmpty(main) {
  put(
    main,
    html`<section class="sheet-surface empty">
      ${sidik(null, effective(S.job), { className: "large" })}
      <h1>${S.job.title}</h1>
      <p>
        Belum ada kandidat. Tambahkan CV dan RecruitAI akan mencari bukti untuk
        ${S.job.required_skills.length} keahlian yang Anda minta.
      </p>
      <div class="actions">
        <button type="button" class="button primary" data-act="upload">
          ${icon("upload")}Tambah CV
        </button>
        <button type="button" class="button" data-act="manual">Isi profil manual</button>
      </div>
    </section>`,
  );
  const zone = $(".empty", main);
  zone.ondragover = (event) => event.preventDefault();
  zone.ondrop = (event) => (event.preventDefault(), uploadSheet(event.dataTransfer.files));
  wire(main, { upload: () => uploadSheet(), manual: () => profileSheet() });
}

// ── Dossier ──────────────────────────────────────────────────────────────────

function proof(key, c) {
  const e = c.result.evidence;
  const p = c.profile;
  const ratio = (yes, no) => `${yes.length} dari ${yes.length + no.length}`;
  return {
    skills: () => ratio(e.matched, e.missing),
    experience: () => duration(p.experience_months),
    education: () => LEVELS[p.education] ?? "Belum diketahui",
    languages: () => ratio(e.matched_languages ?? [], e.missing_languages),
    certifications: () => ratio(e.matched_certifications ?? [], e.missing_certifications),
  }[key]();
}

function evidenceRows(c) {
  const e = c.result.evidence;
  const p = c.profile;
  const quote = (key) => {
    const found = Object.keys(p.quotes ?? {}).find((k) => k.toLowerCase() === key.toLowerCase());
    return found ? redact(p.quotes[found], c) : "";
  };
  const line = (label, ok, key = label, actual = "") =>
    html`<li class="${ok ? "yes" : "no"}">
      ${icon(ok ? "check" : "minus")}
      <span
        ><strong>${label}</strong>${quote(key) && (ok || actual)
          ? html`<q>${quote(key)}</q>`
          : html`<small
              >${ok
                ? "Dicatat oleh tim, tanpa kutipan CV"
                : actual
                  ? `Tercatat ${actual}`
                  : "Belum terlihat di CV"}</small
            >`}</span
      >
    </li>`;
  const job = S.job;
  return html`<ul class="evidence">
    ${e.matched.map((s) => line(s, true))}${e.missing.map((s) => line(s, false))}
    ${job.required_experience_months > 0 &&
    line(
      `Pengalaman minimal ${duration(job.required_experience_months)}`,
      c.result.dimensions.experience >= 1,
      "experience",
      p.experience_months === null ? "" : duration(p.experience_months).toLowerCase(),
    )}
    ${job.required_education_level &&
    line(
      `Pendidikan minimal ${LEVELS[job.required_education_level]}`,
      c.result.dimensions.education >= 1,
      "education",
      LEVELS[p.education],
    )}
    ${(e.matched_languages ?? []).map((s) => line(`Bahasa ${s}`, true, s))}
    ${e.missing_languages.map((s) => line(`Bahasa ${s}`, false))}
    ${(e.matched_certifications ?? []).map((s) => line(s, true))}
    ${e.missing_certifications.map((s) => line(s, false))}
  </ul>`;
}

function analysis(c) {
  const r = c.result;
  if (!r)
    return html`<section>
      <h3>Belum dibandingkan</h3>
      <p>
        ${S.data.count < 2
          ? "Tambahkan minimal satu kandidat lagi, lalu jalankan perbandingan."
          : "Jalankan perbandingan untuk melihat skor dan alasannya."}
      </p>
      <div class="tags">${c.profile.skills.map((s) => html`<span>${s}</span>`)}</div>
    </section>`;
  const x = r.explanation;
  const methods = {
    sepakat: "Ketiga metode memberi peringkat yang sama.",
    "hampir sepakat": "Ketiga metode hampir sepakat.",
    berbeda: "Ketiga metode memberi peringkat yang berbeda, jadi bandingkan dengan teliti.",
  };
  return html`<section class="reasons">
      ${x.strengths.length > 0 &&
      html`<div>
        <h3>Yang mendukung</h3>
        <ul>
          ${x.strengths.map((t) => html`<li>${t}</li>`)}
        </ul>
      </div>`}
      ${x.gaps.length + x.unknown.length > 0 &&
      html`<div>
        <h3>Yang perlu dicermati</h3>
        <ul>
          ${[...x.gaps, ...x.unknown.map((u) => `${u}.`)].map((t) => html`<li>${t}</li>`)}
        </ul>
      </div>`}
    </section>
    <section>
      <h3>Bukti per persyaratan</h3>
      ${evidenceRows(c)}
    </section>
    ${x.questions.length > 0 &&
    html`<section>
      <h3>Pertanyaan untuk wawancara</h3>
      <ul class="questions">
        ${x.questions.map((t) => html`<li>${t}</li>`)}
      </ul>
    </section>`}
    ${history(c)}
    <details class="method">
      <summary>Cara peringkat ini dihitung${icon("down")}</summary>
      <p>
        Skor ${number(r.score)} adalah rata-rata pemenuhan persyaratan menurut bobot posisi.
        Peringkat #${r.rank} menggabungkan tiga metode perbandingan: SAW
        (#${r.algorithms.saw_rank}), Weighted Product (#${r.algorithms.wp_rank}), dan TOPSIS
        (#${r.algorithms.topsis_rank}). ${methods[x.stability]}
      </p>
      <p>Nama, kontak, dan ringkasan tidak dihitung. Skor bukan ramalan kinerja.</p>
    </details>`;
}
const history = (c) =>
  c.profile.positions?.length > 0 &&
  html`<section>
    <h3>Riwayat kerja</h3>
    <ol class="history">
      ${c.profile.positions.map(
        (p) =>
          html`<li>
            <strong>${redact(p.title, c) || "Jabatan tidak terbaca"}</strong><span>${p.period}</span
            ><span>${p.months ? duration(p.months) : ""}</span>
          </li>`,
      )}
    </ol>
  </section>`;

function renderDossier(pane, c) {
  const r = c.result;
  const p = c.profile;
  const weights = effective(S.job);
  const shares = wholePercent(weights);
  const rows = visible();
  const at = rows.findIndex((x) => x.id === c.id);
  const step = (offset) => at >= 0 && rows[at + offset];
  put(
    pane,
    html`<nav class="dossier-nav" aria-label="Pindah kandidat">
        <a class="button quiet back" href="${path()}">${icon("left")}Kandidat</a>
        <span class="grow"></span>
        ${[
          ["left", -1, "sebelumnya", "K"],
          ["right", 1, "berikutnya", "J"],
        ].map(([i, o, l, key]) =>
          step(o)
            ? html`<a
                class="icon-button"
                href="${path("kandidat", step(o).id)}"
                data-step="${o}"
                aria-label="Kandidat ${l}"
                title="Kandidat ${l} (${key})"
                >${icon(i)}</a
              >`
            : html`<span class="icon-button off">${icon(i)}</span>`,
        )}
        <details class="menu">
          <summary class="icon-button" aria-label="Tindakan lain">${icon("dots")}</summary>
          <div class="menu-panel right">
            <button type="button" data-act="edit">${icon("pencil")}Periksa profil</button>
            <button type="button" data-act="remove" class="danger">
              ${icon("trash")}Hapus permanen
            </button>
          </div>
        </details>
      </nav>
      <div class="dossier-scroll">
        <header class="identity">
          <div class="print">${sidik(r?.dimensions ?? null, weights, { className: "large" })}</div>
          <div class="facts">
            <h2 tabindex="-1">${nameOf(c)}</h2>
            <p>${redact(p.headline, c)}</p>
            ${!S.blind &&
            (p.email || p.phone) &&
            html`<p class="contact">
              ${p.email && html`<a href="mailto:${p.email}">${p.email}</a>`}${p.phone &&
              html`<a href="tel:${p.phone.replace(/[^\d+]/g, "")}">${p.phone}</a>`}
            </p>`}
            ${r &&
            html`<p class="verdict">
              <strong>${number(r.score)}</strong
              ><span><b>${r.explanation.fit}</b>${r.explanation.advice}</span>
            </p>`}
          </div>
          ${r &&
          html`<dl class="legend">
            ${ORDER.filter((k) => weights[k] > 0).map(
              (k) =>
                html`<div data-k="${k}">
                  <dt>${CRITERIA[k]}</dt>
                  <dd>${proof(k, c)}</dd>
                  <dd class="share">bobot ${shares[k]}%</dd>
                </div>`,
            )}
          </dl>`}
        </header>
        ${c.source === "demo"
          ? html`<p class="hint">Profil fiktif untuk mencoba RecruitAI.</p>`
          : !c.verified &&
            html`<div class="check">
              <p>
                <strong>${SOURCES[c.source]}, belum diperiksa.</strong> Cocokkan isinya dengan CV
                asli sebelum memutuskan.
              </p>
              <button type="button" class="button small" data-act="edit">Periksa profil</button>
            </div>`}
        ${analysis(c)}${!r && history(c)}
        ${p.summary &&
        html`<section>
          <h3>Ringkasan di CV</h3>
          <p class="prose">${redact(p.summary, c)}</p>
        </section>`}
        <p class="origin">${SOURCES[c.source]} · ditambahkan ${when(c.created_at)}</p>
      </div>
      <footer class="decide">${decision(c)}</footer>`,
  );
  if (r && drawn !== c.id) {
    drawn = c.id;
    draw($(".print svg", pane));
  }
  const print = $(".print svg", pane);
  $$(".legend [data-k]", pane).forEach((item) => {
    item.onmouseenter = () => (print.dataset.focus = item.dataset.k);
    item.onmouseleave = () => delete print.dataset.focus;
  });
  wire(pane, {
    edit: () => profileSheet(c),
    remove: () => remove(c),
    decide: (button) => {
      if (button.dataset.status === "rejected" && c.status !== "rejected")
        return askReason(pane, c);
      const status = button.dataset.status === c.status ? "new" : button.dataset.status;
      busy(button, () => save(c, status, c.note));
    },
    note: () => askNote(pane, c),
  });
}

function decision(c) {
  return html`<div class="choices" role="group" aria-label="Keputusan">
      ${["shortlisted", "hold", "rejected"].map(
        (s) =>
          html`<button
            type="button"
            class="choice ${s}"
            data-act="decide"
            data-status="${s}"
            aria-pressed="${s === c.status}"
          >
            ${icon(STATUS_ICON[s])}<span>${STATUS[s]}</span>
          </button>`,
      )}
    </div>
    <button type="button" class="note-button" data-act="note">
      ${icon("pencil")}<span>${redact(c.note, c) || "Tambah catatan"}</span>
    </button>`;
}

async function save(c, status, note, undo = true) {
  const before = { status: c.status, note: c.note };
  const { version } = await api(`/api/candidates/${c.id}`, {
    method: "PATCH",
    body: { status, note, version: c.version },
  });
  await refresh();
  rerender();
  toast(
    status !== before.status
      ? `${nameOf(c)}: ${STATUS[status].toLowerCase()}.`
      : "Catatan disimpan.",
    undo && {
      label: "Urungkan",
      run: () =>
        save({ ...c, status, note, version }, before.status, before.note, false).catch((error) =>
          toast(error.message),
        ),
    },
  );
}

function compose(pane, c, { label, value, required, submit, presets = [] }, done) {
  const foot = $(".decide", pane);
  put(
    foot,
    html`<form class="compose" novalidate>
      <label for="note">${label}</label>
      ${presets.length > 0 &&
      html`<div class="presets">
        ${presets.map((t) => html`<button type="button" class="chip-button">${t}</button>`)}
      </div>`}
      <textarea id="note" rows="2" maxlength="2000">${value}</textarea>
      <p class="form-error" role="alert"></p>
      <div class="actions">
        <button type="button" class="button small" data-act="cancel">Batal</button>
        <button type="submit" class="button primary small">${submit}</button>
      </div>
    </form>`,
  );
  const area = $("textarea", foot);
  area.focus();
  const before = S.guard;
  S.guard = () => area.isConnected && area.value !== value;
  const leave = () => {
    S.guard = before;
    rerender();
  };
  $$(".chip-button", foot).forEach(
    (b) =>
      (b.onclick = () => {
        area.value = area.value.trim()
          ? `${area.value.trim()} ${b.textContent}.`
          : `${b.textContent}.`;
        area.focus();
      }),
  );
  wire(foot, { cancel: leave });
  area.onkeydown = (event) => {
    if (event.key === "Escape") leave();
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) $("form", foot).requestSubmit();
  };
  $("form", foot).onsubmit = (event) => {
    event.preventDefault();
    if (required && !area.value.trim()) {
      $(".form-error", foot).textContent = "Tulis alasannya agar keputusan ini bisa ditelusuri.";
      area.setAttribute("aria-invalid", "true");
      return area.focus();
    }
    busy($("[type=submit]", foot), async () => {
      await done(area.value.trim());
      S.guard = before;
    });
  };
}
const askReason = (pane, c) =>
  compose(
    pane,
    c,
    {
      label: `Alasan ${nameOf(c)} tidak dilanjutkan`,
      value: c.note,
      required: true,
      submit: "Simpan keputusan",
      presets: REASONS,
    },
    (note) => save(c, "rejected", note),
  );
const askNote = (pane, c) =>
  compose(
    pane,
    c,
    {
      label: `Catatan untuk ${nameOf(c)}`,
      value: c.note,
      required: c.status === "rejected",
      submit: "Simpan catatan",
    },
    (note) => save(c, c.status, note),
  );

async function remove(c) {
  const yes = await confirm({
    title: `Hapus ${S.blind ? code(c) : c.profile.name}?`,
    text: "Profil, catatan, dan hasil analisisnya dihapus permanen dari ruang kerja ini. Tindakan ini tidak bisa diurungkan.",
    action: "Hapus permanen",
    danger: true,
  });
  if (!yes) return;
  try {
    await api(`/api/candidates/${c.id}`, { method: "DELETE" });
    S.compare = S.compare.filter((id) => id !== c.id);
    await refresh();
    backToList();
    toast("Kandidat dihapus.");
  } catch (error) {
    toast(error.message);
  }
}
const backToList = () => {
  window.history.replaceState(null, "", path());
  rerender();
};

/** J and K move through the list, as in a mail client. */
export function stepCandidate(offset) {
  $(`.dossier [data-step="${offset}"]`)?.click();
}
