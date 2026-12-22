/** Small shared toolkit: safe markup, icons, formatting, requests, notices. */

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

class Markup {
  constructor(text) {
    this.text = text;
  }
  toString() {
    return this.text;
  }
}
const ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const render = (value) => {
  if (value instanceof Markup) return value.text;
  if (Array.isArray(value)) return value.map(render).join("");
  if (value === null || value === undefined || value === false) return "";
  return String(value).replace(/[&<>"']/g, (c) => ENTITIES[c]);
};
/** Tagged template that escapes every value unless it is itself `html`. */
export const html = (strings, ...values) =>
  new Markup(strings.reduce((out, part, i) => out + render(values[i - 1]) + part));
export const put = (element, markup) => {
  element.innerHTML = render(markup);
  return element;
};

const ICONS = {
  plus: "M12 5v14M5 12h14",
  x: "M6 6l12 12M18 6 6 18",
  check: "M5 12.5l4.5 4.5L19 7.5",
  minus: "M6 12h12",
  search: "M20 20l-4.2-4.2M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0",
  down: "M7 10l5 5 5-5",
  left: "M14.5 6 8.5 12l6 6",
  right: "M9.5 6l6 6-6 6",
  upload: "M12 15V4M7.5 8.5 12 4l4.5 4.5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4",
  download: "M12 4v11M7.5 10.5 12 15l4.5-4.5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4",
  eye: "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  eyeOff:
    "M4 4l16 16M9.9 5.7A9 9 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-3 3.7M6.3 7.3A16 16 0 0 0 2.5 12S6 18.5 12 18.500a9.5 9.5 0 0 0 4.3-1.050M10 10a3 3 0 0 0 4 4",
  dots: "M12 6h.01M12 12h.01M12 18h.01",
  pencil: "M14.5 5.500l4 4L8 20H4v-4zM12.5 7.500l4 4",
  trash: "M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v5M14 11v5",
  file: "M13.5 3H6v18h12V7.500zM13.5 3v4.500H18M9 12.500h6M9 16h4",
  printer: "M7 9V4h10v5M7 17H4V9h16v8h-3M7 14h10v6H7z",
  logout: "M10 4H5v16h5M10 12h10M16.5 8.5 20 12l-3.5 3.5",
  clock: "M12 7.500V12l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0",
  people: "M15 8.500a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0M4.5 20c.5-4 3.3-6 7-6s6.5 2 7 6",
  columns: "M4 5h6.500v14H4zM13.5 5H20v14h-6.500z",
  sliders:
    "M4 8h9M17 8h3M4 16h3M11 16h9M17 8a2 2 0 1 1-4 0 2 2 0 0 1 4 0M11 16a2 2 0 1 1-4 0 2 2 0 0 1 4 0",
  report: "M6 3h12v18H6zM9 8h6M9 12h6M9 16h3",
  refresh: "M19.5 9A8 8 0 0 0 5 8.500M4.5 4.500v4.500H9M4.5 15a8 8 0 0 0 14.5.5M19.5 19.500V15H15",
  briefcase: "M4 8h16v11H4zM9 8V5h6v3M4 13h16",
  info: "M12 11v5.500M12 7.500h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0",
};
export const icon = (name) =>
  html`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}" /></svg>`;

// ── Words ────────────────────────────────────────────────────────────────────

export const CRITERIA = {
  skills: "Keahlian",
  experience: "Pengalaman",
  education: "Pendidikan",
  languages: "Bahasa",
  certifications: "Sertifikasi",
};
export const STATUS = {
  new: "Belum ditinjau",
  shortlisted: "Shortlist",
  hold: "Pertimbangkan",
  rejected: "Tidak dilanjutkan",
};
export const LEVELS = {
  SMA: "SMA/SMK",
  D3: "Diploma",
  S1: "Sarjana",
  S2: "Magister",
  S3: "Doktor",
};
export const number = (value) => value.toLocaleString("id-ID", { maximumFractionDigits: 1 });
export const when = (value) =>
  new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta",
  }).format(new Date(value));
