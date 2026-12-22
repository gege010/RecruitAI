import math
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from core.mcdm.ahp import build_reciprocal_matrix, compute_ahp

CRITERIA = ["education", "experience", "skills", "certifications", "languages"]
DEFAULT_WEIGHTS = dict(zip(CRITERIA, [15, 30, 40, 5, 10]))
PAIRS = [
    f"{a}|{b}" for i, a in enumerate(CRITERIA) for b in CRITERIA[i + 1 :]
]  # "a|b": 3 means a is three times as important as b.

Level = Literal["", "SMA", "D3", "S1", "S2", "S3"]


def tidy(values, limit=100):
    """Trim, drop blanks and case-insensitive duplicates, keep the first spelling."""
    unique = {}
    for value in values:
        text = " ".join(value.split())
        if text:
            if len(text) > limit:
                raise ValueError(f"Setiap isian maksimal {limit} karakter.")
            unique.setdefault(text.casefold(), text)
    return list(unique.values())


def derive_weights(comparisons):
    """Run AHP over the pairwise answers. Criteria that were not compared get zero."""
    if set(comparisons) - set(PAIRS):
        raise ValueError("Pasangan kriteria tidak dikenal.")
    if any(
        not math.isfinite(v) or not 1 / 9 - 1e-6 <= v <= 9 + 1e-6
        for v in comparisons.values()
    ):
        raise ValueError("Nilai perbandingan harus berada pada skala 1–9.")
    mentioned = {name for pair in comparisons for name in pair.split("|")}
    active = [k for k in CRITERIA if k in mentioned]
    if len(active) < 2:
        raise ValueError("Bandingkan setidaknya dua kriteria.")
    pairs = [p for p in PAIRS if set(p.split("|")) <= mentioned]
    upper = {
        tuple(active.index(x) for x in pair.split("|")): comparisons.get(pair, 1.0)
        for pair in pairs
    }
    matrix = build_reciprocal_matrix(upper, len(active))
    result = compute_ahp(matrix)
    raw = result["weights"]

    def deviation(pair):
        i, j = (active.index(x) for x in pair.split("|"))
        return abs(math.log(matrix[i][j]) - math.log(raw[i] / raw[j]))

    weights = dict.fromkeys(CRITERIA, 0.0)
    weights.update({k: round(w * 100, 6) for k, w in zip(active, raw)})
    return {
        "weights": weights,
        "consistency_ratio": round(max(result["consistency_ratio"], 0.0), 4),
        "consistent": bool(result["is_valid"]),
        # The answer that disagrees most with the others: what to revisit first.
        "revisit": None if result["is_valid"] else max(pairs, key=deviation),
    }


class JobInput(BaseModel):
    title: str = Field(min_length=3, max_length=120)
    department: str = Field(default="", max_length=80)
    location: str = Field(default="", max_length=120)
    description: str = Field(default="", max_length=8000)
    status: Literal["open", "closed"] = "open"
    required_skills: list[str] = Field(min_length=1, max_length=40)
    required_experience_months: int = Field(default=36, ge=0, le=480)
    required_education_level: Level = "S1"
    required_certifications: list[str] = Field(default_factory=list, max_length=20)
    required_languages: list[str] = Field(
        default_factory=lambda: ["Indonesia"], max_length=15
    )
    weights: dict[str, float] = Field(default_factory=lambda: DEFAULT_WEIGHTS.copy())
    comparisons: dict[str, float] = Field(default_factory=dict)

    @model_validator(mode="after")
    def validate_content(self):
        self.title = self.title.strip()
        if len(self.title) < 3:
            raise ValueError("Nama posisi minimal 3 karakter.")
        self.required_skills = tidy(self.required_skills)
        self.required_certifications = tidy(self.required_certifications)
        self.required_languages = tidy(self.required_languages)
        if not self.required_skills:
            raise ValueError("Isi setidaknya satu keahlian.")
        if self.comparisons:
            ahp = derive_weights(self.comparisons)
            if not ahp["consistent"]:
                raise ValueError(
                    "Jawaban perbandingan belum konsisten. Tinjau kembali pasangan yang ditandai."
                )
            self.weights = ahp["weights"]
        if set(self.weights) != set(CRITERIA):
            raise ValueError("Kelima bobot kriteria wajib diisi.")
        if (
            any(not math.isfinite(v) or v < 0 for v in self.weights.values())
            or sum(self.weights.values()) <= 0
        ):
            raise ValueError("Bobot tidak boleh negatif dan totalnya harus di atas 0.")
        total = sum(self.weights.values())
        self.weights = {k: round(self.weights[k] / total * 100, 6) for k in CRITERIA}
        return self


class JobUpdate(JobInput):
    version: int = Field(ge=1)


class Position(BaseModel):
    title: str = Field(default="", max_length=200)
    period: str = Field(default="", max_length=80)
    months: int = Field(default=0, ge=0, le=720)


class ProfileInput(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    headline: str = Field(default="", max_length=160)
    email: str = Field(default="", max_length=160)
    phone: str = Field(default="", max_length=40)
    skills: list[str] = Field(default_factory=list, max_length=100)
    experience_months: int | None = Field(default=None, ge=0, le=600)
    positions: list[Position] = Field(default_factory=list, max_length=40)
    education: Level = ""
    certifications: list[str] = Field(default_factory=list, max_length=40)
    languages: list[str] = Field(default_factory=list, max_length=20)
    summary: str = Field(default="", max_length=4000)
    # Requirement or field -> the sentence in the résumé that supports it.
    quotes: dict[str, str] = Field(default_factory=dict, max_length=200)

    @model_validator(mode="after")
    def clean(self):
        self.name = " ".join(self.name.split())
        if not self.name:
            raise ValueError("Nama kandidat wajib diisi.")
        self.skills = tidy(self.skills)
        self.certifications = tidy(self.certifications, 160)
        self.languages = tidy(self.languages)
        self.quotes = {k[:160]: v[:240] for k, v in self.quotes.items() if v.strip()}
        return self


class ReviewInput(BaseModel):
    status: Literal["new", "shortlisted", "hold", "rejected"]
    note: str = Field(default="", max_length=2000)
    version: int = Field(ge=1)


class ComparisonInput(BaseModel):
    comparisons: dict[str, float]


class LoginInput(BaseModel):
    password: str = Field(max_length=256)
