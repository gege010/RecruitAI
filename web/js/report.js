/** Report: what a hiring manager needs, on one printable page. */
import { $, api, busy, html, icon, number, put, STATUS, toast, when, wire } from "./lib.js";
import { sidik } from "./sidik.js";
import { effective, nameOf, path, redact, refresh, S } from "./store.js";

/** The model only ever saw "Kandidat 1"; names are filled in here, on this screen. */
function withNames(text) {
  const { order } = S.data.run;
  return text.replace(/Kandidat (\d+)/g, (whole, n) => {
    const person = S.data.items.find((c) => c.id === order[n - 1]);
    return person ? nameOf(person) : whole;
  });
}

export function renderReport(main) {
  document.title = `Laporan · ${S.job.title} · RecruitAI`;
  const { run, items, stale, counts, count } = S.data;
  if (!run) {
    put(
      main,
      html`<section class="sheet-surface empty">
        ${sidik(null, effective(S.job), { className: "large" })}
        <h1>Laporan</h1>
        <p>Laporan tersedia setelah kandidat diberi peringkat.</p>
        <div class="actions"><a class="button primary" href="${path()}">Buka kandidat</a></div>
      </section>`,
    );
    return;
  }
  const { report } = run;
  const ranked = items.filter((c) => c.result);
  const decided = count - counts.new;
  const file = (format) => `/api/jobs/${S.job.id}/export?format=${format}`;
  put(
    main,
    html`<section class="sheet-surface page report">
      <header class="page-head">
        <div>
          <h1>${S.job.title}</h1>
          <p>${report.total} kandidat dibandingkan ${when(run.created_at)} WIB</p>
        </div>
        <div class="actions no-print">
          <button type="button" class="button" data-act="print">${icon("printer")}Cetak</button>
          <details class="menu">
            <summary class="button primary">${icon("download")}Unduh${icon("down")}</summary>
            <div class="menu-panel right">
              <a href="${file("xlsx")}" download>Excel (.xlsx)</a
              ><a href="${file("csv")}" download>CSV</a> ${S.blind &&
              html`<p>Berkas unduhan tetap memuat nama.</p>`}
            </div>
          </details>
        </div>
      </header>
      ${stale &&
      html`<div class="check no-print">
        <p>
          <strong>Ada perubahan sejak peringkat ini dibuat.</strong> Perbarui peringkat agar
          laporannya mutakhir.
        </p>
        <a class="button small" href="${path()}">Buka kandidat</a>
      </div>`}
      <div class="brief">
        <section>
          <h2>Ringkasan</h2>
          ${run.ai_summary
            ? html`<p class="prose">${withNames(run.ai_summary)}</p>
                <p class="origin">
                  Ditulis AI dari skor dan bukti tanpa nama. Periksa sebelum dibagikan.
                </p>`
            : false}
          <ul class="notes">
            ${report.notes.map((n) => html`<li>${n}</li>`)}
            <li>
              ${decided === 0
                ? "Belum ada keputusan yang dicatat."
                : `${decided} dari ${count} kandidat sudah diputuskan, ${counts.shortlisted} masuk shortlist.`}
            </li>
          </ul>
          ${S.session.ai_available &&
          !stale &&
          html`<button type="button" class="button small no-print" data-act="summary">
              ${icon("pencil")}${run.ai_summary
                ? "Tulis ulang ringkasan"
                : "Tulis ringkasan dengan AI"}
            </button>
            <p class="hint no-print">Nama dan kontak tidak dikirim ke AI.</p>`}
        </section>
        <section>
          <h2>Ketersediaan keahlian</h2>
          <ul class="supply">
            ${report.skills.map(
              (s) =>
                html`<li>
                  <span>${s.skill}</span
                  ><progress max="${s.total}" value="${s.count}" aria-label="${s.skill}"></progress
                  ><span>${s.count} dari ${s.total}</span>
                </li>`,
            )}
          </ul>
        </section>
      </div>
      <section>
        <h2>Peringkat</h2>
        <div class="table-frame" tabindex="0" role="region" aria-label="Tabel peringkat">
          <table class="ranking">
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Kandidat</th>
                <th scope="col">Kesesuaian</th>
                <th scope="col">Yang perlu dicermati</th>
                <th scope="col">Keputusan</th>
              </tr>
            </thead>
            <tbody>
              ${ranked.map((c) => {
                const x = c.result.explanation;
                return html`<tr>
                  <td>${c.result.rank}</td>
                  <th scope="row"><a href="${path("kandidat", c.id)}">${nameOf(c)}</a></th>
                  <td><strong>${number(c.result.score)}</strong><small>${x.fit}</small></td>
                  <td>
                    ${[...x.unknown.map((u) => `${u}.`), ...x.gaps].slice(0, 2).join(" ") ||
                    "Semua persyaratan terbukti."}
                  </td>
                  <td>
                    <span class="status ${c.status}">${STATUS[c.status]}</span>${c.note &&
                    html`<small>${redact(c.note, c)}</small>`}
                  </td>
                </tr>`;
              })}
            </tbody>
          </table>
        </div>
        <p class="origin">
          Skor menunjukkan kecocokan bukti di CV dengan persyaratan, bukan ramalan kinerja.
          Keputusan tetap dibuat oleh tim.
        </p>
      </section>
    </section>`,
  );
  wire(main, {
    print: () => window.print(),
    summary: (button) =>
      busy(
        button,
        async () => {
          const shown = $(".report", main);
          await api(`/api/jobs/${S.job.id}/summary`, { method: "POST" });
          await refresh();
          if (shown.isConnected) renderReport(main);
          toast("Ringkasan selesai ditulis.");
        },
        "Menulis…",
      ),
  });
}
