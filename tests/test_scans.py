"""Scanned résumés: read on this computer by the bundled open model, never sent out."""

import socket

import pytest

from server.demo import JOB, RESUMES
from server.extraction import extract
from server.models import JobInput
from server.ocr import respace

fitz = pytest.importorskip("fitz")
JOB_DATA = JobInput(**JOB).model_dump()
FACTS = ("name", "email", "skills", "experience_months", "education", "languages")


def text_page(document, text, x=60, size=10, y=70):
    page = document[-1] if x > 60 else document.new_page()
    page.insert_text((x, y), text.split("\n"), fontsize=size, lineheight=1.5)


def scan(source, tilt=0, turn=0, dpi=150):
    """Photograph every page of a document: pixels only, no text layer."""
    result = fitz.open()
    for page in source:
        matrix = fitz.Matrix(dpi / 72, dpi / 72).prerotate(tilt + turn)
        image = page.get_pixmap(matrix=matrix).tobytes("jpg", jpg_quality=60)
        width, height = page.rect.width, page.rect.height
        if turn % 180:
            width, height = height, width
        target = result.new_page(width=width, height=height)
        target.insert_image(target.rect, stream=image)
    return result.tobytes()


def written(text):
    document = fitz.open()
    text_page(document, text)
    return document


@pytest.fixture(autouse=True)
def offline(monkeypatch):
    """Reading a scan must work without a network."""

    def refuse(*args, **kwargs):
        raise AssertionError("A scan must not open a network connection.")

    monkeypatch.setattr(socket.socket, "connect", refuse)


@pytest.mark.parametrize("resume", RESUMES[:3])
def test_scan_gives_the_same_facts_as_the_text_pdf(resume):
    expected, _ = extract(written(resume).tobytes(), JOB_DATA)
    profile, source = extract(scan(written(resume), tilt=1), JOB_DATA)
    assert source == "scan"
    assert {k: profile[k] for k in FACTS} == {k: expected[k] for k in FACTS}
    assert profile["positions"] == expected["positions"]
    assert profile["quotes"].keys() == expected["quotes"].keys()


@pytest.mark.parametrize("turn", [90, 180, 270])
def test_page_scanned_the_wrong_way_round(turn):
    profile, source = extract(scan(written(RESUMES[0]), turn=turn), JOB_DATA)
    assert source == "scan" and profile["name"] == "Nadia Putri"
    assert profile["education"] == "S1"


@pytest.mark.parametrize(
    "seen, text",
    [
        ("S1Informatika, 2014-2018", "S1 Informatika, 2014 - 2018"),
        ("Agu2023- Sekarang", "Agu 2023 - Sekarang"),
        ("a@example.com |0812-0000-0000", "a@example.com | 0812-0000-0000"),
        ("CSS,Testing", "CSS, Testing"),
        ("IPK 3,85 dari 4,00", "IPK 3,85 dari 4,00"),
        ("ISO 9001, S3 bucket, Vue3, 2023-05-01", None),
    ],
)
def test_dropped_spaces_are_restored(seen, text):
    assert respace(seen) == (text or seen)


def test_two_column_scan_keeps_columns_apart():
    document = fitz.open()
    text_page(document, "Ayu Lestari\nFrontend Engineer", size=16)
    side = ["Keahlian", "React", "TypeScript", "CSS", "Figma", "Bahasa"]
    side += ["Bahasa Indonesia", "Bahasa Inggris"]
    main = ["Pengalaman Kerja"]
    for start, end in ((2018, 2019), (2020, 2021), (2022, 2023)):
        main += [f"Engineer, Kirana Pay, Jan {start} - Des {end}"]
        main += ["Membangun halaman pembayaran untuk ribuan merchant aktif"] * 3
    main += ["Pendidikan", "S1 Informatika, 2014 - 2018"]
    page = document[-1]
    page.insert_text((60, 240), side, fontsize=10, lineheight=1.5)
    page.insert_text((230, 240), main, fontsize=10, lineheight=1.5)
    profile, _ = extract(scan(document, tilt=0.7), JOB_DATA)
    assert profile["name"] == "Ayu Lestari"
    assert profile["experience_months"] == 72 and profile["education"] == "S1"
    assert profile["quotes"]["React"] == "React"
    assert profile["positions"][0]["title"] == "Engineer, Kirana Pay"
    assert profile["languages"] == ["Indonesia", "Inggris"]


def test_only_pages_without_text_are_scanned():
    document = written(RESUMES[0].split("Pendidikan")[0])
    rest = "Pendidikan" + RESUMES[0].split("Pendidikan")[1]
    document.insert_pdf(fitz.open(stream=scan(written(rest)), filetype="pdf"))
    profile, source = extract(document.tobytes(), JOB_DATA)
    assert source == "scan"
    assert profile["name"] == "Nadia Putri" and profile["education"] == "S1"


def test_illegible_scan_is_refused():
    with pytest.raises(ValueError, match="tidak terbaca"):
        extract(scan(written(RESUMES[0]), dpi=30), JOB_DATA)
