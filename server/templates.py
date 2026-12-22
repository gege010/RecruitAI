"""Starting requirements per job family. Always editable before saving."""


def _t(key, label, department, months, skills, certifications=(), languages=()):
    return {
        "key": key,
        "label": label,
        "department": department,
        "required_experience_months": months,
        "required_education_level": "S1",
        "required_skills": list(skills),
        "required_certifications": list(certifications),
        "required_languages": list(languages) or ["Indonesia", "Inggris"],
    }


# fmt: off
TEMPLATES = [
    _t("frontend", "Frontend Engineer", "Engineering", 24,
       ["React", "TypeScript", "JavaScript", "CSS", "HTML", "REST API", "Git", "Testing"]),
    _t("backend", "Backend Engineer", "Engineering", 24,
       ["Python", "Java", "SQL", "REST API", "Docker", "Git", "Unit Testing", "System Design"]),
    _t("data-science", "Data Scientist", "Data", 24,
       ["Python", "SQL", "Machine Learning", "Statistics", "Data Visualization", "Pandas"]),
    _t("data-analyst", "Data Analyst", "Data", 12,
       ["SQL", "Excel", "Data Visualization", "Statistics", "Tableau", "Python"]),
    _t("devops", "DevOps Engineer", "Engineering", 36,
       ["Docker", "Kubernetes", "CI/CD", "Linux", "AWS", "Terraform", "Monitoring"],
       ["AWS Solutions Architect"]),
    _t("ui-ux", "UI/UX Designer", "Product", 24,
       ["Figma", "User Research", "Prototyping", "Wireframing", "Design System", "Usability Testing"]),
    _t("product", "Product Manager", "Product", 36,
       ["Product Strategy", "Roadmap", "User Research", "Data Analysis", "Agile", "Stakeholder Management"]),
    _t("marketing", "Digital Marketing", "Marketing", 24,
       ["Digital Marketing", "SEO", "Google Analytics", "Content Strategy", "Copywriting", "Social Media"]),
    _t("hr", "HR Generalist", "People", 24,
       ["Recruitment", "Payroll", "HRIS", "Performance Management", "Onboarding", "Employee Relations", "Excel"]),
    _t("accountant", "Akuntan", "Finance", 24,
       ["Accounting", "Financial Reporting", "Taxation", "SAP", "Excel", "Auditing", "Budgeting"],
       ["Brevet Pajak"], ["Indonesia"]),
    _t("banking", "Analis Kredit", "Finance", 24,
       ["Financial Analysis", "Risk Management", "Credit Analysis", "KYC", "Excel"], [], ["Indonesia"]),
    _t("civil", "Civil Engineer", "Konstruksi", 36,
       ["AutoCAD", "Structural Analysis", "Project Management", "SAP2000", "Revit", "Site Supervision"],
       ["SKA Teknik Sipil"], ["Indonesia"]),
]
# fmt: on

COMMON_SKILLS = sorted(
    {skill for t in TEMPLATES for skill in t["required_skills"]}
    | {
        "PostgreSQL",
        "MySQL",
        "MongoDB",
        "Redis",
        "Kafka",
        "Vue",
        "Angular",
        "Next.js",
        "Node.js",
        "PHP",
        "Laravel",
        "Kotlin",
        "Swift",
        "Flutter",
        "C++",
        "C#",
        "GCP",
        "Azure",
        "Ansible",
        "FastAPI",
        "Django",
        "Spring Boot",
        "GraphQL",
        "NumPy",
        "TensorFlow",
        "PyTorch",
        "Scikit-learn",
        "Power BI",
        "Scrum",
        "Jira",
        "Google Ads",
        "Photoshop",
        "Illustrator",
        "Negotiation",
        "Customer Service",
        "Communication",
    }
)
