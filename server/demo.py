"""Fictional sample workspace. The résumés go through the same reader as real uploads."""

from datetime import datetime, timezone

from server.extraction import read_profile

JOB = {
    "title": "Senior Frontend Engineer",
    "department": "Product & Engineering",
    "location": "Jakarta · Hybrid",
    "description": "Memimpin pengembangan antarmuka produk pembayaran yang dipakai setiap hari oleh ribuan merchant.",
    "required_skills": [
        "React",
        "TypeScript",
        "JavaScript",
        "CSS",
        "Testing",
        "Accessibility",
    ],
    "required_languages": ["Indonesia", "Inggris"],
    "required_experience_months": 48,
    "weights": {
        "education": 10,
        "experience": 30,
        "skills": 45,
        "certifications": 0,
        "languages": 15,
    },
}
TODAY = datetime(2026, 12, 1, tzinfo=timezone.utc)


def _cv(name, headline, summary, jobs, degree, skills, languages):
    slug = ".".join(name.lower().split())
    return "\n".join(
        [
            name,
            headline,
            f"{slug}@example.com | 0812-0000-0000 | Jakarta, Indonesia",
            "Profil",
            summary,
            "Pengalaman Kerja",
            *jobs,
            "Pendidikan",
            degree,
            "Keahlian",
            skills,
            "Bahasa",
            languages,
        ]
    )


RESUMES = [
    _cv(
        "Nadia Putri",
        "Senior Frontend Engineer",
        "Membangun design system dan memimpin tim kecil berisi empat engineer.",
        [
            "Lead Frontend, Kirana Pay, Jan 2023 - Sekarang",
            "Menyusun design system React dan TypeScript untuk 12 produk.",
            "Menaikkan skor accessibility aplikasi kasir hingga memenuhi WCAG AA.",
            "Frontend Engineer, Studio Lembayung, Mar 2020 - Des 2022",
            "Menulis automated testing untuk alur pembayaran.",
        ],
        "S1 Teknik Informatika, 2015 - 2019",
        "React, TypeScript, JavaScript, CSS, Testing, Accessibility, Git",
        "Bahasa Indonesia, Bahasa Inggris",
    ),
    _cv(
        "Raka Pratama",
        "Software Engineer",
        "Terbiasa bekerja di antara desain dan backend.",
        [
            "Software Engineer, Nusa Logistik, Feb 2022 - Sekarang",
            "Memimpin migrasi dasbor dari JavaScript ke TypeScript dan React.",
            "Web Developer, Karsa Digital, Jul 2020 - Jan 2022",
            "Mengembangkan halaman kampanye dengan CSS modern.",
        ],
        "Sarjana Ilmu Komputer, 2016 - 2020",
        "React, TypeScript, JavaScript, CSS, Node.js, Docker",
        "Bahasa Indonesia, English",
    ),
    _cv(
        "Clara Wijaya",
        "UI Engineer",
        "Menerjemahkan desain menjadi komponen yang rapi dan mudah diakses.",
        [
            "UI Engineer, Rupa Studio, Agu 2023 - Sekarang",
            "Mengaudit accessibility dan memperbaiki navigasi keyboard.",
            "Junior UI Engineer, Rupa Studio, Jan 2023 - Jul 2023",
            "Menulis visual regression testing untuk pustaka komponen.",
        ],
        "S1 Desain Komunikasi Visual, 2018 - 2022",
        "React, JavaScript, CSS, Testing, Accessibility, Figma",
        "Bahasa Indonesia, Bahasa Inggris",
    ),
    _cv(
        "Dimas Saputra",
        "Frontend Developer",
        "Berpengalaman di aplikasi perbankan internal.",
        [
            "Frontend Developer, Bank Samudra, Mei 2020 - Sekarang",
            "Merawat aplikasi React dan TypeScript untuk 60 kantor cabang.",
        ],
        "D3 Manajemen Informatika, 2016 - 2019",
        "React, TypeScript, JavaScript, CSS, SQL",
        "Bahasa Indonesia",
    ),
    _cv(
        "Alya Rahman",
        "Web Developer",
        "Senang merapikan produk yang sudah berjalan.",
        [
            "Web Developer, Kelas Pintar, Nov 2024 - Sekarang",
            "Menambahkan testing pada modul pendaftaran siswa.",
        ],
        "S1 Sistem Informasi, 2020 - 2024",
        "JavaScript, CSS, Testing, PHP, Laravel",
        "Bahasa Indonesia, Bahasa Inggris",
    ),
    _cv(
        "Bima Aditya",
        "Product Engineer",
        "Pernah membangun produk dari nol bersama tim kecil.",
        ["Product Engineer di beberapa startup tahap awal."],
        "S2 Magister Teknologi Informasi, 2019 - 2021",
        "React, TypeScript, JavaScript, CSS, Testing, GraphQL",
        "Bahasa Indonesia, Bahasa Inggris",
    ),
    _cv(
        "Sekar Ayuningtyas",
        "Frontend Engineer",
        "Fokus pada performa dan kualitas antarmuka.",
        [
            "Frontend Engineer, Teman Belanja, Jun 2021 - Sekarang",
            "Memangkas waktu muat halaman katalog React sebesar 38 persen.",
            "Magang Web, Teman Belanja, Jan 2021 - Mei 2021",
        ],
        "S1 Matematika, 2016 - 2020",
        "React, JavaScript, CSS, Testing, Webpack",
        "Bahasa Indonesia, Bahasa Inggris",
    ),
    _cv(
        "Yohanes Tambunan",
        "Junior Developer",
        "Baru beralih karier dari administrasi ke teknologi.",
        [
            "Junior Developer, Warung Kode, Feb 2026 - Sekarang",
            "Membuat halaman profil usaha dengan JavaScript dan CSS.",
        ],
        "SMK Rekayasa Perangkat Lunak, 2017 - 2020",
        "JavaScript, CSS, WordPress",
        "Bahasa Indonesia",
    ),
]


def profiles(job):
    return [read_profile(text, job, TODAY) for text in RESUMES]
