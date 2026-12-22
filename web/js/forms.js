/** The three sheets that change data: position, profile, and résumé upload. */
import { $, $$, api, busy, html, icon, LEVELS, put, toast, wire } from "./lib.js";
import { confirm, sheet } from "./dialogs.js";
import { analyze, code, path, refresh, S } from "./store.js";

const levels = (empty) => [["", empty], ...Object.entries(LEVELS)];

function field(name, label, value = "", { type = "text", help = "", attrs = "" } = {}) {
  return html`<div class="field">
    <label for="f-${name}">${label}</label>
    <input
      id="f-${name}"
      name="${name}"
      type="${type}"
      value="${value ?? ""}"
      ${attrs}
      ${help && html`aria-describedby="h-${name}"`}
    />
    ${help && html`<small id="h-${name}">${help}</small>`}
  </div>`;
}
function select(name, label, options, current) {
  return html`<div class="field">
    <label for="f-${name}">${label}</label>
    <select id="f-${name}" name="${name}">
      ${options.map(
        ([v, l]) => html`<option value="${v}" ${v === current && html`selected`}>${l}</option>`,
      )}
    </select>
  </div>`;
}
/** Years and months instead of a raw month count. */
function span(name, label, months, help) {
  const known = months !== null && months !== undefined;
  return html`<fieldset class="field span">
    <legend>${label}</legend>
    <div class="pair">
      <label
        ><input
          name="${name}-years"
          type="number"
          min="0"
          max="50"
          inputmode="numeric"
          value="${known ? Math.floor(months / 12) : ""}"
        /><span>tahun</span></label
      >
      <label
        ><input
          name="${name}-months"
          type="number"
          min="0"
          max="11"
          inputmode="numeric"
          value="${known ? months % 12 : ""}"
        /><span>bulan</span></label
      >
    </div>
    ${help && html`<small>${help}</small>`}
  </fieldset>`;
}
/** Terms typed one at a time become removable chips. Paste a comma list to add many. */
function chips(name, label, values, help) {
  return html`<div class="field">
    <label for="f-${name}">${label}</label>
    <div class="chips" data-chips="${name}" data-values="${JSON.stringify(values)}">
      <input id="f-${name}" autocomplete="off" aria-describedby="h-${name}" />
    </div>
    <small id="h-${name}">${help}</small>
  </div>`;
}
function setupChips(root) {
  const api = {};
  for (const box of $$("[data-chips]", root)) {
    const input = $("input", box);
    let values = JSON.parse(box.dataset.values);
    const draw = () => {
      $$(".chip", box).forEach((chip) => chip.remove());
      const holder = put(
        document.createElement("div"),
        values.map(
          (v, i) =>
            html`<span class="chip"
              >${v}<button type="button" data-i="${i}" aria-label="Hapus ${v}">
                ${icon("x")}
              </button></span
            >`,
        ),
      );
      input.before(...holder.childNodes);
      $$(".chip button", box).forEach(
        (b) =>
          (b.onclick = () => {
            values.splice(Number(b.dataset.i), 1);
            changed();
            input.focus();
          }),
      );
    };
    const changed = () => {
      draw();
      box.dispatchEvent(new Event("input", { bubbles: true }));
    };
    const commit = () => {
      const added = input.value
        .split(/[,;\n]/)
        .map((v) => v.trim())
        .filter(Boolean);
      input.value = "";
      if (!added.length) return;
      for (const v of added)
        if (!values.some((x) => x.toLowerCase() === v.toLowerCase())) values.push(v);
      changed();
    };
    input.addEventListener("keydown", (event) => {
      if (event.isComposing) return;
      if (event.key === "Enter" && input.value.trim()) {
        event.preventDefault();
        commit();
      } else if (event.key === "Backspace" && !input.value && values.length) {
        values.pop();
        changed();
      }
    });
    input.addEventListener("input", () => /[,;\n]/.test(input.value) && commit());
    input.addEventListener("blur", commit);
    box.addEventListener("click", (event) => event.target === box && input.focus());
    api[box.dataset.chips] = {
      get: () => (commit(), values),
      set: (next) => {
        values = [...next];
        draw();
      },
    };
    draw();
  }
  return api;
}

