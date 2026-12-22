"""Downloadable results. Text cells are neutralised against formula injection."""

import csv
import io
from datetime import datetime, timedelta, timezone

from server.explain import explain
from server.models import CRITERIA

STATUS = {
    "new": "Belum ditinjau",
    "shortlisted": "Shortlist",
    "hold": "Pertimbangkan",
    "rejected": "Tidak dilanjutkan",
}
LABELS = dict(
    zip(CRITERIA, ["Pendidikan", "Pengalaman", "Keahlian", "Sertifikasi", "Bahasa"])
)
WIB = timezone(timedelta(hours=7))


def safe(value):
    if isinstance(value, str) and value.lstrip().startswith(
        ("=", "+", "-", "@", "\t", "\r")
    ):
        return "'" + value
    return value


def rows(snapshot, current):
    header = [
        "Peringkat",
        "Nama",
        "Email",
        "Telepon",
        "Kesesuaian (%)",
        "Kategori",
        *[f"{LABELS[k]} (%)" for k in CRITERIA],
        "Keahlian terpenuhi",
        "Keahlian belum terlihat",
        "Keputusan",
        "Catatan",
        "Rekomendasi sistem",
    ]
    profiles = {c["id"]: c for c in snapshot["candidates"]}
    body = []
    for r in snapshot["results"]:
        c = current.get(r["id"], profiles[r["id"]])
        p = c["profile"]
        reason = explain(profiles[r["id"]]["profile"], snapshot["job"], r)
        body.append(
            [
                r["rank"],
                p["name"],
                p.get("email", ""),
                p.get("phone", ""),
                r["score"],
                reason["fit"],
                *[round(r["dimensions"][k] * 100) for k in CRITERIA],
                ", ".join(r["evidence"]["matched"]),
                ", ".join(r["evidence"]["missing"]),
                STATUS[c["status"]],
                c["note"],
                reason["advice"],
            ]
        )
    return header, [[safe(v) for v in row] for row in body]


def meta(snapshot, run_id, created_at):
    time = datetime.fromisoformat(created_at).astimezone(WIB)
    return [
        ["Posisi", safe(snapshot["job"]["title"])],
        ["Waktu analisis", time.strftime("%d-%m-%Y %H:%M WIB")],
        ["Mesin", snapshot["engine"]],
        ["ID analisis", run_id],
        *[
            [f"Bobot {LABELS[k]} (%)", round(snapshot["job"]["weights"][k], 1)]
            for k in CRITERIA
        ],
        ["Catatan", "Skor menunjukkan kecocokan bukti, bukan peluang keberhasilan."],
    ]


def as_csv(header, body):
    out = io.StringIO(newline="")
    writer = csv.writer(out)
    writer.writerow(header)
    writer.writerows(body)
    return ("\ufeff" + out.getvalue()).encode("utf-8")


def as_xlsx(header, body, info):
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter

    book = Workbook()
    sheet = book.active
    sheet.title = "Peringkat"
    sheet.append(header)
    for row in body:
        sheet.append(row)
    for cell in sheet[1]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="5B1A3A")
        cell.alignment = Alignment(vertical="center", wrap_text=True)
    sheet.row_dimensions[1].height = 32
    for index, title in enumerate(header, 1):
        longest = max([len(title), *(len(str(row[index - 1])) for row in body)])
        sheet.column_dimensions[get_column_letter(index)].width = min(
            max(12, longest + 2), 48
        )
    for line in sheet.iter_rows(min_row=2):
        for cell in line:
            cell.alignment = Alignment(vertical="top", wrap_text=True)
    sheet.freeze_panes = "C2"
    sheet.auto_filter.ref = sheet.dimensions
    details = book.create_sheet("Tentang analisis")
    for row in info:
        details.append(row)
    details.column_dimensions["A"].width = 26
    details.column_dimensions["B"].width = 60
    out = io.BytesIO()
    book.save(out)
    return out.getvalue()
