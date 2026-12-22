import hashlib
import hmac
import json
import logging
import os
import secrets
import sqlite3
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal
from uuid import uuid4

from dotenv import load_dotenv

from fastapi import FastAPI, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from server import ai, demo, export, store
from server.explain import explain, pool_report
from server.models import (
    ComparisonInput,
    JobInput,
    JobUpdate,
    LoginInput,
    ProfileInput,
    ReviewInput,
    derive_weights,
)
from server.scoring import ENGINE, analyze, is_stale
from server.templates import TEMPLATES

load_dotenv()
ROOT = Path(__file__).resolve().parent.parent
VERSION = "2.0.0"
log = logging.getLogger("recruitai")
LOGIN_ATTEMPTS = defaultdict(deque)


def now():
    return datetime.now(timezone.utc).isoformat()


def uid():
    return str(uuid4())


@asynccontextmanager
async def lifespan(app):
    if (
        os.getenv("APP_ENV") == "production"
        and len(os.getenv("RECRUITAI_PASSWORD", "")) < 16
    ):
        raise RuntimeError(
            "Production requires RECRUITAI_PASSWORD of at least 16 characters."
        )
    store.initialize()
    yield


app = FastAPI(
    title="RecruitAI Workspace",
    version=VERSION,
    lifespan=lifespan,
    docs_url=None if os.getenv("APP_ENV") == "production" else "/docs",
)


@app.middleware("http")
async def security(request: Request, call_next):
    if request.method in {"POST", "PUT", "PATCH", "DELETE"}:
        origin = request.headers.get("origin")
        expected = os.getenv("RECRUITAI_ORIGIN", str(request.base_url).rstrip("/"))
        if origin and origin != expected:
            return JSONResponse(
                {"detail": "Asal permintaan tidak diizinkan."}, status_code=403
            )
        if (
            request.headers.get("content-length", "0").isdigit()
            and int(request.headers.get("content-length", "0")) > 12 * 1024 * 1024
        ):
            return JSONResponse(
                {"detail": "Permintaan melebihi batas 12 MB."}, status_code=413
            )
        if (
            request.url.path.startswith("/api/")
            and request.headers.get("x-recruitai-request") != "1"
        ):
            return JSONResponse(
                {"detail": "Header keamanan diperlukan."}, status_code=403
            )
    response = await call_next(request)
    response.headers.update(
        {
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "no-referrer",
            "X-Frame-Options": "DENY",
            "Cache-Control": "no-store",
            "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
            "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
        }
    )
    return response


def authorized(request: Request):
    if not os.getenv("RECRUITAI_PASSWORD"):
        # No authentication is allowed only for development on loopback.
        if os.getenv("APP_ENV") == "production" or request.client.host not in {
            "127.0.0.1",
            "::1",
            "testclient",
        }:
            raise HTTPException(401, "Atur kata sandi untuk akses jaringan.")
        return
    token = request.cookies.get("recruitai_session", "")
    with store.connect() as db:
        session = db.execute(
            "SELECT expires FROM sessions WHERE token_hash=?",
            (hashlib.sha256(token.encode()).hexdigest(),),
        ).fetchone()
    if not session or session["expires"] < time.time():
        raise HTTPException(401, "Sesi berakhir. Silakan masuk kembali.")