function fail(form, message, name) {
  $(".form-error", form).textContent = message;
  const input = name && $(`[name="${name}"], #f-${name}`, form);
  $$("[aria-invalid]", form).forEach((x) => x.removeAttribute("aria-invalid"));
  if (input) {
    input.setAttribute("aria-invalid", "true");
    input.focus();
  }
}
function months(data, name) {
  const [years, rest] = [data.get(`${name}-years`), data.get(`${name}-months`)];
  if (years === "" && rest === "") return null;
  const total = Number(years) * 12 + Number(rest);
  return Number.isInteger(total) && total >= 0 ? total : NaN;
}

// ── Position ─────────────────────────────────────────────────────────────────

export async function jobSheet(job = null) {
  const templates = job ? [] : await api("/api/templates").catch(() => []);
  sheet({
    title: job ? "Ubah posisi" : "Buat lowongan",
    wide: true,
    body: html`<form novalidate>
      ${templates.length > 0 &&
      html`<div class="field">
        <label for="f-template">Mulai dari contoh persyaratan</label>
        <select id="f-template">
          <option value="">Isi dari awal</option>
          ${templates.map((t) => html`<option value="${t.key}">${t.label}</option>`)}
        </select>
        <small>Mengisi keahlian dan syarat umum. Semuanya bisa Anda ubah.</small>
      </div>`}
      ${field("title", "Nama posisi", job?.title, { attrs: html`maxlength="120" autofocus` })}
      <div class="grid-2">
        ${field("department", "Tim", job?.department, { attrs: html`maxlength="80"` })}
        ${field("location", "Lokasi", job?.location, { attrs: html`maxlength="120"` })}
      </div>
      <h3>Persyaratan</h3>
      ${chips(
        "skills",
        "Keahlian",
        job?.required_skills ?? [],
        "Tekan Enter atau koma setelah tiap keahlian. Sebutan lain seperti React.js atau ReactJS dikenali otomatis.",
      )}
      <div class="grid-2">
        ${span(
          "experience",
          "Pengalaman minimum",
          job?.required_experience_months ?? 24,
          "Isi 0 jika tidak disyaratkan.",
        )}
        ${select(
          "education",
          "Pendidikan minimum",
          levels("Tidak disyaratkan"),
          job?.required_education_level ?? "S1",
        )}
      </div>
      <div class="grid-2">
        ${chips(
          "languages",
          "Bahasa",
          job?.required_languages ?? ["Indonesia"],
          "Kosongkan jika tidak disyaratkan.",
        )}
        ${chips(
          "certifications",
          "Sertifikasi",
          job?.required_certifications ?? [],
          "Kosongkan jika tidak disyaratkan.",
        )}
      </div>
      <div class="field">
        <label for="f-description">Catatan untuk tim</label>
        <textarea id="f-description" name="description" rows="3" maxlength="8000">
${job?.description ?? ""}</textarea
        >
        <small>Tidak memengaruhi skor.</small>
      </div>
      <p class="form-error" role="alert"></p>
      <div class="sheet-foot">
        <button type="button" class="button" data-act="cancel">Batal</button>
        <button type="submit" class="button primary">${job ? "Simpan" : "Buat lowongan"}</button>
      </div>
    </form>`,
    setup(dialog, close, control, ask) {
      const form = $("form", dialog);
      const lists = setupChips(form);
      wire(dialog, { cancel: ask });
      const picker = $("#f-template", form);
      if (picker)
        picker.onchange = () => {
          const t = templates.find((x) => x.key === picker.value);
          if (!t) return;
          form.elements.title.value = t.label;
          form.elements.department.value = t.department;
          form.elements["experience-years"].value = Math.floor(t.required_experience_months / 12);
          form.elements["experience-months"].value = t.required_experience_months % 12;
          form.elements.education.value = t.required_education_level;
          for (const k of ["skills", "languages", "certifications"])
            lists[k].set(t[`required_${k}`]);
        };
      form.onsubmit = (event) => {
        event.preventDefault();
        const data = new FormData(form);
        const title = data.get("title").trim();
        const experience = months(data, "experience") ?? 0;
        if (title.length < 3) return fail(form, "Isi nama posisi, minimal 3 huruf.", "title");
        if (!lists.skills.get().length)
          return fail(form, "Tambahkan setidaknya satu keahlian.", "skills");
        if (!(experience <= 480)) return fail(form, "Periksa lama pengalaman.", "experience-years");
        const body = {
          status: "open",
          ...(job && {
            version: job.version,
            weights: job.weights,
            comparisons: job.comparisons,
            status: job.status,
          }),
          title,
          department: data.get("department"),
          location: data.get("location"),
          description: data.get("description"),
          required_education_level: data.get("education"),
          required_experience_months: experience,
          required_skills: lists.skills.get(),
          required_languages: lists.languages.get(),
          required_certifications: lists.certifications.get(),
        };
        busy($("[type=submit]", form), async () => {
          try {
            const saved = await api(job ? `/api/jobs/${job.id}` : "/api/jobs", {
              method: job ? "PUT" : "POST",
              body,
            });
            close();
            await refresh();
            if (job) {
              window.dispatchEvent(new Event("recruitai:render"));
              toast("Posisi diperbarui.");
            } else location.hash = path("kandidat", "", saved);
          } catch (error) {
            fail(form, error.message);
          }
        });
      };
    },
  });
}

