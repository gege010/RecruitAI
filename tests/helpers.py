def job(client):
    response = client.post(
        "/api/jobs",
        json={"title": "Software Engineer", "required_skills": ["Python", "SQL"]},
    )
    assert response.status_code == 201
    return response.json()


def profile(name="Test Candidate", **kw):
    return {
        "name": name,
        "skills": ["Python", "SQL"],
        "experience_months": 36,
        "education": "S1",
        "languages": ["Indonesia"],
        **kw,
    }


def add(client, jid, **kw):
    r = client.post(f"/api/jobs/{jid}/candidates", json=profile(**kw))
    assert r.status_code == 201
    return r.json()["id"]
