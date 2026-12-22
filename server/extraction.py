"""Résumé PDF -> structured profile. Runs locally unless a recruiter opts in to AI.

Local reading is deliberately literal: it reports what the document says, keeps the
sentence that supports each finding, and leaves unknowns empty for a person to check.
"""

import io
import re
from collections import Counter
from datetime import datetime, timezone

import pdfplumber

from server.models import ProfileInput
from server.templates import COMMON_SKILLS
from server.vocabulary import canonical, pattern

MAX_PAGES = 20
MIN_TEXT = 60

SECTIONS = {
    "experience": r"(?:pengalaman(?: kerja| profesional| bekerja)?|riwayat (?:pekerjaan|karier)|(?:work|professional|job|relevant)? ?experiences?|employment(?: history)?|work history|career history)",
    "education": r"(?:pendidikan(?: formal| terakhir)?|riwayat pendidikan|educations?|academic background|education(?:al)? background)",
    "languages": r"(?:bahasa|kemampuan bahasa|languages?|language skills)",
    "summary": r"(?:profil(?: singkat| profesional)?|tentang saya|ringkasan(?: profil| profesional)?|summary|profile|about(?: me)?|professional summary|career objective|objective)",
    "skills": r"(?:keahlian(?: teknis| utama)?|kemampuan|keterampilan|kompetensi|(?:technical |core |hard |soft |key )?skills?|tech stack|tools)",
    "certifications": r"(?:sertifikasi|sertifikat|pelatihan(?: (?:dan|&) sertifikasi)?|certifications?|certificates?|licenses?(?: (?:and|&) certifications?)?|courses|training)",
    "other": r"(?:(?:pengalaman |riwayat )?organisasi|organi[sz]ations?(?: experience)?|volunteer(?:ing)?(?: experience)?|kegiatan(?: sukarela)?|proyek|projects?|portfolio|prestasi|penghargaan|awards?|achievements?|publications?|publikasi|referensi|references?|hobi|hobbies|minat|interests|kontak|contacts?|data pribadi|personal (?:data|information|details))",
}
HEADING = {
    name: re.compile(rf"^\W*{rule}\W*$", re.I) for name, rule in SECTIONS.items()
}

MONTHS = {}
for number, names in enumerate(
    [
        "jan januari january",
        "feb februari february",
        "mar maret march",
        "apr april",
        "mei may",
        "jun juni june",
        "jul juli july",
        "agu ags agt agustus aug august",
        "sep sept september",
        "okt oktober oct october",
        "nov nop november",
        "des desember dec december",
    ],
    1,
):
    MONTHS.update(dict.fromkeys(names.split(), number))
_MONTH = "|".join(sorted(MONTHS, key=len, reverse=True))
_DATE = rf"(?:(?:(?P<{{0}}m>{_MONTH})\.?,?\s*['’]?|(?P<{{0}}n>0?[1-9]|1[0-2])\s*[/.]\s*)?(?P<{{0}}y>(?:19|20)\d\d))"
RANGE = re.compile(
    r"(?<!\d)"
    + _DATE.replace("{0}", "a")
    + r"\s*(?:-|–|—|−|s/d|s\.d\.|hingga|sampai|to|until)\s*(?:"
    + _DATE.replace("{0}", "b")
    + r"|(?P<open>sekarang|saat ini|kini|present|now|current|today))(?!\d)",
    re.I,
)
STATED = re.compile(
    r"(\d{1,2})\s*\+?\s*(?:tahun|years?)(?:\s+(?:of|dalam|di|lebih|experience|pengalaman|bekerja|professional|relevant|kerja))+",
    re.I,
)

DEGREES = [
    ("S3", r"S-?3|Ph\.?\s?D|Doktor|Doctorate|Doctor of"),
    (
        "S2",
        r"S-?2|Magister|Master(?:['’]?s)?(?= (?:of|degree|in)\b)|M\.?Sc|M\.?Kom|MBA|M\.M\.",
    ),
    (
        "S1",
        r"S-?1|D-?4|D-?IV|Sarjana|Bachelor(?:['’]?s)?|B\.?Sc|S\.\s?Kom|S\.\s?T\.|S\.\s?E\.|S\.\s?Psi|Undergraduate",
    ),
    ("D3", r"D-?3|D-?III|Diploma|A\.?Md|Associate(?:['’]?s)? degree"),
    ("SMA", r"SMA|SMK|SMU|High School"),
]
LANGUAGES = [
    "Indonesia",
    "Inggris",
    "Mandarin",
    "Jepang",
    "Korea",
    "Jerman",
    "Prancis",
    "Arab",
    "Belanda",
]
TITLES = re.compile(r"curriculum|vitae|resume|résumé|riwayat hidup|^cv\b|profil", re.I)
CONTACT = re.compile(
    r"@|https?:|www\.|linkedin|github|\d{4,}|\+62|\bjl\b|\bjalan\b", re.I
)
AMBIGUOUS = {"excel", "swift", "communication", "monitoring", "testing", "tableau"}


# ── Reading the page ─────────────────────────────────────────────────────────