// ── Profile ──────────────────────────────────────────────────────────────────

export function profileSheet(candidate = null) {
  const p = candidate?.profile;
  const hidden = S.blind && candidate;
  sheet({
    title: candidate ? "Periksa profil" : "Isi profil manual",
    wide: true,
    body: html`<form novalidate>
      ${hidden
        ? html`<p class="hint">
            ${icon("eyeOff")} Nama dan kontak ${code(candidate)} disembunyikan.
          </p>`
        : html`${field("name", "Nama kandidat", p?.name, {
              attrs: html`maxlength="120" autofocus`,
            })}
            <div class="grid-2">
              ${field("email", "Email", p?.email, { type: "email", attrs: html`maxlength="160"` })}
              ${field("phone", "Telepon", p?.phone, { type: "tel", attrs: html`maxlength="40"` })}
            </div>`}
      ${field("headline", "Jabatan terakhir", p?.headline, { attrs: html`maxlength="160"` })}
      <h3>Yang dinilai</h3>
      ${chips("skills", "Keahlian", p?.skills ?? [], "Isi hanya yang tertulis di CV.")}
      <div class="grid-2">
        ${span(
          "experience",
          "Total pengalaman kerja",
          p?.experience_months,
          "Kosongkan jika belum diketahui.",
        )}
        ${select("education", "Pendidikan terakhir", levels("Belum diketahui"), p?.education ?? "")}
      </div>
      <div class="grid-2">
        ${chips("languages", "Bahasa", p?.languages ?? [], "Contoh: Indonesia, Inggris")}
        ${chips("certifications", "Sertifikasi", p?.certifications ?? [], "Tulis nama resminya.")}
      </div>
      <div class="field">
        <label for="f-summary">Ringkasan</label>
        <textarea id="f-summary" name="summary" rows="3" maxlength="4000">
${hidden ? "" : (p?.summary ?? "")}</textarea
        >
        <small
          >${hidden
            ? "Disembunyikan saat nama disembunyikan. Isi lama tetap tersimpan."
            : "Tidak memengaruhi skor."}</small
        >
      </div>
      <p class="form-error" role="alert"></p>
      <div class="sheet-foot">
        <button type="button" class="button" data-act="cancel">Batal</button>
        <button type="submit" class="button primary">
          ${candidate ? "Simpan, sudah diperiksa" : "Tambah kandidat"}
        </button>
      </div>
    </form>`,
    setup(dialog, close, control, ask) {
      const form = $("form", dialog);
      const lists = setupChips(form);
      wire(dialog, { cancel: ask });
      form.onsubmit = (event) => {
        event.preventDefault();
        const data = new FormData(form);
        const experience = months(data, "experience");
        const name = hidden ? p.name : data.get("name").trim();
        if (!name) return fail(form, "Isi nama kandidat.", "name");
        if (experience !== null && !(experience <= 600))
          return fail(form, "Periksa lama pengalaman.", "experience-years");
        const body = {
          ...p,
          name,
          email: hidden ? p.email : data.get("email").trim(),
          phone: hidden ? p.phone : data.get("phone").trim(),
          headline: data.get("headline").trim(),
          skills: lists.skills.get(),
          experience_months: experience,
          education: data.get("education"),
          languages: lists.languages.get(),
          certifications: lists.certifications.get(),
          summary: hidden ? data.get("summary") || p.summary : data.get("summary"),
        };
        busy($("[type=submit]", form), async () => {
          try {
            const saved = await api(
              candidate
                ? `/api/candidates/${candidate.id}/profile?version=${candidate.version}`
                : `/api/jobs/${S.job.id}/candidates`,
              { method: candidate ? "PUT" : "POST", body },
            );
            close();
            await refresh();
            window.dispatchEvent(new Event("recruitai:render"));
            if (!candidate) location.hash = path("kandidat", saved.id);
            toast(
              candidate
                ? "Profil tersimpan dan ditandai sudah diperiksa."
                : "Kandidat ditambahkan.",
            );
          } catch (error) {
            fail(form, error.message);
          }
        });
      };
    },
  });
}

