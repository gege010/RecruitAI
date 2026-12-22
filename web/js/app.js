/** Shell and routing. Screens live in their own modules. */
import { $, $$, api, html, icon, onSignedOut, put, setupMenus, toast, wire } from "./lib.js";
import { confirm, signIn } from "./dialogs.js";
import { narrow, renderCandidates, stepCandidate } from "./candidates.js";
import { renderCompare } from "./compare.js";
import { renderCriteria } from "./criteria.js";
import { renderActivity, renderHome } from "./jobs.js";
import { renderReport } from "./report.js";
import { mark } from "./sidik.js";
import { loadJobs, path, S, selectJob, setBlind } from "./store.js";

const TABS = [
  ["kandidat", "Kandidat", "people", renderCandidates],
  ["bandingkan", "Bandingkan", "columns", renderCompare],
  ["kriteria", "Kriteria", "sliders", renderCriteria],
  ["laporan", "Laporan", "report", renderReport],
];
const main = $("#main");
let here = location.hash;
let turn = 0;

const parse = () => {
  const [, section, job, tab, id] = location.hash.split("/");
  return { section, job, tab, id };
};

function chrome({ section, tab }) {
  const inJob = section === "l" && S.job;
  const tabs = TABS.map(
    ([key, label, symbol]) =>
      html`<a href="${inJob ? path(key) : ""}" ${key === tab && html`aria-current="page"`}
        >${icon(symbol)}<span>${label}</span></a
      >`,
  );
  put(
    $("#topbar"),
    html`<a class="brand" href="#/" aria-label="RecruitAI, semua lowongan"
        >${mark}<span>RecruitAI</span></a
      >
      ${inJob
        ? html`<details class="menu switcher">
              <summary><span>${S.job.title}</span>${icon("down")}</summary>
              <div class="menu-panel">
                ${S.jobs.map(
                  (j) =>
                    html`<a
                      href="${path("kandidat", "", j)}"
                      ${j.id === S.job.id && html`aria-current="true"`}
                      >${j.title}<small>${j.candidate_count}</small></a
                    >`,
                )}
                <hr />
                <a href="#/">Semua lowongan</a>
              </div>
            </details>
            <nav class="tabs" aria-label="Bagian lowongan">${tabs}</nav>`
        : html`<nav class="tabs plain" aria-label="Utama">
            <a href="#/" ${!section && html`aria-current="page"`}>Lowongan</a
            ><a href="#/aktivitas" ${section === "aktivitas" && html`aria-current="page"`}
              >Aktivitas</a
            >
          </nav>`}
      <div class="utility">
        <button
          type="button"
          class="blind"
          data-act="blind"
          aria-pressed="${S.blind}"
          title="Sembunyikan nama dan kontak agar penilaian berfokus pada bukti"
        >
          ${icon(S.blind ? "eyeOff" : "eye")}<span
            >${S.blind ? "Nama disembunyikan" : "Sembunyikan nama"}</span
          >
        </button>
        ${S.session.password_required &&
        html`<button type="button" class="icon-button" data-act="logout" aria-label="Keluar">
          ${icon("logout")}
        </button>`}
      </div>`,
  );
  const bar = $("#tabbar");
  bar.hidden = !inJob;
  if (inJob) put(bar, tabs);
  wire($("#topbar"), {
    blind: () => {
      if (S.guard?.()) return toast("Simpan perubahan dulu, lalu ubah tampilan nama.");
      setBlind(!S.blind);
      show().then(() => $(".blind")?.focus({ preventScroll: true }));
    },
    logout: async () => {
      await api("/api/logout", { method: "POST" }).catch(() => {});
      location.reload();
    },
  });
}

