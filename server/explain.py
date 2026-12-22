"""Plain-language reasons, written from the evidence by fixed rules.

The text is reproducible and never contains anything that is not in the profile,
so it can be defended to a candidate or an auditor. No model is involved.
"""

from collections import Counter

from server.scoring import LEVELS, required_criteria

LEVEL_NAMES = {
    "SMA": "SMA/SMK",
    "D3": "Diploma",
    "S1": "Sarjana",
    "S2": "Magister",
    "S3": "Doktor",
}


def fit(score):
    if score >= 85:
        return "Sangat sesuai"
    if score >= 70:
        return "Sesuai"
    if score >= 50:
        return "Cukup sesuai"
    return "Kurang sesuai"


def duration(months):
    if months is None:
        return "belum diketahui"
    years, rest = divmod(months, 12)
    parts = [f"{years} tahun"] if years else []
    if rest or not years:
        parts.append(f"{rest} bulan")
    return " ".join(parts)


def listing(items):
    items = list(items)
    if len(items) < 2:
        return "".join(items)
    return (
        ", ".join(items[:-1]) + (" dan " if len(items) == 2 else ", dan ") + items[-1]
    )


def explain(profile, job, result):
    evidence, dims = result["evidence"], result["dimensions"]
    needed = required_criteria(job)
    strengths, gaps, questions = [], [], []

    if evidence["matched"]:
        strengths.append(
            f"Memenuhi {len(evidence['matched'])} dari {len(job['required_skills'])} "
            f"keahlian: {listing(evidence['matched'])}."
        )
    if evidence["missing"]:
        gaps.append(f"Belum terlihat di CV: {listing(evidence['missing'])}.")
        questions += [
            f"Ceritakan pekerjaan terakhir Anda yang memakai {skill}. Apa peran Anda dan hasilnya?"
            for skill in evidence["missing"][:3]
        ]

    months, minimum = (
        profile.get("experience_months"),
        job["required_experience_months"],
    )
    if needed["experience"]:
        if months is None:
            questions.append(
                "Berapa lama Anda bekerja di bidang ini, dan di perusahaan mana saja?"
            )
        elif months >= minimum:
            strengths.append(
                f"Pengalaman {duration(months)}, memenuhi minimum {duration(minimum)}."
            )
        else:
            gaps.append(
                f"Pengalaman {duration(months)}, kurang {duration(minimum - months)} "
                f"dari minimum {duration(minimum)}."
            )
            questions.append(
                "Tanggung jawab terbesar apa yang pernah Anda pegang sendiri, dan bagaimana Anda menyelesaikannya?"
            )

    level, required = profile.get("education", ""), job["required_education_level"]
    if needed["education"] and level:
        if LEVELS[level] >= LEVELS[required]:
            strengths.append(
                f"Pendidikan {LEVEL_NAMES[level]}, memenuhi minimum {LEVEL_NAMES[required]}."
            )
        else:
            gaps.append(
                f"Pendidikan {LEVEL_NAMES[level]}, di bawah minimum {LEVEL_NAMES[required]}."
            )

    for key, label, missing in [
        ("languages", "Bahasa", "missing_languages"),
        ("certifications", "Sertifikasi", "missing_certifications"),
    ]:
        if not needed[key]:
            continue
        if not evidence[missing]:
            strengths.append(f"{label} yang disyaratkan lengkap.")
        else:
            gaps.append(f"{label} belum terlihat: {listing(evidence[missing])}.")
            questions.append(
                f"Seberapa sering Anda memakai bahasa {listing(evidence[missing])} dalam pekerjaan?"
                if key == "languages"
                else f"Apakah Anda memiliki sertifikasi {listing(evidence[missing])} yang masih berlaku?"
            )

    ranks = [result["algorithms"][f"{m}_rank"] for m in ("saw", "wp", "topsis")]
    spread = max(ranks) - min(ranks)
    label = fit(result["score"])
    if evidence["unknown"]:
        advice = "Lengkapi data yang belum diketahui sebelum memutuskan."
    elif result["score"] >= 85:
        advice = "Layak diprioritaskan untuk wawancara."
    elif result["score"] >= 70:
        advice = "Layak diwawancarai, dengan fokus pada bukti yang belum terlihat."
    elif result["score"] >= 50:
        advice = "Pertimbangkan jika kekurangannya bisa dipelajari di tempat kerja."
    else:
        advice = "Banyak persyaratan yang belum terbukti di CV ini."
    return {
        "fit": label,
        "advice": advice,
        "strengths": strengths,
        "gaps": gaps,
        "unknown": evidence["unknown"],
        "questions": questions[:4],
        "stability": "sepakat"
        if spread == 0
        else "hampir sepakat"
        if spread <= 1
        else "berbeda",
        "full_marks": [k for k in dims if needed[k] and dims[k] >= 1],
    }


def pool_report(snapshot):
    """Facts about the whole pool, for the hiring manager's report."""
    results, job = snapshot["results"], snapshot["job"]
    total = len(results)
    found = Counter(s for r in results for s in r["evidence"]["matched"])
    skills = [
        {"skill": skill, "count": found[skill], "total": total}
        for skill in job["required_skills"]
    ]
    fits = Counter(fit(r["score"]) for r in results)
    rare = [s["skill"] for s in skills if s["count"] <= total / 3]
    notes = []
    top = [r for r in results if r["rank"] == 1]
    if len(top) == 1 and total > 1:
        gap = round(top[0]["score"] - results[1]["score"], 1)
        if abs(gap) < 5:
            notes.append(
                "Dua kandidat teratas sangat berdekatan. Wawancarai keduanya sebelum memilih."
            )
        else:
            notes.append(
                f"Kandidat teratas unggul {f'{gap:g}'.replace('.', ',')} poin dari peringkat berikutnya."
            )
    elif len(top) > 1:
        notes.append(f"{len(top)} kandidat berbagi peringkat pertama.")
    if rare:
        notes.append(
            f"Keahlian yang jarang ditemukan di kelompok ini: {listing(rare)}."
        )
    pending = sum(bool(r["evidence"]["unknown"]) for r in results)
    if pending:
        notes.append(f"{pending} profil masih memiliki data yang belum diketahui.")
    return {
        "total": total,
        "skills": skills,
        "fits": {
            k: fits[k]
            for k in ["Sangat sesuai", "Sesuai", "Cukup sesuai", "Kurang sesuai"]
        },
        "notes": notes,
    }
