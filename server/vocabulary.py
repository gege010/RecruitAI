"""Shared terms: how the same requirement is written in different résumés."""

import re

ALIASES = {
    "js": "javascript",
    "ts": "typescript",
    "react.js": "react",
    "reactjs": "react",
    "vue.js": "vue",
    "vuejs": "vue",
    "next.js": "nextjs",
    "node.js": "node",
    "nodejs": "node",
    "postgres": "postgresql",
    "k8s": "kubernetes",
    "golang": "go",
    "ms excel": "excel",
    "microsoft excel": "excel",
    "rest api": "rest",
    "restful api": "rest",
    "rest apis": "rest",
    "pembelajaran mesin": "machine learning",
    "statistika": "statistics",
    "statistik": "statistics",
    "visualisasi data": "data visualization",
    "rekrutmen": "recruitment",
    "perekrutan": "recruitment",
    "recruiting": "recruitment",
    "penggajian": "payroll",
    "manajemen kinerja": "performance management",
    "akuntansi": "accounting",
    "perpajakan": "taxation",
    "pajak": "taxation",
    "tax": "taxation",
    "audit": "auditing",
    "laporan keuangan": "financial reporting",
    "analisis keuangan": "financial analysis",
    "manajemen risiko": "risk management",
    "analisis kredit": "credit analysis",
    "manajemen proyek": "project management",
    "pemasaran digital": "digital marketing",
    "komunikasi": "communication",
    "negosiasi": "negotiation",
    "layanan pelanggan": "customer service",
    "bahasa indonesia": "indonesia",
    "indonesian": "indonesia",
    "bahasa inggris": "inggris",
    "english": "inggris",
    "chinese": "mandarin",
    "bahasa mandarin": "mandarin",
    "japanese": "jepang",
    "bahasa jepang": "jepang",
    "korean": "korea",
    "bahasa korea": "korea",
    "german": "jerman",
    "bahasa jerman": "jerman",
    "french": "prancis",
    "bahasa prancis": "prancis",
    "arabic": "arab",
    "bahasa arab": "arab",
    "dutch": "belanda",
    "bahasa belanda": "belanda",
}


def canonical(value):
    text = re.sub(r"\s+", " ", value.strip().casefold())
    return ALIASES.get(text, text)


def variants(term):
    """Every known spelling that means the same thing as ``term``."""
    base = canonical(term)
    return {" ".join(term.split()).casefold(), base} | {
        alias for alias, target in ALIASES.items() if target == base
    }


def pattern(term):
    # '+' and '#' count as word characters so "C" is not found inside "C++".
    options = "|".join(
        re.escape(v).replace(r"\ ", r"\s+")
        for v in sorted(variants(term), key=len, reverse=True)
    )
    # "(?<!\w\.)" keeps the "js" in "React.js" from counting as JavaScript.
    return re.compile(rf"(?<![\w+#])(?<!\w\.)(?:{options})(?![\w+#])", re.I)
