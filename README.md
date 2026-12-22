# RecruitAI

RecruitAI is a local-first résumé screening workspace. Set the requirements for a role, add CVs, and see who fits, with the line in the CV that supports each point. The recruiter makes the decision. The interface is in Indonesian.

![A candidate profile in RecruitAI with the evidence print, fit score, requirements and supporting quotes](docs/screenshots/kandidat.png)

## Quick start

Install **Python 3.11 or 3.12**, then clone the repository or download the ZIP from GitHub's **Code** menu.

```sh
git clone https://github.com/gege010/RecruitAI.git
cd RecruitAI
```

On **Windows**, double-click **Start RecruitAI.cmd**. On **macOS or Linux**, run:

```sh
python3 run_local.py
```

The first run creates a virtual environment and installs the dependencies, including the model that reads scans. This needs the internet once; reading CVs afterwards does not. Then open [http://127.0.0.1:8000](http://127.0.0.1:8000) and choose **Coba dengan data contoh** to explore eight fictional candidates, or **Buat lowongan** to start your own. Press **Ctrl+C** in the terminal to stop.

## What it does

- **Reads CVs.** Text PDFs are read on your own computer, including two-column layouts. Up to 10 MB and 20 pages each.
- **Reads scans, also on your own computer.** Scanned pages are read with [PP-OCRv6 small](https://github.com/RapidAI/RapidOCR), a 31 MB open model that needs no key, no graphics card and has no usage limit. Tilted, sideways and upside-down pages are straightened. Handwriting and blurry photos may not be readable.
- **Weighs what matters.** Start from 12 job templates, set weights directly, or compare criteria in pairs (AHP).
- **Explains the ranking.** Every score comes with what supports it, what is missing and what still needs checking.
- **Compares people.** Put two to four candidates side by side against the same requirements.
- **Records decisions.** Shortlist, consider or decline, with notes and an activity log. Names can be hidden for a fairer review.
- **Reports.** Print, or download Excel or CSV.

| Compare | Criteria |
|---|---|
| ![Three candidates compared requirement by requirement](docs/screenshots/bandingkan.png) | ![Weight sliders with a live preview of the ranking](docs/screenshots/kriteria.png) |

## How the score works

The score is the weighted share of the role's requirements that the CV shows, from 0 to 100. It is not a prediction of performance. The order combines three methods (SAW, Weighted Product and TOPSIS) with a Borda count. Only skills, experience, education, certification and language count. Something missing from a CV is marked for checking, not treated as proof that the person lacks it.

## Your data

Profiles, notes and results are stored in `var/recruitai.sqlite3` on your computer. Original PDFs are not kept. Deleting a candidate also removes them from saved results.

CVs are never sent to an outside service, and the app needs no API key. Settings for a shared server are in [.env.example](.env.example).

The launcher only accepts connections from your own computer. Before using it on a shared server with real candidates, follow the [operations guide](docs/OPERATIONS.md).

## Development

FastAPI serves the [API](server/) and the [interface](web/), which has no build step. The [ranking methods](core/mcdm/) are separate.

```sh
python -m pip install -r requirements-dev.txt
python -m pytest -q
python -m ruff check run_local.py server tests core/mcdm scripts
npm ci
npm run check
npx playwright install chromium
npm run test:browser
```

Use `python scripts/dev.py` to work against a separate development database. The [design system](docs/DESIGN.md) explains the interface.

To report a problem, [open an issue](https://github.com/gege010/RecruitAI/issues) with the steps, your operating system and Python version. Use fictional candidate data only.

## Credits

RecruitAI began in 2026 as an academic project at Fakultas Ilmu Komputer, Universitas Brawijaya, by Ambar Willis Widiansyah, Anugerah Gabriel Hutajulu, Andhika Daniswara Hidayat, Raditya Ramadhan Firdanto and Rubens Willsandro Taimenas.

Scans are read with [PP-OCRv6](https://github.com/PaddlePaddle/PaddleOCR) through [RapidOCR](https://github.com/RapidAI/RapidOCR), both under the Apache License 2.0.

The Mona Sans typeface is used under the [SIL Open Font License](web/fonts/OFL.txt).
