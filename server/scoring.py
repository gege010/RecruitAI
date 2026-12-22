"""Evidence-based scoring. Rank is relative, never a hiring probability."""

import pandas as pd

from core.mcdm.ensemble import run_ensemble
from core.mcdm.saw import run_saw
from core.mcdm.topsis import run_topsis
from core.mcdm.weighted_product import run_wp
from server.models import CRITERIA
from server.vocabulary import canonical

ENGINE = "evidence-mcdm/2.0"
LEVELS = {"SMA": 1, "D3": 2, "S1": 3, "S2": 4, "S3": 5}
# Only these fields can change a score. Names, contacts and notes cannot.
JOB_FIELDS = [
    "required_skills",
    "required_experience_months",
    "required_education_level",
    "required_certifications",
    "required_languages",
    "weights",
]
PROFILE_FIELDS = [
    "skills",
    "experience_months",
    "education",
    "certifications",
    "languages",
]


def coverage(actual, required):
    values = {canonical(x) for x in actual}
    matched = [x for x in required if canonical(x) in values]
    missing = [x for x in required if canonical(x) not in values]
    return len(matched) / len(required) if required else 1.0, matched, missing


def required_criteria(job):
    return {
        "education": bool(job["required_education_level"]),
        "experience": bool(job["required_experience_months"]),
        "skills": bool(job["required_skills"]),
        "certifications": bool(job["required_certifications"]),
        "languages": bool(job["required_languages"]),
    }


def effective_weights(job):
    """A criterion the role does not require must not hand out free points."""
    needed = required_criteria(job)
    active = {k: job["weights"][k] if needed[k] else 0.0 for k in CRITERIA}
    total = sum(active.values())
    if total <= 0:
        raise ValueError(
            "Bobot hanya diberikan pada kriteria yang tidak disyaratkan. "
            "Sesuaikan bobot atau persyaratan posisi."
        )
    return {k: v / total * 100 for k, v in active.items()}


def dimensions(profile, job):
    edu = profile.get("education", "")
    req = job["required_education_level"]
    education = min(LEVELS.get(edu, 0) / LEVELS[req], 1) if req else 1.0
    months = profile.get("experience_months")
    needed = job["required_experience_months"]
    experience = min((months or 0) / needed, 1) if needed else 1.0
    skills, matched, missing = coverage(
        profile.get("skills", []), job["required_skills"]
    )
    certs, matched_certs, missing_certs = coverage(
        profile.get("certifications", []), job["required_certifications"]
    )
    languages, matched_languages, missing_languages = coverage(
        profile.get("languages", []), job["required_languages"]
    )
    scores = dict(zip(CRITERIA, [education, experience, skills, certs, languages]))
    unknown = []
    if req and not edu:
        unknown.append("Pendidikan belum diketahui")
    if needed and months is None:
        unknown.append("Lama pengalaman belum diketahui")
    if not profile.get("skills"):
        unknown.append("Keahlian belum diketahui")
    return scores, {
        "matched": matched,
        "missing": missing,
        "matched_certifications": matched_certs,
        "missing_certifications": missing_certs,
        "matched_languages": matched_languages,
        "missing_languages": missing_languages,
        "unknown": unknown,
    }


def analyze(candidates, job):
    if not candidates:
        raise ValueError("Tambahkan kandidat sebelum menjalankan analisis.")
    rows, evidence = {}, {}
    for c in candidates:
        rows[c["id"]], evidence[c["id"]] = dimensions(c["profile"], job)
    share = effective_weights(job)
    matrix = pd.DataFrame.from_dict(rows, orient="index")[CRITERIA]
    weights = [share[key] / 100 for key in CRITERIA]
    # Rounding keeps floating-point noise from breaking genuine ties.
    ensemble = run_ensemble(
        {
            "saw": run_saw(matrix, weights).round(10),
            "wp": run_wp(matrix, weights).round(10),
            "topsis": run_topsis(matrix, weights).round(10),
        }
    )
    result = []
    for row in ensemble.to_dict("records"):
        cid = row.pop("candidate_id")
        dims = rows[cid]
        result.append(
            {
                "id": cid,
                "rank": int(row["ensemble_rank"]),
                "score": round(sum(dims[k] * share[k] for k in CRITERIA), 1),
                "dimensions": dims,
                "evidence": evidence[cid],
                "algorithms": row,
            }
        )
    return sorted(result, key=lambda r: (r["rank"], -r["score"], r["id"]))


def is_stale(run, job, candidates):
    """True when anything that affects scores changed after the run."""
    if run["engine"] != ENGINE:
        return True
    if any(run["job"].get(f) != job.get(f) for f in JOB_FIELDS):
        return True

    def facts(items):
        return {
            c["id"]: [c["profile"].get(f) or None for f in PROFILE_FIELDS]
            for c in items
        }

    return facts(run["candidates"]) != facts(candidates)