def get_job(db, job_id):
    row = db.execute("SELECT * FROM jobs WHERE id=?", (job_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Lowongan tidak ditemukan.")
    return store.unpack(row)


def get_candidate(db, candidate_id):
    row = db.execute("SELECT * FROM candidates WHERE id=?", (candidate_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Kandidat tidak ditemukan.")
    return row


@app.get("/health")
def health():
    with store.connect() as db:
        db.execute("SELECT 1")
    return {"status": "ok", "version": VERSION}


@app.get("/api/session")
def session(request: Request):
    try:
        authorized(request)
        authenticated = True
    except HTTPException:
        authenticated = False
    return {
        "authenticated": authenticated,
        "password_required": bool(os.getenv("RECRUITAI_PASSWORD")),
        "ai_available": ai.available(),
        "local_only": not bool(os.getenv("RECRUITAI_PASSWORD")),
    }


@app.post("/api/login")
def login(body: LoginInput, request: Request):
    attempts = LOGIN_ATTEMPTS[request.client.host]
    while attempts and attempts[0] < time.time() - 300:
        attempts.popleft()
    if len(attempts) >= 5:
        raise HTTPException(
            429, "Terlalu banyak percobaan. Coba kembali dalam 5 menit."
        )
    password = os.getenv("RECRUITAI_PASSWORD", "")
    if not password or not hmac.compare_digest(
        body.password.encode(), password.encode()
    ):
        attempts.append(time.time())
        raise HTTPException(401, "Kata sandi tidak sesuai.")
    attempts.clear()
    token = secrets.token_urlsafe(48)
    with store.connect() as db:
        db.execute("DELETE FROM sessions WHERE expires<?", (time.time(),))
        db.execute(
            "INSERT INTO sessions VALUES(?,?)",
            (hashlib.sha256(token.encode()).hexdigest(), time.time() + 28800),
        )
    response = JSONResponse({"ok": True})
    response.set_cookie(
        "recruitai_session",
        token,
        httponly=True,
        secure=os.getenv("APP_ENV") == "production",
        samesite="strict",
        max_age=28800,
    )
    return response


@app.post("/api/logout")
def logout(request: Request):
    with store.connect() as db:
        db.execute(
            "DELETE FROM sessions WHERE token_hash=?",
            (
                hashlib.sha256(
                    request.cookies.get("recruitai_session", "").encode()
                ).hexdigest(),
            ),
        )
    response = JSONResponse({"ok": True})
    response.delete_cookie("recruitai_session")
    return response


@app.get("/api/jobs", dependencies=[Depends(authorized)])
def jobs():
    with store.connect() as db:
        items = [
            store.unpack(r)
            for r in db.execute("SELECT * FROM jobs ORDER BY created_at DESC")
        ]
        for item in items:
            tally = dict(
                db.execute(
                    "SELECT json_extract(data,'$.status'), COUNT(*) FROM candidates"
                    " WHERE job_id=? GROUP BY 1",
                    (item["id"],),
                ).fetchall()
            )
            item["counts"] = {
                s: tally.get(s, 0) for s in ["new", "shortlisted", "hold", "rejected"]
            }
            item["candidate_count"] = sum(tally.values())
    return items


@app.get("/api/templates", dependencies=[Depends(authorized)])
def templates():
    return TEMPLATES


@app.post("/api/ahp", dependencies=[Depends(authorized)])
def ahp(body: ComparisonInput):
    try:
        return derive_weights(body.comparisons)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


@app.post("/api/jobs", status_code=201, dependencies=[Depends(authorized)])
def create_job(body: JobInput):
    job_id, date = uid(), now()
    with store.connect() as db:
        db.execute(
            "INSERT INTO jobs(id,data,created_at) VALUES(?,?,?)",
            (job_id, body.model_dump_json(), date),
        )
        store.audit(db, "Lowongan dibuat", job_id, date)
        return get_job(db, job_id)


@app.put("/api/jobs/{job_id}", dependencies=[Depends(authorized)])
def update_job(job_id: str, body: JobUpdate):
    with store.connect() as db:
        get_job(db, job_id)
        changed = db.execute(
            "UPDATE jobs SET data=?,version=version+1 WHERE id=? AND version=?",
            (json.dumps(body.model_dump(exclude={"version"})), job_id, body.version),
        ).rowcount
        if not changed:
            raise HTTPException(
                409, "Lowongan berubah di sesi lain. Muat ulang sebelum menyimpan."
            )
        store.audit(db, "Lowongan diperbarui", job_id, now())
        return get_job(db, job_id)


@app.delete("/api/jobs/{job_id}", dependencies=[Depends(authorized)])
def delete_job(job_id: str):
    with store.connect(write=True) as db:
        get_job(db, job_id)
        store.erase_job(db, job_id)
        store.audit(db, "Lowongan dihapus", job_id, now())
    return {"ok": True}


@app.get("/api/jobs/{job_id}/candidates", dependencies=[Depends(authorized)])
def candidates(
    job_id: str, q: str = "", status: str = "all", page: int = 1, size: int = 10
):
    if page < 1 or size not in {10, 20, 50, 500} or len(q) > 120:
        raise HTTPException(422, "Parameter daftar tidak valid.")
    with store.connect() as db:
        db.execute("BEGIN")
        job = get_job(db, job_id)
        all_items = [
            store.unpack(r)
            for r in db.execute(
                "SELECT * FROM candidates WHERE job_id=? ORDER BY created_at", (job_id,)
            )
        ]
        latest, run = store.latest_run(db, job_id)
    results = {r["id"]: r for r in run["results"]} if run else {}
    analyzed = {c["id"]: c["profile"] for c in run["candidates"]} if run else {}
    stale = bool(run) and is_stale(run, job, all_items)
    for item in all_items:
        result = item["result"] = results.get(item["id"])
        if result:
            # Explain the facts that were scored, even if the profile changed since.
            result["explanation"] = explain(analyzed[item["id"]], run["job"], result)
    all_items.sort(
        key=lambda c: (
            (c["result"]["rank"], -c["result"]["score"])
            if c["result"]
            else (999999, 0),
            c["created_at"],
        )
    )
    counts = {
        s: sum(c["status"] == s for c in all_items)
        for s in ["new", "shortlisted", "hold", "rejected"]
    }
    filtered = [
        c
        for c in all_items
        if (status == "all" or c["status"] == status)
        and q.casefold()
        in (c["profile"]["name"] + " " + " ".join(c["profile"]["skills"])).casefold()
    ]
    total = len(filtered)
    page = min(page, max(1, (total + size - 1) // size))
    return {
        "items": filtered[(page - 1) * size : page * size],
        "total": total,
        "page": page,
        "count": len(all_items),
        "has_demo": any(item["source"] == "demo" for item in all_items),
        "counts": counts,
        "stale": stale,
        "run": {
            "id": latest["id"],
            "created_at": latest["created_at"],
            "engine": run["engine"],
            "weights": run["job"]["weights"],
            "report": pool_report(run),
            "order": [r["id"] for r in run["results"]],
            "ai_summary": run.get("ai_summary", ""),
        }
        if latest
        else None,
    }


def insert_candidate(db, job_id, profile, source, fingerprint=None):
    count = db.execute(
        "SELECT COUNT(*) FROM candidates WHERE job_id=?", (job_id,)
    ).fetchone()[0]
    if count >= 500:
        raise HTTPException(422, "Batas 500 kandidat per lowongan tercapai.")
    cid = uid()
    data = {
        "profile": profile,
        "source": source,
        # Machine-read facts stay marked until a person has checked them.
        "verified": source == "manual",
        "status": "new",
        "note": "",
    }
    db.execute(
        "INSERT INTO candidates(id,job_id,data,fingerprint,created_at) VALUES(?,?,?,?,?)",
        (cid, job_id, json.dumps(data), fingerprint, now()),
    )
    store.audit(db, "Kandidat ditambahkan", cid, now())
    return cid


@app.post(
    "/api/jobs/{job_id}/candidates", status_code=201, dependencies=[Depends(authorized)]
)
def create_candidate(job_id: str, body: ProfileInput):
    with store.connect(write=True) as db:
        get_job(db, job_id)
        return {"id": insert_candidate(db, job_id, body.model_dump(), "manual")}


@app.post(
    "/api/jobs/{job_id}/upload", status_code=201, dependencies=[Depends(authorized)]
)
def upload_resume(
    job_id: str, file: UploadFile = File(...), use_ai: bool = Form(False)
):
    with store.connect() as db:
        job = get_job(db, job_id)
    content = file.file.read(10 * 1024 * 1024 + 1)
    if len(content) > 10 * 1024 * 1024:
        raise HTTPException(413, "PDF maksimal 10 MB.")
    if not content.startswith(b"%PDF-"):
        raise HTTPException(422, "Berkas bukan PDF yang valid.")
    digest = hashlib.sha256(content).hexdigest()
    with store.connect() as db:
        if db.execute(
            "SELECT id FROM candidates WHERE job_id=? AND fingerprint=?",
            (job_id, digest),
        ).fetchone():
            raise HTTPException(409, "CV ini sudah diunggah pada lowongan ini.")
    from server.extraction import extract

    try:
        profile, source = extract(content, job, use_ai)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    except Exception:
        log.warning("PDF extraction failed; no candidate saved")
        raise HTTPException(
            422, "PDF gagal diproses. Periksa berkas atau tambahkan profil manual."
        )
    try:
        with store.connect(write=True) as db:
            return {
                "id": insert_candidate(db, job_id, profile, source, digest),
                "source": source,
                "name": profile["name"],
            }
    except sqlite3.IntegrityError:
        raise HTTPException(409, "CV ini sudah diunggah pada lowongan ini.")


@app.patch("/api/candidates/{candidate_id}", dependencies=[Depends(authorized)])
def review(candidate_id: str, body: ReviewInput):
    with store.connect() as db:
        row = get_candidate(db, candidate_id)
        item = json.loads(row["data"])
        if body.status == "rejected" and not body.note.strip():
            raise HTTPException(422, "Tuliskan alasan keputusan untuk jejak tinjauan.")
        item.update(status=body.status, note=body.note)
        if not db.execute(
            "UPDATE candidates SET data=?,version=version+1 WHERE id=? AND version=?",
            (json.dumps(item), candidate_id, body.version),
        ).rowcount:
            raise HTTPException(
                409, "Profil berubah di sesi lain. Muat ulang sebelum menyimpan."
            )
        store.audit(db, "Keputusan: " + export.STATUS[body.status], candidate_id, now())
    return {"ok": True, "version": body.version + 1}


@app.put("/api/candidates/{candidate_id}/profile", dependencies=[Depends(authorized)])
def edit_profile(candidate_id: str, body: ProfileInput, version: int):
    with store.connect() as db:
        row = get_candidate(db, candidate_id)
        data = json.loads(row["data"])
        data.update(profile=body.model_dump(), verified=True)
        if not db.execute(
            "UPDATE candidates SET data=?,version=version+1 WHERE id=? AND version=?",
            (json.dumps(data), candidate_id, version),
        ).rowcount:
            raise HTTPException(
                409, "Profil berubah di sesi lain. Muat ulang sebelum menyimpan."
            )
        store.audit(db, "Profil kandidat diperiksa", candidate_id, now())
    return {"ok": True}


@app.delete("/api/candidates/{candidate_id}", dependencies=[Depends(authorized)])
def delete_candidate(candidate_id: str):
    with store.connect(write=True) as db:
        row = get_candidate(db, candidate_id)
        store.erase_candidate(db, candidate_id, row["job_id"])
        store.audit(db, "Kandidat dihapus", candidate_id, now())
    return {"ok": True}


@app.post("/api/jobs/{job_id}/analyze", dependencies=[Depends(authorized)])
def run_analysis(job_id: str):
    with store.connect(write=True) as db:
        job = get_job(db, job_id)
        items = [
            store.unpack(r)
            for r in db.execute("SELECT * FROM candidates WHERE job_id=?", (job_id,))
        ]
        if len(items) < 2:
            raise HTTPException(
                422, "Tambahkan setidaknya 2 kandidat untuk analisis perbandingan."
            )
        try:
            results = analyze(items, job)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        snapshot = {
            "engine": ENGINE,
            "job_version": job["version"],
            "job": job,
            "candidate_ids": sorted(c["id"] for c in items),
            "candidates": items,
            "results": results,
        }
        run_id = uid()
        db.execute(
            "INSERT INTO runs VALUES(?,?,?,?)",
            (run_id, job_id, json.dumps(snapshot), now()),
        )
        store.audit(db, "Analisis selesai", run_id, now())
    return {"id": run_id, "count": len(results)}


@app.post("/api/jobs/{job_id}/summary", dependencies=[Depends(authorized)])
def ai_summary(job_id: str):
    with store.connect() as db:
        get_job(db, job_id)
        row, snapshot = store.latest_run(db, job_id)
    if not row:
        raise HTTPException(422, "Jalankan analisis sebelum meminta ringkasan.")
    try:
        text = ai.summarize(snapshot)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    with store.connect(write=True) as db:
        # Attach only if nobody was erased from this run while the model was writing.
        changed = db.execute(
            "UPDATE runs SET snapshot=json_set(snapshot,'$.ai_summary',?)"
            " WHERE id=? AND snapshot=?",
            (text, row["id"], row["snapshot"]),
        ).rowcount
        if not changed:
            raise HTTPException(409, "Hasil analisis berubah. Buat ringkasan lagi.")
        store.audit(db, "Ringkasan AI dibuat", row["id"], now())
    return {"summary": text}


@app.get("/api/jobs/{job_id}/export", dependencies=[Depends(authorized)])
def export_results(job_id: str, format: Literal["xlsx", "csv"] = "xlsx"):
    with store.connect() as db:
        get_job(db, job_id)
        row, snapshot = store.latest_run(db, job_id)
        current = {
            c["id"]: store.unpack(c)
            for c in db.execute("SELECT * FROM candidates WHERE job_id=?", (job_id,))
        }
    if not row:
        raise HTTPException(422, "Jalankan analisis sebelum mengekspor.")
    header, body = export.rows(snapshot, current)
    if format == "csv":
        content, media = export.as_csv(header, body), "text/csv; charset=utf-8"
    else:
        info = export.meta(snapshot, row["id"], row["created_at"])
        content = export.as_xlsx(header, body, info)
        media = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    return Response(
        content,
        media_type=media,
        headers={
            "Content-Disposition": f'attachment; filename="recruitai-hasil-seleksi.{format}"'
        },
    )


@app.get("/api/audit", dependencies=[Depends(authorized)])
def audit_log():
    # Names are looked up when read, so erased people do not survive in the log.
    with store.connect() as db:
        return [
            dict(r)
            for r in db.execute("""
                SELECT a.id, a.action, a.subject, a.created_at,
                       c.id AS candidate_id,
                       json_extract(c.data,'$.profile.name') AS candidate,
                       j.id AS job_id, json_extract(j.data,'$.title') AS job
                FROM audit a
                LEFT JOIN candidates c ON c.id = a.subject
                LEFT JOIN runs r ON r.id = a.subject
                LEFT JOIN jobs j ON j.id = COALESCE(c.job_id, r.job_id, a.subject)
                ORDER BY a.id DESC LIMIT 200""")
        ]


@app.post("/api/demo", status_code=201, dependencies=[Depends(authorized)])
def load_demo():
    job = JobInput(**demo.JOB)
    profiles = demo.profiles(job.model_dump())
    with store.connect(write=True) as db:
        if db.execute("SELECT COUNT(*) FROM jobs").fetchone()[0]:
            raise HTTPException(
                409, "Contoh hanya dapat dimuat pada ruang kerja kosong."
            )
        jid = uid()
        db.execute(
            "INSERT INTO jobs(id,data,created_at) VALUES(?,?,?)",
            (jid, job.model_dump_json(), now()),
        )
        for profile in profiles:
            insert_candidate(db, jid, profile, "demo")
        store.audit(db, "Data contoh dimuat", jid, now())
    run_analysis(jid)
    return {"id": jid}


app.mount("/assets", StaticFiles(directory=ROOT / "web"), name="assets")


@app.get("/")
def index():
    return FileResponse(ROOT / "web/index.html")