export const duration = (months) => {
  if (months === null || months === undefined) return "Belum diketahui";
  const years = Math.floor(months / 12);
  const rest = months % 12;
  return [years && `${years} tahun`, (rest || !years) && `${rest} bulan`].filter(Boolean).join(" ");
};
/** Round shares so that they still add up to exactly 100. */
export function wholePercent(weights) {
  const keys = Object.keys(weights);
  const sum = keys.reduce((a, k) => a + weights[k], 0) || 1;
  const exact = keys.map((k) => (weights[k] / sum) * 100);
  const whole = exact.map(Math.floor);
  let left = 100 - whole.reduce((a, b) => a + b, 0);
  exact
    .map((v, i) => [v - whole[i], i])
    .sort((a, b) => b[0] - a[0])
    .forEach(([, i]) => left-- > 0 && whole[i]++);
  return Object.fromEntries(keys.map((k, i) => [k, whole[i]]));
}

// ── Requests ─────────────────────────────────────────────────────────────────

let signIn = null;
export const onSignedOut = (handler) => (signIn = handler);

const FIELD_NAMES = {
  title: "nama posisi",
  required_skills: "keahlian",
  required_experience_months: "pengalaman",
  name: "nama",
  skills: "keahlian",
  experience_months: "lama pengalaman",
  weights: "bobot",
};
function explain(detail) {
  if (!Array.isArray(detail)) return detail;
  const own = detail.find((d) => d.msg?.startsWith("Value error, "));
  if (own) return own.msg.slice(13);
  const field = detail[0]?.loc?.find((part) => FIELD_NAMES[part]);
  return field ? `Periksa isian ${FIELD_NAMES[field]}.` : "Ada isian yang belum sesuai.";
}

export async function api(path, { method = "GET", body, signal } = {}) {
  const form = body instanceof FormData;
  const timeout = AbortSignal.timeout(150000);
  let response;
  try {
    response = await fetch(path, {
      method,
      body: body && !form ? JSON.stringify(body) : body,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      headers: {
        "X-RecruitAI-Request": "1",
        ...(body && !form ? { "Content-Type": "application/json" } : {}),
      },
    });
  } catch (error) {
    if (signal?.aborted) throw new Error("Dibatalkan.");
    throw new Error(
      error.name === "TimeoutError"
        ? "Server terlalu lama merespons. Coba lagi."
        : "Tidak dapat terhubung ke server. Periksa koneksi, lalu coba lagi.",
    );
  }
  if (response.status === 401 && signIn && !path.endsWith("/login")) {
    // The page underneath stays as it was, so nothing typed is lost.
    await signIn();
    return api(path, { method, body, signal });
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const failure = new Error(explain(payload.detail) || "Permintaan gagal. Coba lagi.");
    failure.status = response.status;
    throw failure;
  }
  return payload;
}

// ── Notices and actions ──────────────────────────────────────────────────────

let hide;
export function toast(message, action) {
  const box = $("#toast");
  put(
    box,
    html`<span>${message}</span>${action && html`<button type="button">${action.label}</button>`}`,
  );
  // A modal dialog makes the rest of the page inert, so the notice moves into it.
  const top = $$("dialog[open]").at(-1);
  (top ?? document.body).append(box);
  box.classList.add("shown");
  const button = $("button", box);
  if (button)
    button.onclick = () => {
      box.classList.remove("shown");
      action.run();
    };
  clearTimeout(hide);
  hide = setTimeout(() => box.classList.remove("shown"), action ? 8000 : 4500);
}

/** Run an async action once, showing progress on its button. */
export async function busy(button, work, label) {
  if (button.getAttribute("aria-busy") === "true") return;
  const before = [...button.childNodes];
  button.setAttribute("aria-busy", "true");
  button.disabled = true;
  if (label) button.textContent = label;
  try {
    await work();
  } catch (error) {
    toast(error.message);
  } finally {
    button.removeAttribute("aria-busy");
    button.disabled = false;
    if (label) button.replaceChildren(...before);
  }
}

/** Wire elements marked data-act="name" to handlers[name](element, event). */
export function wire(root, handlers) {
  for (const element of $$("[data-act]", root)) {
    const handler = handlers[element.dataset.act];
    if (handler) element.onclick = (event) => handler(element, event);
  }
}

/** Menus are <details>; close them on outside click, Escape, or choosing an item. */
export function setupMenus() {
  document.addEventListener("click", (event) => {
    for (const menu of $$("details.menu[open]"))
      if (!menu.contains(event.target) || event.target.closest(".menu-panel a, .menu-panel button"))
        menu.open = false;
  });
  document.addEventListener("keydown", (event) => {
    const menu = event.key === "Escape" && $("details.menu[open]");
    if (!menu) return;
    menu.open = false;
    $("summary", menu).focus();
  });
}