async function show() {
  const mine = ++turn;
  const route = parse();
  S.guard = null;
  main.setAttribute("aria-busy", "true");
  // Only announce slowness if there is any.
  const slow = setTimeout(
    () => put(main, html`<div class="loading"><span class="spinner"></span>Memuat…</div>`),
    400,
  );
  try {
    if (route.section === "l") {
      await selectJob(route.job);
      if (mine !== turn) return;
      if (!S.job) {
        history.replaceState(null, "", "#/");
        toast("Lowongan itu tidak ditemukan.");
        return show();
      }
      const [key, , , draw] = TABS.find(([k]) => k === route.tab) ?? TABS[0];
      clearTimeout(slow);
      chrome({ ...route, tab: key });
      document.body.dataset.view = key;
      draw(main, route.id);
    } else {
      document.body.dataset.view = "home";
      if (route.section === "aktivitas") await renderActivity(main);
      else {
        S.job = S.data = null;
        await loadJobs();
        if (mine !== turn) return;
        renderHome(main);
      }
      chrome(route);
    }
  } catch (error) {
    if (mine !== turn) return;
    document.title = "RecruitAI";
    put(
      main,
      html`<section class="sheet-surface empty">
        <h1>Halaman ini belum bisa dimuat</h1>
        <p>${error.message}</p>
        <div class="actions">
          <button type="button" class="button primary" data-act="retry">Coba lagi</button>
        </div>
      </section>`,
    );
    wire(main, { retry: show });
  } finally {
    clearTimeout(slow);
    if (mine === turn) main.removeAttribute("aria-busy");
  }
}

async function onRoute() {
  const next = location.hash;
  if (next === here) return;
  if (S.guard?.()) {
    history.replaceState(null, "", here || "#/");
    const leave = await confirm({
      title: "Tinggalkan perubahan ini?",
      text: "Perubahan yang belum disimpan akan hilang.",
      action: "Tinggalkan",
      cancel: "Tetap di sini",
    });
    if (!leave) return;
    S.guard = null;
    history.replaceState(null, "", next || "#/");
  }
  const from = here.split("/");
  const to = next.split("/");
  here = next;
  const sameList = from[2] === to[2] && from[3] === "kandidat" && to[3] === "kandidat";
  const scroll = $(".rows")?.scrollTop;
  const page = window.scrollY;
  await show();
  if (sameList) {
    if ($(".rows") && scroll) $(".rows").scrollTop = scroll;
    if (narrow.matches) {
      // Opening a person starts at the top; going back returns to the same row.
      if (to[4]) {
        onRoute.list = page;
        window.scrollTo(0, 0);
        $(".dossier h2")?.focus({ preventScroll: true });
      } else window.scrollTo(0, onRoute.list ?? 0);
    } else {
      const current = $(".rows [aria-current]");
      current?.scrollIntoView({ block: "nearest" });
      current?.focus({ preventScroll: true });
    }
  } else {
    window.scrollTo(0, 0);
    main.focus({ preventScroll: true });
  }
}

async function start() {
  setupMenus();
  onSignedOut(signIn);
  window.addEventListener("recruitai:render", () => {
    here = location.hash;
    show();
  });
  window.addEventListener("recruitai:chrome", () => chrome(parse()));
  narrow.addEventListener("change", () => !S.guard?.() && !$("dialog[open]") && show());
  window.addEventListener("beforeunload", (event) => {
    if (S.guard?.()) event.preventDefault();
  });
  window.addEventListener("dragover", (event) => event.preventDefault());
  window.addEventListener("drop", (event) => event.preventDefault());
  document.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || $("dialog[open]")) return;
    if (event.target.closest("input, textarea, select")) return;
    if (event.key === "j") stepCandidate(1);
    if (event.key === "k") stepCandidate(-1);
  });
  try {
    S.session = await api("/api/session");
    if (!S.session.authenticated) {
      if (!S.session.password_required)
        throw new Error("Atur RECRUITAI_PASSWORD di server untuk mengizinkan akses dari jaringan.");
      await signIn();
      S.session = await api("/api/session");
    }
    await loadJobs();
    // Routes are resolved against loaded jobs, so listen only from here on.
    here = location.hash;
    window.addEventListener("hashchange", onRoute);
    await show();
  } catch (error) {
    main.removeAttribute("aria-busy");
    put(
      main,
      html`<section class="sheet-surface empty">
        <h1>RecruitAI belum terhubung</h1>
        <p>${error.message}</p>
        <div class="actions">
          <button type="button" class="button primary" data-act="retry">Coba lagi</button>
        </div>
      </section>`,
    );
    wire(main, { retry: () => location.reload() });
  }
}
start();
