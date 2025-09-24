import fitz  # PyMuPDF
from docx import Document as Docx
import re
from .skills_lexicon import CORE_SKILLS


def _read_pdf(path: str) -> str:
    text = []
    with fitz.open(path) as doc:
        for page in doc:
            text.append(page.get_text())
    return "\n".join(text).strip()


def _read_docx(path: str) -> str:
    doc = Docx(path)
    return "\n".join(p.text for p in doc.paragraphs).strip()


def extract_text(path: str) -> str:
    if path.lower().endswith(".pdf"):
        return _read_pdf(path)
    if path.lower().endswith(".docx"):
        return _read_docx(path)
    raise ValueError("Unsupported file type.")


def simple_parse_resume(raw: str) -> dict:
    tokens = {
        t.lower().strip(",.;:() ") for t in re.findall(r"[A-Za-z0-9.\-+#/]+", raw)
    }
    skills = sorted(s for s in CORE_SKILLS if s in tokens)
    return {
        "skills": skills,
        "experiences": [],
        "education": [],
        "certifications": [],
        "summary": raw[:1000],
    }


def rule_based_score(candidate: dict, jd_text: str) -> float:
    jd_tokens = {t.lower() for t in re.findall(r"[A-Za-z0-9.\-+#/]+", jd_text)}
    hard_overlap = len(set(candidate.get("skills", [])) & jd_tokens)
    denom = max(1, len(set(candidate.get("skills", []))))
    hard_score = 100.0 * (hard_overlap / denom)
    bonus = min(
        10.0,
        len(set(["lead", "scale", "optimize", "design", "mentor"]) & jd_tokens) * 2.0,
    )
    return max(0.0, min(100.0, 0.6 * hard_score + bonus))
