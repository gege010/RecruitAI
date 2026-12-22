/**
 * End-to-end checks in a real browser. Each scenario gets its own server and an
 * empty temporary database, so they run in parallel and never touch real data.
 *
 *   npm run test:browser              uses Playwright's Chromium
 *   BROWSER_CHANNEL=chrome npm run …  uses the installed Chrome
 *   SCREENSHOTS=1 npm run …           refreshes docs/screenshots
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import { chromium } from "playwright";

const windows = process.platform === "win32";
const local = windows ? ".venv/Scripts/python.exe" : ".venv/bin/python";
const python = process.env.PYTHON || (existsSync(local) ? local : "python");
const folder = mkdtempSync(join(tmpdir(), "recruitai-"));
const servers = [];

async function serve(port, env = {}) {
  const server = spawn(
    python,
    [
      "-m",
      "uvicorn",
      "server.main:app",
      "--host",
      "127.0.0.1",
      "--port",
      port,
      "--no-access-log",
      "--log-level",
      "warning",
    ],
    {
      env: {
        ...process.env,
        GROQ_API_KEY: "",
        RECRUITAI_PASSWORD: "",
        RECRUITAI_DB: join(folder, `${port}.sqlite3`),
        ...env,
      },
      stdio: ["ignore", "ignore", "inherit"],
    },
  );
  servers.push(server);
  const base = `http://127.0.0.1:${port}/`;
  for (let i = 0; i < 100; i++) {
    if (
      await fetch(`${base}health`).then(
        (r) => r.ok,
        () => false,
      )
    )
      return base;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Server on ${port} did not start.`);
}

/** The smallest valid PDF with one page of selectable text. */
function pdf(lines) {
  const text = lines.map((l) => `(${l.replace(/[()\\]/g, "\\$&")}) Tj T*`).join("\n");
  const stream = `BT /F1 11 Tf 16 TL 60 770 Td\n${text}\nET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const start = out.length;
  out += `xref\n0 6\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  return Buffer.from(`${out}trailer << /Size 6 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`);
}