def _gutter(words, page):
    """Find the empty vertical band between two real text columns, if there is one."""
    body = [w for w in words if w["top"] > page.height * 0.25]
    if len(body) < 60:
        return None
    best = None
    for step in range(25, 71):
        x = page.width * step / 100
        if any(w["x0"] < x + 5 and w["x1"] > x - 5 for w in body):
            continue
        right = [w for w in body if w["x0"] > x]
        share = len(right) / len(body)
        if not 0.2 <= share <= 0.92:
            continue
        # A sidebar starts every line at the same place; right-aligned dates do not.
        firsts = {}
        for w in right:
            row = round(w["top"] / 4)
            firsts[row] = min(firsts.get(row, 1e9), w["x0"])
        edge = Counter(round(v / 4) for v in firsts.values()).most_common(1)[0][1]
        if edge / len(firsts) >= 0.5 and (best is None or share > best[1]):
            best = (x, share)
    return best[0] if best else None


def page_text(page):
    words = page.extract_words(x_tolerance_ratio=0.15)
    x = _gutter(words, page)
    if x is None:
        return page.extract_text(x_tolerance_ratio=0.15) or ""
    crossing = [w["bottom"] for w in words if w["x0"] < x + 5 and w["x1"] > x - 5]
    split = max(crossing, default=page.bbox[1]) + 1
    left, top, right, bottom = page.bbox
    split = min(max(split, top + 1), bottom - 1)
    boxes = [
        (left, top, right, split),
        (left, split, x, bottom),
        (x, split, right, bottom),
    ]
    return "\n".join(
        page.crop(box).extract_text(x_tolerance_ratio=0.15) or "" for box in boxes
    )


def split_sections(lines):
    """Return [(section, line)], where section is None before the first heading."""
    tagged, current = [], None
    for line in lines:
        name = next(
            (
                n
                for n, rule in HEADING.items()
                if len(line.split()) <= 5 and rule.match(line)
            ),
            None,
        )
        if name:
            current = name
            continue
        # "Skills: Python, SQL" is a heading and its content on one line.
        inline = re.match(r"^([^:]{3,32}):\s*(.+)$", line)
        label = inline and next(
            (n for n, rule in HEADING.items() if rule.match(inline.group(1))), None
        )
        tagged.append((label or current, line))
    return tagged


# ── Reading the facts ────────────────────────────────────────────────────────


def quote(rule, lines):
    for line in lines:
        found = rule.search(line)
        if found:
            if len(line) <= 200:
                return line
            start = max(0, found.start() - 90)
            return ("…" if start else "") + line[start : start + 190].strip() + "…"
    return ""


def find_name(lines):
    for line in lines[:8]:
        text = re.split(r"[|•·]|\s{3,}", line)[0].strip(" ,.-")
        words = text.split()
        if (
            1 < len(words) <= 6
            and not CONTACT.search(text)
            and not TITLES.search(text)
            and not re.search(r"\d", text)
            and not any(rule.match(text) for rule in HEADING.values())
        ):
            return text.title() if text.isupper() else text
    fallback = next((x for x in lines if not TITLES.search(x)), lines[0])
    return fallback[:120]


def _stamp(found, side, today):
    year = found.group(f"{side}y")
    if not year:
        return today.year * 12 + today.month, True
    month = found.group(f"{side}m")
    number = found.group(f"{side}n")
    known = bool(month or number)
    value = MONTHS[month.lower()] if month else int(number) if number else 1
    # An end month counts as worked; a bare year is read as January of that year.
    return int(year) * 12 + value - (0 if side == "b" and known else 1), known


def _span(found, today):
    (start, _), (end, _) = _stamp(found, "a", today), _stamp(found, "b", today)
    end = min(end, today.year * 12 + today.month)
    return (start, end) if 0 <= end - start <= 600 else None


def _union(spans):
    """Months covered by at least one job. Overlapping jobs are not counted twice."""
    total, reach = 0, 0
    for start, end in sorted(spans):
        total += max(0, end - max(start, reach))
        reach = max(reach, end)
    return min(total, 600)


def recount(positions, today=None):
    """Recompute durations from written periods; language models miscount months.

    Returns (positions, total), or (positions, None) if any period is unreadable.
    """
    today = today or datetime.now(timezone.utc)
    spans, result, complete = [], [], bool(positions)
    for position in positions:
        found = RANGE.search(position["period"])
        span = _span(found, today) if found else None
        if span:
            spans.append(span)
            position = {**position, "months": span[1] - span[0]}
        else:
            complete = False
        result.append(position)
    return result, (_union(spans) if complete and spans else None)


def find_positions(tagged, today):
    has_section = any(section == "experience" for section, _ in tagged)
    spans, positions = [], []
    for index, (section, line) in enumerate(tagged):
        if has_section and section != "experience":
            continue
        if not has_section and section is not None:
            continue
        found = RANGE.search(line)
        if not found:
            continue
        span = _span(found, today)
        if not span:
            continue
        start, end = span
        title = RANGE.sub("", line).strip(" ,|()-–—·•:")
        if len(title) < 3 and index and tagged[index - 1][0] == section:
            title = tagged[index - 1][1]
        if end > start:
            spans.append((start, end))
        positions.append(
            {
                "title": title[:200],
                "period": found.group(0)[:80],
                "months": end - start,
            }
        )
    return positions, (_union(spans) if spans else None)


