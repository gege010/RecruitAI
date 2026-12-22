/** Home: every position, the first-run welcome, and the activity log. */
import { $$, api, busy, html, icon, put, toast, when, wire } from "./lib.js";
import { confirm } from "./dialogs.js";
import { jobSheet } from "./forms.js";
import { sidik } from "./sidik.js";
import { effective, loadJobs, path, S, selectJob } from "./store.js";

export function renderHome(main) {
  document.title = "Lowongan · RecruitAI";
  if (!S.jobs.length) return renderWelcome(main);
  const progress = (j) => {
    if (!j.candidate_count) return "Belum ada kandidat";
    const parts = [`${j.candidate_count} kandidat`];
    if (j.counts.new) parts.push(`${j.counts.new} menunggu keputusan`);
    if (j.counts.shortlisted) parts.push(`${j.counts.shortlisted} shortlist`);
    return parts.join(", ");
  };
  const open = S.jobs.filter((j) => j.status !== "closed");
  const closed = S.jobs.filter((j) => j.status === "closed");
  const list = (jobs) =>
    html`<ul class="jobs">
      ${jobs.map(
        (j) =>
          html`<li>
            <a href="${path("kandidat", "", j)}"
              >${sidik(Object.fromEntries(Object.keys(j.weights).map((k) => [k, 1])), effective(j))}
              <span
                ><strong>${j.title}</strong
                ><small>${[j.department, j.location].filter(Boolean).join(" · ")}</small></span
              >
              <span class="progress-text">${progress(j)}</span></a
            >
            <details class="menu">
              <summary class="icon-button" aria-label="Tindakan untuk ${j.title}">
                ${icon("dots")}
              </summary>
              <div class="menu-panel right">
                <button type="button" data-act="edit" data-id="${j.id}">
                  ${icon("pencil")}Ubah posisi
                </button>
                <button type="button" data-act="toggle" data-id="${j.id}">
                  ${icon(j.status === "closed" ? "refresh" : "check")}${j.status === "closed"
                    ? "Buka kembali"
                    : "Tutup lowongan"}
                </button>
                <button type="button" class="danger" data-act="remove" data-id="${j.id}">
                  ${icon("trash")}Hapus permanen
                </button>
              </div>
            </details>
          </li>`,
      )}
    </ul>`;
  put(
    main,
    html`<section class="sheet-surface page home">
      <header class="page-head">
        <div><h1>Lowongan</h1></div>
        <button type="button" class="button primary" data-act="new">
          ${icon("plus")}Buat lowongan
        </button>
      </header>
      ${open.length ? list(open) : html`<p class="none">Tidak ada lowongan yang terbuka.</p>`}
      ${closed.length > 0 &&
      html`<h2>Ditutup</h2>
        ${list(closed)}`}
    </section>`,
  );
  const find = (button) => S.jobs.find((j) => j.id === button.dataset.id);
  const reload = async () => {
    await loadJobs();
    if ($$(".home", main).length) renderHome(main);
    window.dispatchEvent(new Event("recruitai:chrome"));
  };
  wire(main, {
    new: () => jobSheet(),
    edit: (b) => jobSheet(find(b)),
    toggle: async (b) => {
      const job = find(b);
      const status = job.status === "closed" ? "open" : "closed";
      try {
        await api(`/api/jobs/${job.id}`, { method: "PUT", body: { ...job, status } });
        await reload();
        toast(status === "closed" ? `${job.title} ditutup.` : `${job.title} dibuka kembali.`);
      } catch (error) {
        toast(error.message);
      }
    },
    remove: async (b) => {
      const job = find(b);
      const yes = await confirm({
        title: `Hapus ${job.title}?`,
        text: `Lowongan ini beserta ${job.candidate_count} kandidat, catatan, dan semua hasil analisisnya dihapus permanen. Tindakan ini tidak bisa diurungkan.`,
        action: "Hapus permanen",
        danger: true,
      });
      if (!yes) return;
      try {
        await api(`/api/jobs/${job.id}`, { method: "DELETE" });
        if (S.job?.id === job.id) S.job = S.data = null;
        await reload();
        toast("Lowongan dihapus.");
      } catch (error) {
        toast(error.message);
      }
    },
  });
}

function renderWelcome(main) {
  document.title = "RecruitAI";
  const weights = { skills: 38, experience: 26, education: 14, languages: 12, certifications: 10 };
  const values = {
    skills: 0.86,
    experience: 1,
    education: 1,
    languages: 0.62,
    certifications: 0.4,
  };
  put(
    main,
    html`<section class="sheet-surface welcome">
      <div>
        <h1>Pilih orang dari buktinya.</h1>
        <p>
          RecruitAI membaca CV, mencari bukti untuk setiap persyaratan, lalu menjelaskan alasan di
          balik setiap peringkat. Keputusannya tetap milik Anda.
        </p>
        <div class="actions">
          <button type="button" class="button primary large" data-act="new">Buat lowongan</button>
          <button type="button" class="button large" data-act="demo">
            Coba dengan data contoh
          </button>
        </div>
      </div>
      <figure>
        ${sidik(values, weights, { className: "large hero" })}
        <figcaption>
          Ini sidik bukti. Tiap lengkung mewakili satu kriteria: tebalnya menunjukkan bobot, panjang
          tintanya menunjukkan seberapa terpenuhi.
        </figcaption>
      </figure>
    </section>`,
  );
  wire(main, {
    new: () => jobSheet(),
    demo: (button) =>
      busy(
        button,
        async () => {
          const { id } = await api("/api/demo", { method: "POST" });
          await loadJobs();
          await selectJob(id);
          location.hash = path();
        },
        "Menyiapkan…",
      ),
  });
  import("./sidik.js").then(({ draw }) => draw($$("figure svg", main)[0]));
}

export async function renderActivity(main) {
  document.title = "Aktivitas · RecruitAI";
  const log = await api("/api/audit");
  const days = Map.groupBy(log, (a) =>
    new Intl.DateTimeFormat("id-ID", {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone: "Asia/Jakarta",
    }).format(new Date(a.created_at)),
  );
  const subject = (a) => {
    if (a.candidate)
      return html`<a href="#/l/${a.job_id}/kandidat/${a.candidate_id}"
          >${S.blind ? `Kandidat ${a.candidate_id.slice(0, 4).toUpperCase()}` : a.candidate}</a
        >
        · ${a.job}`;
    if (a.job) return html`<a href="#/l/${a.job_id}/kandidat">${a.job}</a>`;
    return "Data sudah dihapus";
  };
  put(
    main,
    html`<section class="sheet-surface page activity">
      <header class="page-head">
        <div>
          <h1>Aktivitas</h1>
          <p>200 catatan terakhir di ruang kerja ini.</p>
        </div>
      </header>
      ${log.length
        ? [...days].map(
            ([day, entries]) =>
              html`<h2>${day}</h2>
                <ol>
                  ${entries.map(
                    (a) =>
                      html`<li>
                        <time datetime="${a.created_at}"
                          >${when(a.created_at).split(/[ ,]+/).at(-1)}</time
                        ><strong>${a.action}</strong><span>${subject(a)}</span>
                      </li>`,
                  )}
                </ol>`,
          )
        : html`<p class="none">Belum ada aktivitas. Setiap perubahan akan tercatat di sini.</p>`}
    </section>`,
  );
}
