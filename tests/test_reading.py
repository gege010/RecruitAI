"""Résumé reading: durations, evidence."""

from datetime import datetime, timezone

import pytest

from server.demo import JOB, RESUMES
from server.extraction import extract, read_profile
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
    profile, _ = extract(doc.tobytes(), JOB_DATA)
    assert profile["name"] == "Maya Lestari"
    assert profile["experience_months"] == 24
    assert profile["education"] == "S1"
    assert {"React", "TypeScript"} <= set(profile["skills"])