// ── Résumés ──────────────────────────────────────────────────────────────────

const MAX_FILES = 50;

export function uploadSheet(initial = []) {
  const queue = [];
  const ai = S.session.ai_available;
  let stop = null;
  let changed = false;
  sheet({
    title: "Tambah CV",
    body: html`<div class="drop" data-drop>
        ${icon("upload")}
        <p><strong>Tarik PDF ke sini</strong> atau</p>
        <label class="button"
          >Pilih berkas<input type="file" accept="application/pdf,.pdf" multiple
        /></label>
        <small>Hingga ${MAX_FILES} CV, masing-masing maksimal 10 MB dan 20 halaman.</small>
      </div>
      <ul class="queue" aria-live="polite"></ul>
      <label class="switch-row">
        <input type="checkbox" role="switch" name="ai" ${!ai && html`disabled`} />
        <span
          ><strong>Baca dengan bantuan AI</strong>
          <small
            >${ai
              ? "Wajib untuk CV hasil scan. Isi CV dikirim ke Groq, jadi pastikan Anda berhak membagikannya."
              : "Belum diatur di server. CV tetap dibaca di komputer ini tanpa dikirim ke mana pun."}</small
          ></span
        >
      </label>
      <div class="sheet-foot">
        <button type="button" class="button quiet" data-act="manual">Isi manual</button>
        <span class="grow"></span>
        <button type="button" class="button" data-act="close">Tutup</button>
        <button type="button" class="button primary" data-act="start" disabled>Baca CV</button>
      </div>`,
    async onClose() {
      if (!changed) return;
      await refresh().catch((error) => toast(error.message));
      window.dispatchEvent(new Event("recruitai:render"));
    },
    setup(dialog, close, control, ask) {
      const list = $(".queue", dialog);
      const start = $("[data-act=start]", dialog);
      const closer = $("[data-act=close]", dialog);
      const input = $("input[type=file]", dialog);
      const aiSwitch = $("[name=ai]", dialog);
      const drop = $("[data-drop]", dialog);
      const waiting = () => queue.filter((f) => f.state === "ready");

      function draw() {
        put(
          list,
          queue.map(
            (f, i) =>
              html`<li data-state="${f.state}">
                ${f.state === "working"
                  ? html`<span class="spinner"></span>`
                  : icon({ done: "check", error: "info" }[f.state] ?? "file")}
                <span><strong>${f.file.name}</strong><small>${f.note}</small></span>
                ${!stop &&
                f.state === "error" &&
                f.retry &&
                html`<button type="button" class="button small" data-retry="${i}">
                  Coba lagi
                </button>`}
                ${!stop &&
                f.state !== "done" &&
                html`<button
                  type="button"
                  class="icon-button"
                  data-drop-file="${i}"
                  aria-label="Hapus ${f.file.name}"
                >
                  ${icon("x")}
                </button>`}
              </li>`,
          ),
        );
        $$("[data-drop-file]", list).forEach(
          (b) => (b.onclick = () => (queue.splice(Number(b.dataset.dropFile), 1), draw())),
        );
        $$("[data-retry]", list).forEach(
          (b) =>
            (b.onclick = () => {
              Object.assign(queue[b.dataset.retry], { state: "ready", note: "Siap dibaca" });
              draw();
            }),
        );
        const n = waiting().length;
        const finished = queue.some((f) => f.state === "done") && !n && !stop;
        const total = (S.data?.count ?? 0) + queue.filter((f) => f.state === "done").length;
        start.disabled = Boolean(stop) || (!n && !finished);
        start.textContent = finished
          ? total >= 2
            ? "Bandingkan kandidat"
            : "Selesai"
          : n > 1
            ? `Baca ${n} CV`
            : "Baca CV";
        start.dataset.next = finished ? (total >= 2 ? "analyze" : "close") : "read";
        control.dirty = n > 0;
      }
      function add(files) {
        for (const file of files) {
          if (queue.length >= MAX_FILES) {
            toast(`Maksimal ${MAX_FILES} CV sekaligus.`);
            break;
          }
          if (queue.some((f) => f.file.name === file.name && f.file.size === file.size)) continue;
          const problem = !/\.pdf$/i.test(file.name)
            ? "Bukan PDF. Simpan sebagai PDF lalu tambahkan lagi."
            : file.size > 10 * 1024 * 1024
              ? "Lebih dari 10 MB."
              : "";
          queue.push({ file, state: problem ? "error" : "ready", note: problem || "Siap dibaca" });
        }
        draw();
      }
      async function read() {
        stop = new AbortController();
        control.locked = true;
        closer.textContent = "Hentikan";
        input.disabled = aiSwitch.disabled = true;
        for (const f of queue) {
          if (f.state !== "ready" || stop.signal.aborted) continue;
          Object.assign(f, { state: "working", note: "Sedang dibaca" });
          draw();
          const body = new FormData();
          body.append("file", f.file);
          body.append("use_ai", aiSwitch.checked);
          try {
            const saved = await api(`/api/jobs/${S.job.id}/upload`, {
              method: "POST",
              body,
              signal: stop.signal,
            });
            changed = true;
            Object.assign(f, {
              state: "done",
              note: S.blind ? "Selesai dibaca" : `Terbaca sebagai ${saved.name}`,
            });
          } catch (error) {
            Object.assign(f, { state: "error", note: error.message, retry: error.status !== 409 });
          }
        }
        stop = null;
        control.locked = false;
        closer.textContent = "Tutup";
        input.disabled = false;
        aiSwitch.disabled = !ai;
        draw();
      }
      input.onchange = () => (add(input.files), (input.value = ""));
      drop.ondragover = (event) => (event.preventDefault(), drop.classList.add("over"));
      drop.ondragleave = () => drop.classList.remove("over");
      drop.ondrop = (event) => {
        event.preventDefault();
        drop.classList.remove("over");
        if (!stop) add(event.dataTransfer.files);
      };
      wire(dialog, {
        close: () => (stop ? stop.abort() : ask()),
        manual: async () => {
          if (stop) return;
          if (
            waiting().length &&
            !(await confirm({
              title: "Tinggalkan daftar CV?",
              text: "CV yang belum dibaca tidak akan ditambahkan.",
              action: "Tinggalkan",
            }))
          )
            return;
          close();
          profileSheet();
        },
        start: () => {
          if (start.dataset.next === "read") return read();
          if (start.dataset.next === "close") return close();
          busy(
            start,
            async () => {
              await analyze();
              close();
            },
            "Membandingkan…",
          );
        },
      });
      add(initial);
      draw();
    },
  });
}