async function open(browser, base, viewport, extra = {}) {
  const context = await browser.newContext({ viewport, reducedMotion: "reduce", ...extra });
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("response", (r) => r.status() >= 500 && problems.push(`${r.status()} ${r.url()}`));
  page.setDefaultTimeout(8000);
  await page.goto(base);
  const scan = async (name) => {
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    assert.deepEqual(
      violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`),
      [],
      `accessibility: ${name}`,
    );
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(overflow <= 0, `${name} overflows by ${overflow}px`);
  };
  const shot = async (name) => {
    if (!process.env.SCREENSHOTS) return;
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `docs/screenshots/${name}.png` });
  };
  const button = (name, exact = true) => page.getByRole("button", { name, exact });
  const tab = (name) => page.locator(".tabs:visible, .tabbar:visible").getByText(name).click();
  return { context, page, problems, scan, shot, button, tab };
}

async function desktop(browser) {
  const t = await open(browser, await serve("8021"), { width: 1440, height: 900 });
  const { page, button, tab, scan, shot } = t;
  const toast = (text) => page.locator("#toast.shown", { hasText: text }).waitFor();
  const row = (name) => page.locator(".row", { hasText: name });

  await page.getByRole("heading", { name: "Pilih orang dari buktinya." }).waitFor();
  await scan("welcome");
  await shot("mulai");
  await button("Coba dengan data contoh").click();
  await page.locator(".dossier h2", { hasText: "Nadia Putri" }).waitFor();
  assert.equal(await page.locator(".row").count(), 8);
  await scan("candidates");
  await row("Clara").click();
  await page.locator(".dossier h2", { hasText: "Clara Wijaya" }).waitFor();
  await shot("kandidat");

  // Keyboard: J and K move through people, browser Back returns.
  await page.keyboard.press("j");
  await page.locator(".dossier h2", { hasText: "Raka Pratama" }).waitFor();
  await page.keyboard.press("k");
  await page.locator(".dossier h2", { hasText: "Clara Wijaya" }).waitFor();
  await page.goBack();
  await page.locator(".dossier h2", { hasText: "Raka Pratama" }).waitFor();

  // Decide, undo, and decide again. Declining needs a reason.
  await button("Shortlist").click();
  await toast("shortlist");
  await row("Raka").getByText("Shortlist").waitFor();
  await button("Urungkan").click();
  await row("Raka").getByText("Shortlist").waitFor({ state: "detached" });
  await row("Yohanes").click();
  await button("Tidak dilanjutkan").click();
  await button("Simpan keputusan").click();
  await page.getByText("Tulis alasannya agar keputusan ini bisa ditelusuri.").waitFor();
  await scan("decline reason");
  await button("Pengalaman di bawah minimum").click();
  await button("Simpan keputusan").click();
  await row("Yohanes").getByText("Tidak dilanjutkan").waitFor();
  await row("Nadia").click();
  await button("Shortlist").click();
  await row("Nadia").getByText("Shortlist").waitFor();

  // Search and filter.
  await page.getByLabel("Cari kandidat").fill("graphql");
  assert.equal(await page.locator(".row").count(), 1);
  await page.getByLabel("Cari kandidat").fill("tidak ada");
  await button("Hapus filter").click();
  await page.getByLabel("Saring menurut keputusan").selectOption("rejected");
  await page.waitForFunction(() => document.querySelectorAll(".row").length === 1);
  await page.getByLabel("Saring menurut keputusan").selectOption("all");

  // Completing an unknown fact marks the ranking stale until it is refreshed.
  await row("Bima").click();
  await page.locator(".dossier h2", { hasText: "Bima" }).waitFor();
  await page.locator(".dossier summary[aria-label='Tindakan lain']").click();
  await button("Periksa profil").click();
  await scan("profile sheet");
  await page.getByRole("dialog").getByLabel("tahun").fill("5");
  await button("Simpan, sudah diperiksa").click();
  await button("Perbarui peringkat").click();
  await toast("Peringkat diperbarui.");
  assert.equal(await row("Bima").locator(".rank").textContent(), "2");

  await tab("Bandingkan");
  await page.getByRole("heading", { name: "Bandingkan" }).waitFor();
  assert.equal(await page.locator(".compare thead th").count(), 3);
  await page.locator(".adder select").selectOption({ index: 1 });
  assert.equal(await page.locator(".compare thead th").count(), 4);
  await page.locator(".compare [data-act=drop]").last().click();
  await scan("compare");
  await shot("bandingkan");

  // Weights always total 100, and unsaved changes are protected.
  await tab("Kriteria");
  const skills = page.getByRole("slider", { name: "Keahlian" });
  await skills.fill("70");
  const total = async () =>
    (await page.locator(".weight output").allTextContents()).reduce((a, x) => a + parseInt(x), 0);
  assert.equal(await total(), 100);
  await scan("criteria");
  await shot("kriteria");
  await tab("Laporan");
  await button("Tetap di sini").click();
  assert.equal(await skills.inputValue(), "70");
  await button("Simpan dan perbarui peringkat").click();
  await toast("Kriteria tersimpan");
  await page.locator("[data-act=save]:disabled:not([aria-busy])").waitFor();
  await button("Bandingkan berpasangan").click();
  await page.locator(".verdict-line[data-ok=true]").waitFor();
  await page.locator(".pairing").nth(0).locator("label").nth(0).click();
  await page.locator(".pairing").nth(1).locator("label").nth(6).click();
  await page.locator(".verdict-line[data-ok=false]").waitFor();
  assert.ok(await button("Simpan dan perbarui peringkat").isDisabled());
  await scan("pairwise");
  await button("Kembalikan").click();
  await button("Bandingkan berpasangan").click();
  await page.locator(".verdict-line[data-ok=true]").waitFor();
  await page.locator(".pairing").nth(2).locator("label").nth(2).click();
  await page.locator(".verdict-line[data-ok=true]").waitFor();

  // Leave while the ranking is still being updated: the next screen must catch up.
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route("**/analyze", async (route) => {
    await held;
    await route.continue();
  });
  const saved = page.waitForRequest("**/analyze");
  await button("Simpan dan perbarui peringkat").click();
  await saved;
  await tab("Laporan");
  const scores = page.locator(".ranking tbody td strong");
  await scores.first().waitFor();
  const old = (await scores.allTextContents()).join();
  release();
  await page.waitForFunction(
    (before) =>
      [...document.querySelectorAll(".ranking tbody td strong")]
        .map((s) => s.textContent)
        .join() !== before,
    old,
  );
  await page.unroute("**/analyze");
  await scan("report");
  await shot("laporan");
  for (const [name, extension] of [
    ["Excel (.xlsx)", "xlsx"],
    ["CSV", "csv"],
  ]) {
    await page.locator(".report summary").click();
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("link", { name }).click(),
    ]);
    assert.equal(file.suggestedFilename(), `recruitai-hasil-seleksi.${extension}`);
  }

  // Blind review leaves no name on any screen.
  await page.locator(".blind").click();
  for (const view of ["Laporan", "Bandingkan", "Kandidat"]) {
    await tab(view);
    await page.getByRole("heading", { level: 1 }).waitFor();
    await page.waitForFunction(() => !document.querySelector("main").hasAttribute("aria-busy"));
    const markup = await page.locator("main").innerHTML();
    assert.ok(!/nadia|clara|putri|@example/i.test(markup), `${view} still shows a name`);
  }
  await scan("blind review");
  await page.locator(".blind").click();

  // Erasing a person, then the position.
  await row("Alya").click();
  await page.locator(".dossier h2", { hasText: "Alya" }).waitFor();
  await page.locator(".dossier summary[aria-label='Tindakan lain']").click();
  await button("Hapus permanen").click();
  await scan("confirm");
  await page.getByRole("alertdialog").getByRole("button", { name: "Hapus permanen" }).click();
  await toast("Kandidat dihapus.");
  assert.equal(await page.locator(".row").count(), 7);
  await page.goto(`${page.url().split("#")[0]}#/aktivitas`);
  await page.getByText("Kandidat dihapus").first().waitFor();
  await scan("activity");
  await page.getByRole("link", { name: "Lowongan", exact: true }).click();
  await page.getByLabel("Tindakan untuk Senior Frontend Engineer").click();
  await button("Tutup lowongan").click();
  await page.getByRole("heading", { name: "Ditutup" }).waitFor();
  await page.getByLabel("Tindakan untuk Senior Frontend Engineer").click();
  await button("Hapus permanen").click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Hapus permanen" }).click();
  await page.getByRole("heading", { name: "Pilih orang dari buktinya." }).waitFor();
  return t.problems;
}

async function phone(browser) {
  const t = await open(
    browser,
    await serve("8022"),
    { width: 390, height: 844 },
    { hasTouch: true },
  );
  const { page, button, tab, scan, shot } = t;
  await scan("welcome, phone");
  await button("Buat lowongan").click();
  await page.getByLabel("Mulai dari contoh persyaratan").selectOption("data-analyst");
  await page.getByLabel("Keahlian", { exact: true }).fill("Power BI,");
  await page.getByText("Power BI", { exact: true }).waitFor();
  await scan("position sheet, phone");
  await page.getByRole("dialog").getByRole("button", { name: "Buat lowongan" }).click();
  await page.getByText("Belum ada kandidat.").waitFor();
  await scan("empty, phone");

  await button("Tambah CV").click();
  const resume = (name, skills, period) =>
    pdf([
      name,
      "Data Analyst",
      "Pengalaman Kerja",
      `Analis Data, ${period}`,
      "Pendidikan",
      "S1 Statistika, 2014 - 2018",
      "Keahlian",
      skills,
      "Bahasa",
      "Indonesia, Inggris",
    ]);
  const strong = {
    name: "sari.pdf",
    mimeType: "application/pdf",
    buffer: resume("Sari Melati", "SQL, Excel, Tableau, Python, Power BI", "Jan 2021 - Des 2023"),
  };
  await page.locator("input[type=file]").setInputFiles([
    strong,
    {
      name: "tono.pdf",
      mimeType: "application/pdf",
      buffer: resume("Tono Wibowo", "Excel", "Jan 2023 - Jun 2023"),
    },
    { name: "foto.png", mimeType: "image/png", buffer: Buffer.from("x") },
    { name: "rusak.pdf", mimeType: "application/pdf", buffer: Buffer.from("bukan pdf") },
  ]);
  await button("Baca 3 CV").click();
  await page.getByText("Terbaca sebagai Tono Wibowo").waitFor();
  await page.getByText("Berkas bukan PDF yang valid.").waitFor();
  await scan("upload queue, phone");
  await button("Bandingkan kandidat").click();
  await page.locator(".row", { hasText: "Sari Melati" }).waitFor();
  assert.equal(await page.locator(".row .rank").first().textContent(), "1");
  await scan("list, phone");

  await page.locator(".row", { hasText: "Sari" }).click();
  await page.locator(".dossier h2", { hasText: "Sari Melati" }).waitFor();
  await page.locator(".legend").getByText("3 tahun").waitFor();
  await page.getByText("Dibaca dari PDF, belum diperiksa.").waitFor();
  await scan("dossier, phone");
  await shot("ponsel");
  await page.getByRole("link", { name: "Kandidat", exact: true }).first().click();
  await page.locator(".row", { hasText: "Tono" }).waitFor();

  await button("Tambah CV").click();
  await page.locator("input[type=file]").setInputFiles(strong);
  await button("Baca CV").click();
  await page.getByText("CV ini sudah diunggah pada lowongan ini.").waitFor();
  await button("Isi manual").click();
  await page.getByLabel("Nama kandidat").fill("Wati Anggraini");
  await page.keyboard.press("Escape");
  await button("Lanjut mengisi").click();
  await button("Tambah kandidat").click();
  await page.locator(".dossier h2", { hasText: "Wati Anggraini" }).waitFor();
  for (const view of ["Bandingkan", "Kriteria", "Laporan"]) {
    await tab(view);
    await page.getByRole("heading", { level: 1 }).waitFor();
    await scan(`${view}, phone`);
  }
  return t.problems;
}

async function protectedSession(browser) {
  const password = randomUUID();
  const t = await open(browser, await serve("8023", { RECRUITAI_PASSWORD: password }), {
    width: 1200,
    height: 800,
  });
  const { page, context, button, scan } = t;
  await page.getByLabel("Kata sandi", { exact: true }).fill("salah");
  await button("Masuk").click();
  await page.getByText("Kata sandi tidak sesuai.").waitFor();
  await scan("sign in");
  await page.getByLabel("Kata sandi", { exact: true }).fill(password);
  await button("Masuk").click();
  await button("Coba dengan data contoh").click();
  await page.locator(".row").first().waitFor();

  // The session ends while a form is open: sign in again and nothing is lost.
  await button("Tambah CV").click();
  await button("Isi manual").click();
  await page.getByLabel("Nama kandidat").fill("Tetap Tersimpan");
  await context.clearCookies();
  await button("Tambah kandidat").click();
  await page.getByRole("heading", { name: "Masuk ke RecruitAI" }).waitFor();
  await page.getByLabel("Kata sandi", { exact: true }).fill(password);
  await button("Masuk").click();
  await page.locator(".dossier h2", { hasText: "Tetap Tersimpan" }).waitFor();

  // Losing the connection is explained and can be retried.
  await page.route("**/api/audit", (route) => route.abort());
  await page.goto(`${page.url().split("#")[0]}#/aktivitas`);
  await page.getByText("Tidak dapat terhubung ke server.", { exact: false }).waitFor();
  await page.unroute("**/api/audit");
  await button("Coba lagi").click();
  await page.getByRole("heading", { name: "Aktivitas" }).waitFor();
  await button("Keluar").click();
  await page.getByRole("heading", { name: "Masuk ke RecruitAI" }).waitFor();
  return t.problems;
}

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
let failed = false;
try {
  const scenarios = { desktop, phone, protectedSession };
  const results = await Promise.allSettled(Object.values(scenarios).map((run) => run(browser)));
  results.forEach((result, i) => {
    const name = Object.keys(scenarios)[i];
    const error =
      result.status === "rejected" ? result.reason : result.value.length && result.value;
    if (error) failed = true;
    console.log(error ? "FAILED" : "passed", name);
    if (error) console.error(error);
  });
} finally {
  await browser.close();
  await Promise.all(
    servers.map((s) => new Promise((resolve) => (s.once("exit", resolve), s.kill()))),
  );
}
process.exit(failed ? 1 : 0);