def read_profile(text, job, today=None):
    today = today or datetime.now(timezone.utc)
    lines = [" ".join(line.split()) for line in text.splitlines() if line.strip()]
    tagged = split_sections(lines)
    quotes = {}

    def within(*names):
        return [line for section, line in tagged if section in names]

    required = {canonical(s) for s in job["required_skills"]}
    skills = []
    for skill in [
        *job["required_skills"],
        *(s for s in COMMON_SKILLS if canonical(s) not in required),
    ]:
        if canonical(skill) in required:
            rule = pattern(skill)
        else:
            # Extra skills are a courtesy: match them literally, without synonyms.
            flags = 0 if canonical(skill) in AMBIGUOUS else re.I
            rule = re.compile(rf"(?<![\w+#]){re.escape(skill)}(?![\w+#])", flags)
        evidence = quote(rule, lines)
        if evidence and canonical(skill) not in {canonical(s) for s in skills}:
            skills.append(skill)
            quotes[skill] = evidence

    certifications = []
    for item in job["required_certifications"]:
        evidence = quote(pattern(item), lines)
        if evidence:
            certifications.append(item)
            quotes[item] = evidence

    education = ""
    education_lines = within("education") or lines
    for level, rule in DEGREES:
        evidence = quote(re.compile(rf"(?<!\w)(?:{rule})(?!\w)"), education_lines)
        if evidence:
            education = level
            quotes["education"] = evidence
            break

    languages = []
    language_lines = within("languages")
    known = {canonical(x) for x in LANGUAGES}
    for name in LANGUAGES + [
        x for x in job["required_languages"] if canonical(x) not in known
    ]:
        evidence = quote(pattern(name), language_lines)
        if not evidence:
            # Outside a language section "Indonesia" is usually an address.
            context = rf"bahasa {re.escape(name)}"
            if canonical(name) == "indonesia":
                context += "|indonesian"
            elif canonical(name) == "inggris":
                context += "|english|toefl|ielts|toeic"
            evidence = quote(re.compile(rf"(?<!\w)(?:{context})(?!\w)", re.I), lines)
        if evidence:
            languages.append(name)
            quotes[name] = evidence

    positions, months = find_positions(tagged, today)
    if months is not None:
        quotes["experience"] = " · ".join(p["period"] for p in positions[:6])
    else:
        stated = next((m for m in map(STATED.search, lines) if m), None)
        if stated:
            months = min(int(stated.group(1)) * 12, 600)
            quotes["experience"] = quote(STATED, lines)

    name = find_name(lines)
    email = re.search(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+", text)
    phone = re.search(r"(?<!\d)(?:\+62|62|0)[\s-]?8\d(?:[\s-]?\d){7,11}(?!\d)", text)
    headline = positions[0]["title"] if positions else ""
    for index, line in enumerate(lines[:8]):
        if line.casefold() == name.casefold() and index + 1 < len(lines):
            following = lines[index + 1]
            if (
                len(following) <= 90
                and not CONTACT.search(following)
                and "," not in following
                and not any(rule.match(following) for rule in HEADING.values())
            ):
                headline = following
            break

    return ProfileInput(
        name=name[:120],
        headline=headline[:160],
        email=email.group(0)[:160] if email else "",
        phone=phone.group(0)[:40] if phone else "",
        skills=skills,
        experience_months=months,
        positions=positions,
        education=education,
        certifications=certifications,
        languages=languages,
        summary=" ".join(within("summary"))[:1200],
        quotes=quotes,
    ).model_dump()


# ── Entry point ──────────────────────────────────────────────────────────────


def extract(content: bytes, job: dict, use_ai: bool):
    """Return (profile, source). Raises ValueError with a message for the recruiter."""
    with pdfplumber.open(io.BytesIO(content)) as pdf:
        if len(pdf.pages) > MAX_PAGES:
            raise ValueError(f"PDF maksimal {MAX_PAGES} halaman.")
        text = "\n".join(page_text(page) for page in pdf.pages)
    scanned = len(text.strip()) < MIN_TEXT
    if use_ai:
        from server import ai

        if scanned:
            profile, source = ai.read_scan(content, job), "vision"
        else:
            profile, source = ai.read_text(text, job), "groq"
            # A quotation that is not in the document is not evidence.
            plain = " ".join(text.split()).casefold()
            profile["quotes"] = {
                k: v
                for k, v in profile["quotes"].items()
                if v.casefold().strip("…. ") in plain
            }
        profile["positions"], months = recount(profile["positions"])
        if months is not None:
            profile["experience_months"] = months
        return profile, source
    if scanned:
        raise ValueError(
            "CV ini berupa gambar hasil scan, jadi teksnya tidak terbaca secara lokal. "
            "Aktifkan bantuan AI atau isi profil secara manual."
        )
    return read_profile(text, job), "local"
