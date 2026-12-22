/** Shared state and the few rules that more than one screen depends on. */
import { api } from "./lib.js";

export const S = {
  session: null,
  jobs: [],
  job: null,
  data: null, // Candidates of S.job, ranked, with the latest run.
  filter: { q: "", status: "all" },
  compare: [],
  blind: localStorage.getItem("recruitai.blind") === "1",
  guard: null, // () => true while the current screen has unsaved changes.
};

export async function loadJobs() {
  S.jobs = await api("/api/jobs");
  if (S.job) S.job = S.jobs.find((j) => j.id === S.job.id) ?? null;
}
export async function loadCandidates() {
  const id = S.job.id;
  const data = await api(`/api/jobs/${id}/candidates?size=500`);
  if (S.job?.id === id) S.data = data;
}
export async function refresh() {
  await loadJobs();
  if (S.job) await loadCandidates();
}
export async function selectJob(id) {
  if (S.job?.id !== id) {
    S.job = S.jobs.find((j) => j.id === id) ?? null;
    S.data = null;
    S.filter = { q: "", status: "all" };
    S.compare = [];
  }
  if (S.job && !S.data) await loadCandidates();
}
export const analyze = (id = S.job.id) => api(`/api/jobs/${id}/analyze`, { method: "POST" });

export const path = (tab = "kandidat", id = "", job = S.job) =>
  `#/l/${job.id}/${tab}${id ? `/${id}` : ""}`;

// ── Requirements ─────────────────────────────────────────────────────────────

export const needs = (job) => ({
  skills: job.required_skills.length > 0,
  experience: job.required_experience_months > 0,
  education: Boolean(job.required_education_level),
  languages: job.required_languages.length > 0,
  certifications: job.required_certifications.length > 0,
});
/** Weights as the engine applies them: criteria the role does not need count for nothing. */
export function effective(job) {
  const required = needs(job);
  const active = Object.fromEntries(
    Object.keys(required).map((k) => [k, required[k] ? job.weights[k] : 0]),
  );
  const total = Object.values(active).reduce((a, b) => a + b, 0) || 1;
  return Object.fromEntries(Object.entries(active).map(([k, v]) => [k, (v / total) * 100]));
}

// ── Names ────────────────────────────────────────────────────────────────────

export const code = (candidate) => `Kandidat ${candidate.id.slice(0, 4).toUpperCase()}`;
export const nameOf = (candidate) => (S.blind ? code(candidate) : candidate.profile.name);
/** In blind review, remove the candidate's name wherever the résumé repeats it. */
export function redact(text, candidate) {
  if (!S.blind || !text) return text;
  return candidate.profile.name
    .split(/\s+/)
    .filter((part) => part.length > 2)
    .reduce(
      (out, part) =>
        out.replace(new RegExp(part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), "•••"),
      text,
    );
}
export function setBlind(on) {
  S.blind = on;
  localStorage.setItem("recruitai.blind", on ? "1" : "0");
}
