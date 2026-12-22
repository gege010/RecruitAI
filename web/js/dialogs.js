/** Sheets, confirmations and sign-in. All use the native <dialog> top layer. */
import { $, api, busy, html, icon, put } from "./lib.js";
import { mark } from "./sidik.js";

let count = 0;

/**
 * Open a sheet. `body` is markup; `setup(dialog, close)` wires it.
 * Edits are protected: closing a changed form asks first.
 */
export function sheet({ title, body, setup, wide = false, onClose }) {
  const back = document.activeElement;
  const id = `sheet-${++count}`;
  const dialog = document.createElement("dialog");
  dialog.className = `sheet${wide ? " wide" : ""}`;
  dialog.setAttribute("aria-labelledby", id);
  put(
    dialog,
    html`<header class="sheet-head">
        <h2 id="${id}">${title}</h2>
        <button type="button" class="icon-button" data-close aria-label="Tutup">
          ${icon("x")}
        </button>
      </header>
      <div class="sheet-body">${body}</div>`,
  );
  document.body.append(dialog);
  const control = { dirty: false, locked: false };
  const close = () => {
    dialog.close();
    const toast = $("#toast", dialog);
    if (toast) document.body.append(toast);
    dialog.remove();
    if (back?.isConnected) back.focus({ preventScroll: true });
    onClose?.();
  };
  const ask = async () => {
    if (control.locked) return;
    if (
      control.dirty &&
      !(await confirm({
        title: "Tutup tanpa menyimpan?",
        text: "Isian yang belum disimpan akan hilang.",
        action: "Tutup tanpa menyimpan",
        cancel: "Lanjut mengisi",
      }))
    )
      return;
    close();
  };
  dialog.addEventListener("cancel", (event) => {
    if (event.target !== dialog) return;
    event.preventDefault();
    ask();
  });
  dialog.addEventListener("input", () => (control.dirty = true));
  $("[data-close]", dialog).onclick = ask;
  setup?.(dialog, close, control, ask);
  dialog.showModal();
  $("[autofocus]", dialog)?.focus();
  return { dialog, close, control };
}

export function confirm({ title, text, action, cancel = "Batal", danger = false }) {
  return new Promise((resolve) => {
    const back = document.activeElement;
    const dialog = document.createElement("dialog");
    dialog.className = "sheet small";
    dialog.setAttribute("role", "alertdialog");
    dialog.setAttribute("aria-label", title);
    put(
      dialog,
      html`<div class="sheet-body">
        <h2>${title}</h2>
        <p>${text}</p>
        <div class="sheet-foot">
          <button type="button" class="button" value="no" autofocus>${cancel}</button>
          <button type="button" class="button ${danger ? "danger" : "primary"}" value="yes">
            ${action}
          </button>
        </div>
      </div>`,
    );
    const finish = (answer) => {
      dialog.close();
      dialog.remove();
      if (back?.isConnected) back.focus({ preventScroll: true });
      resolve(answer);
    };
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      event.stopPropagation();
      finish(false);
    });
    dialog.querySelectorAll("button").forEach((b) => (b.onclick = () => finish(b.value === "yes")));
    document.body.append(dialog);
    dialog.showModal();
  });
}

let pending = null;
/** Resolves once the workspace password is accepted. Work underneath is untouched. */
export function signIn() {
  pending ??= new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = "sheet small login";
    dialog.setAttribute("aria-labelledby", "login-title");
    put(
      dialog,
      html`<form class="sheet-body" novalidate>
        ${mark}
        <h2 id="login-title">Masuk ke RecruitAI</h2>
        <p>Gunakan kata sandi ruang kerja tim Anda.</p>
        <div class="field">
          <label for="password">Kata sandi</label>
          <div class="with-button">
            <input id="password" type="password" autocomplete="current-password" autofocus />
            <button
              type="button"
              class="icon-button"
              aria-label="Tampilkan kata sandi"
              aria-pressed="false"
            >
              ${icon("eye")}
            </button>
          </div>
        </div>
        <p class="form-error" role="alert"></p>
        <button class="button primary block" type="submit">Masuk</button>
      </form>`,
    );
    dialog.addEventListener("cancel", (event) => event.preventDefault());
    const input = $("input", dialog);
    const peek = $(".with-button button", dialog);
    peek.onclick = () => {
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      peek.setAttribute("aria-pressed", show);
      put(peek, icon(show ? "eyeOff" : "eye"));
    };
    $("form", dialog).onsubmit = (event) => {
      event.preventDefault();
      busy($("[type=submit]", dialog), async () => {
        try {
          await api("/api/login", { method: "POST", body: { password: input.value } });
        } catch (error) {
          $(".form-error", dialog).textContent = error.message;
          input.setAttribute("aria-invalid", "true");
          input.select();
          return;
        }
        dialog.close();
        dialog.remove();
        pending = null;
        resolve();
      });
    };
    document.body.append(dialog);
    dialog.showModal();
  });
  return pending;
}
