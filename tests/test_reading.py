"""Résumé reading: durations, evidence, and what an AI answer may and may not decide."""

from datetime import datetime, timezone

import pytest

from server import ai, extraction
from server.demo import JOB, RESUMES
from server.extraction import extract, read_profile, recount
from server.models import JobInput
from server.vocabulary import pattern

TODAY = datetime(2026, 12, 1, tzinfo=timezone.utc)
JOB_DATA = JobInput(**JOB).model_dump()


def read(*lines):
    return read_profile("\n".join(["Ayu Lestari", *lines]), JOB_DATA, TODAY)


@pytest.mark.parametrize(
    "period, months",
    [
        ("Jan 2023 - Sekarang", 48),
        ("Mar 2020 - Des 2022", 34),
        ("03/2021 – 06/2021", 4),
        ("Agustus 2019 s/d Juli 2020", 12),
        ("2018 - 2020", 24),
        ("January 2020 to present", 84),
    ],
)
def test_periods(period, months):
    profile = read("Pengalaman Kerja", f"Engineer, {period}")
    assert profile["experience_months"] == months
    assert profile["positions"][0]["title"] == "Engineer"


def test_overlapping_jobs_count_once_and_study_does_not_count():
    profile = read(
        "Pengalaman",
        "Engineer, Jan 2020 - Des 2021",
        "Freelance, Jul 2021 - Jun 2022",
        "Pendidikan",
        "S1 Informatika, 2014 - 2018",
        "Organisasi",
        "Ketua Himpunan, 2016 - 2017",
    )
    assert profile["experience_months"] == 30
    assert len(profile["positions"]) == 2


def test_unknown_stays_unknown():
    profile = read("Pengalaman", "Engineer di beberapa perusahaan")
    assert profile["experience_months"] is None
    assert read("5 tahun pengalaman sebagai engineer")["experience_months"] == 60


def test_similar_terms_are_not_confused():
    assert not pattern("JavaScript").search("React.js")
    assert not pattern("Java").search("JavaScript")
    assert not pattern("C").search("C++ dan C#")
    assert pattern("React").search("ReactJS")
    assert pattern("C++").search("C++, Go")
    # An address is not a language, and a Scrum Master is not a master's degree.
    profile = read("Jakarta, Indonesia", "Scrum Master di tim produk")
    assert profile["languages"] == [] and profile["education"] == ""


def test_every_finding_quotes_the_resume():
    for text in RESUMES:
        profile = read_profile(text, JOB_DATA, TODAY)
        for skill in profile["skills"]:
            assert profile["quotes"][skill] in text


def test_two_column_resume():
    import fitz

    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((50, 60), "MAYA LESTARI", fontsize=20)
    left = ["SKILLS", "React.js", "TypeScript", "LANGUAGES", "Indonesian"] + [
        "Tableau dashboards"
    ] * 9
    right = [
        "WORK EXPERIENCE",
        "Frontend Engineer, 01/2020 - 12/2021",
        "Built an accessible checkout used across forty stores.",
        "EDUCATION",
        "Bachelor of Computer Science, 2014 - 2018",
    ] + ["Worked closely with design on a shared component library."] * 9
    page.insert_text((50, 230), left, fontsize=10, lineheight=1.6)
    page.insert_text((230, 230), right, fontsize=10, lineheight=1.6)
    profile, _ = extract(doc.tobytes(), JOB_DATA, False)
    assert profile["name"] == "Maya Lestari"
    assert profile["experience_months"] == 24
    assert profile["education"] == "S1"
    assert {"React", "TypeScript"} <= set(profile["skills"])


def _pdf(text):
    import fitz

    doc = fitz.open()
    doc.new_page().insert_text((60, 70), text.split("\n"), fontsize=11)
    return doc.tobytes()


def test_ai_cannot_decide_durations_or_invent_quotes(monkeypatch):
    answer = {
        "name": "Raka Pratama",
        "skills": ["React"],
        "experience_months": 999,
        "education": "Sarjana",
        "positions": [{"title": "Engineer", "period": "Jan 2020 - Des 2021"}],
        "quotes": {
            "React": "Memimpin migrasi dasbor dari JavaScript ke TypeScript dan React.",
            "Testing": "Kalimat yang tidak ada di CV.",
        },
    }
    monkeypatch.setattr(ai, "_complete", lambda *a, **k: answer)
    profile, source = extract(_pdf(RESUMES[1]), JOB_DATA, True)
    assert source == "groq"
    assert profile["experience_months"] == 24
    assert "React" in profile["quotes"] and "Testing" not in profile["quotes"]
    # A malformed field is dropped instead of losing the résumé.
    assert profile["education"] == "" and profile["skills"] == ["React"]


def test_scan_goes_to_vision_only_when_opted_in(monkeypatch):
    import fitz

    monkeypatch.setattr(
        ai,
        "_complete",
        lambda messages, *a, **k: seen.append(messages) or {"name": "Scan"},
    )
    seen = []
    doc = fitz.open()
    doc.new_page()
    with pytest.raises(ValueError, match="hasil scan"):
        extraction.extract(doc.tobytes(), JOB_DATA, False)
    assert seen == []
    profile, source = extraction.extract(doc.tobytes(), JOB_DATA, True)
    assert source == "vision" and profile["name"] == "Scan"
    assert seen[0][0]["content"][1]["type"] == "image_url"


def test_summary_never_sends_names(monkeypatch):
    from server.demo import profiles
    from server.scoring import analyze

    sent = []
    monkeypatch.setattr(
        ai,
        "_complete",
        lambda messages, *a, **k: sent.append(str(messages))
        or {"summary": "Kandidat 1."},
    )
    people = [{"id": p["name"], "profile": p} for p in profiles(JOB_DATA)]
    ai.summarize({"job": JOB_DATA, "results": analyze(people, JOB_DATA)})
    for person in people:
        assert person["id"] not in sent[0]
        assert person["profile"]["email"] not in sent[0]


def test_recount_keeps_total_unknown_when_a_period_is_unreadable():
    positions = [
        {"title": "A", "period": "Jan 2020 - Des 2020", "months": 0},
        {"title": "B", "period": "beberapa waktu", "months": 7},
    ]
    result, total = recount(positions, TODAY)
    assert result[0]["months"] == 12 and total is None
