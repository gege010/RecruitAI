"""Weights, reasons, deletion and reports."""

import io
import json

from openpyxl import load_workbook
import pytest

from server import ai, store
from server.models import JobInput, derive_weights
from server.scoring import analyze, effective_weights
from tests.helpers import add, job, profile


def ranked(client, *people):
    j = job(client)
    ids = [add(client, j["id"], **p) for p in people]
    assert client.post(f"/api/jobs/{j['id']}/analyze").status_code == 200
    return j, ids


def listing(client, j):
    return client.get(f"/api/jobs/{j['id']}/candidates?size=500").json()


def test_criteria_that_are_not_required_give_no_points():
    j = JobInput(title="Engineer", required_skills=["Python"]).model_dump()
    assert effective_weights(j)["certifications"] == 0
    result = analyze(
        [
            {
                "id": "a",
                "profile": profile(
                    skills=[], experience_months=0, education="", languages=[]
                ),
            }
        ],
        j,
    )
    assert result[0]["score"] == 0
    j["weights"] = {**dict.fromkeys(j["weights"], 0), "certifications": 100}
    with pytest.raises(ValueError, match="tidak disyaratkan"):
        effective_weights(j)


def test_ahp_weights_and_inconsistency_hint(client):
    pairs = {
        "education|experience": 1 / 3,
        "education|skills": 1 / 5,
        "experience|skills": 1 / 2,
    }
    ahp = client.post("/api/ahp", json={"comparisons": pairs}).json()
    assert ahp["consistent"] and sum(ahp["weights"].values()) == pytest.approx(
        100, abs=1e-3
    )
    assert (
        ahp["weights"]["skills"]
        > ahp["weights"]["experience"]
        > ahp["weights"]["education"]
    )
    assert ahp["weights"]["languages"] == 0
    circular = {
        "education|experience": 7,
        "experience|skills": 7,
        "education|skills": 1 / 7,
    }
    broken = derive_weights(circular)
    assert not broken["consistent"] and broken["revisit"] in circular
    j = job(client)
    assert (
        client.put(
            "/api/jobs/" + j["id"], json={**j, "comparisons": circular}
        ).status_code
        == 422
    )
    saved = client.put("/api/jobs/" + j["id"], json={**j, "comparisons": pairs}).json()
    assert saved["weights"] == pytest.approx(ahp["weights"], abs=1e-4)
    for bad in [{"x|y": 1}, {"education|skills": 20}, {}]:
        assert client.post("/api/ahp", json={"comparisons": bad}).status_code == 422


def test_only_scoring_facts_make_results_stale(client):
    j, (first, _) = ranked(client, {"name": "A"}, {"name": "B"})
    current = client.get("/api/jobs").json()[0]
    client.put(
        "/api/jobs/" + j["id"],
        json={**current, "title": "Judul baru", "status": "closed"},
    )
    client.put(
        f"/api/candidates/{first}/profile?version=1",
        json=profile(name="A", email="a@example.com"),
    )
    data = listing(client, j)
    assert not data["stale"]
    assert next(c for c in data["items"] if c["id"] == first)["verified"]
    client.put(
        f"/api/candidates/{first}/profile?version=2",
        json=profile(name="A", skills=["SQL"]),
    )
    assert listing(client, j)["stale"]


def test_reasons_follow_the_evidence(client):
    j, _ = ranked(
        client,
        {"name": "Lengkap"},
        {
            "name": "Kurang",
            "skills": ["SQL"],
            "experience_months": 12,
            "education": "D3",
        },
    )
    top, low = (c["result"]["explanation"] for c in listing(client, j)["items"])
    assert top["fit"] == "Sangat sesuai" and top["gaps"] == []
    text = " ".join(low["gaps"])
    assert "Python" in text and "kurang 2 tahun" in text and "Diploma" in text
    assert any("Python" in q for q in low["questions"])


def test_deleting_a_candidate_erases_every_copy(client):
    j, (secret, _, _) = ranked(
        client, {"name": "Rahasia Sekali"}, {"name": "B"}, {"name": "C", "skills": []}
    )
    assert client.delete("/api/candidates/" + secret).status_code == 200
    with store.connect() as db:
        dump = "\n".join(db.iterdump())
    assert "Rahasia" not in dump
    data = listing(client, j)
    assert data["count"] == 2 and data["stale"]
    assert client.delete("/api/candidates/" + secret).status_code == 404
    assert client.delete("/api/jobs/" + j["id"]).status_code == 200
    assert client.get("/api/jobs").json() == []
    with store.connect() as db:
        assert db.execute("SELECT COUNT(*) FROM runs").fetchone()[0] == 0
    assert {a["action"] for a in client.get("/api/audit").json()} >= {
        "Kandidat dihapus",
        "Lowongan dihapus",
    }


def test_xlsx_report_has_current_decisions(client):
    j, (first, _) = ranked(client, {"name": "=1+1"}, {"name": "B", "skills": []})
    client.patch(
        "/api/candidates/" + first,
        json={"status": "hold", "note": "Tunggu", "version": 1},
    )
    response = client.get(f"/api/jobs/{j['id']}/export")
    book = load_workbook(io.BytesIO(response.content))
    header, row = [[c.value for c in r] for r in list(book["Peringkat"].rows)[:2]]
    cells = dict(zip(header, row))
    assert cells["Nama"] == "'=1+1" and cells["Keputusan"] == "Pertimbangkan"
    assert cells["Catatan"] == "Tunggu" and cells["Kesesuaian (%)"] == 100
    assert "Tentang analisis" in book.sheetnames


def test_ai_summary_is_saved_with_the_run(client, monkeypatch):
    j, _ = ranked(client, {"name": "A"}, {"name": "B"})
    monkeypatch.setattr(ai, "summarize", lambda snapshot: "Kandidat 1 lebih dulu.")
    assert client.post(f"/api/jobs/{j['id']}/summary").status_code == 200
    assert listing(client, j)["run"]["ai_summary"] == "Kandidat 1 lebih dulu."
    monkeypatch.undo()
    monkeypatch.delenv("GROQ_API_KEY", raising=False)


def test_demo_reads_real_text(client):
    assert client.post("/api/demo").status_code == 201
    j = client.get("/api/jobs").json()[0]
    data = listing(client, j)
    assert data["items"][0]["profile"]["quotes"]["React"]
    assert any(c["result"]["evidence"]["unknown"] for c in data["items"])
    assert json.dumps(data["run"]["report"])
    assert len(client.get("/api/templates").json()) >= 10
