from __future__ import annotations

import io
import re
from fastapi import FastAPI, File, HTTPException, UploadFile, Body, Query
from fastapi.responses import Response
from pydantic import BaseModel
import fitz
from docx import Document

app = FastAPI(title="ApplyPilot document worker", version="0.1.0")
MAX_BYTES = 8 * 1024 * 1024


class Evidence(BaseModel):
    field: str
    value: str
    excerpt: str


class ParsedResume(BaseModel):
    extractedText: str
    structuredData: dict[str, object]
    evidence: list[Evidence]


class ExportRequest(BaseModel):
    extractedText: str


def extract_text(data: bytes, filename: str) -> str:
    if filename.lower().endswith(".pdf"):
        try:
            with fitz.open(stream=data, filetype="pdf") as document:
                return "\n".join(page.get_text("text") for page in document)
        except Exception as exc:
            raise HTTPException(status_code=422, detail="The PDF document could not be read") from exc
    try:
        document = Document(io.BytesIO(data))
        parts = [p.text for p in document.paragraphs if p.text.strip()]
        for table in document.tables:
            parts.extend(" | ".join(cell.text.strip() for cell in row.cells) for row in table.rows)
        return "\n".join(parts)
    except Exception as exc:
        raise HTTPException(status_code=422, detail="The DOCX document could not be read") from exc


@app.get("/health")
def health():
    return {"status": "ok"}


def parse_bytes(data: bytes, filename: str) -> ParsedResume:
    if not filename.lower().endswith((".pdf", ".docx")):
        raise HTTPException(status_code=415, detail="Only PDF and DOCX resumes are supported")
    if not data or len(data) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="Resume must be between 1 byte and 8 MB")
    if filename.lower().endswith(".pdf") and not data.startswith(b"%PDF-"):
        raise HTTPException(status_code=422, detail="File content is not a PDF")
    if filename.lower().endswith(".docx") and not data.startswith(b"PK"):
        raise HTTPException(status_code=422, detail="File content is not a DOCX archive")
    text = extract_text(data, filename)[:100_000]
    if not text.strip():
        raise HTTPException(status_code=422, detail="No selectable text found; scanned resumes need OCR")
    email = re.search(r"[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}", text, re.I)
    phone = re.search(r"(?<!\w)(?:\+?\d[\d ().-]{7,}\d)(?!\w)", text)
    skills = []
    catalog = ["Java", "Python", "JavaScript", "TypeScript", "C++", "C#", ".NET", "Rust", "React", "Angular", "Vue",
               "Spring Boot", "Node.js", "Django", "SQL", "PostgreSQL", "MySQL", "MongoDB", "Redis", "Kafka",
               "AWS", "Azure", "GCP", "Docker", "Kubernetes", "Terraform", "Linux", "Git", "CI/CD",
               "GraphQL", "REST APIs", "Microservices", "Selenium", "Cypress", "Communication", "Teamwork",
               "Leadership", "Problem solving"]
    for skill in catalog:
        match = re.search(rf"(?<![\w]){re.escape(skill)}(?![\w])", text, re.I)
        if match:
            skills.append(skill)
    evidence = []
    for field, match in (("email", email), ("phone", phone)):
        if match:
            evidence.append(Evidence(field=field, value=match.group(0), excerpt=text[max(0, match.start()-40):match.end()+40].replace("\n", " ")))
    for skill in skills:
        match = re.search(re.escape(skill), text, re.I)
        evidence.append(Evidence(field="skill", value=skill, excerpt=text[max(0, match.start()-40):match.end()+40].replace("\n", " ")))
    sections = resume_sections(text)
    education = sections.get("education", "")
    years = set(re.findall(r"\b20\d{2}\b", education))
    structured = {"email": email.group(0) if email else None, "phone": phone.group(0) if phone else None,
                  "skills": skills, "skillGroups": group_skills(skills), "sections": sections,
                  "possibleGraduationYear": int(next(iter(years))) if len(years) == 1 else None,
                  "needsReview": True}
    return ParsedResume(extractedText=text, structuredData=structured, evidence=evidence)


def group_skills(skills: list[str]) -> dict[str, list[str]]:
    groups = {"Languages": {"Java", "Python", "JavaScript", "TypeScript", "C++", "C#", ".NET", "Rust"},
              "Frameworks": {"React", "Angular", "Vue", "Spring Boot", "Node.js", "Django"},
              "Databases": {"SQL", "PostgreSQL", "MySQL", "MongoDB", "Redis", "Kafka"},
              "Cloud and tools": {"AWS", "Azure", "GCP", "Docker", "Kubernetes", "Terraform", "Linux", "Git", "CI/CD", "Selenium", "Cypress"},
              "APIs": {"REST APIs", "GraphQL", "Microservices"},
              "Professional skills": {"Communication", "Teamwork", "Leadership", "Problem solving"}}
    return {name: [skill for skill in skills if skill in members] for name, members in groups.items()
            if any(skill in members for skill in skills)}


def resume_sections(text: str) -> dict[str, str]:
    # Preserve source text for review. Headings are recognized, never inferred as achievements.
    sections: dict[str, list[str]] = {}
    current = None
    for line in text.splitlines():
        heading = SECTION.fullmatch(line.strip().rstrip(":"))
        if heading:
            current = heading.group(1).lower()
            sections.setdefault(current, [])
        elif current and line.strip():
            sections[current].append(line.strip())
    return {name: "\n".join(lines) for name, lines in sections.items() if lines}


@app.post("/v1/resumes/parse", response_model=ParsedResume)
async def parse_resume(file: UploadFile = File(...)):
    return parse_bytes(await file.read(MAX_BYTES + 1), file.filename or "resume")


@app.post("/v1/resumes/parse-raw", response_model=ParsedResume)
def parse_resume_raw(data: bytes = Body(..., media_type="application/octet-stream"), filename: str = Query(..., max_length=255)):
    return parse_bytes(data, filename)


@app.post("/v1/resumes/export")
def export_resume(payload: ExportRequest, format: str = Query(..., pattern="^(pdf|docx)$")):
    text = payload.extractedText.strip()
    if not text or len(text) > 100_000:
        raise HTTPException(status_code=422, detail="Resume text must be between 1 and 100,000 characters")
    if format == "docx":
        document = Document()
        for line in text.splitlines():
            document.add_paragraph(line)
        output = io.BytesIO()
        document.save(output)
        return Response(output.getvalue(), media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document", headers={"Content-Disposition": "attachment; filename=resume.docx"})
    return Response(render_resume_pdf(text), media_type="application/pdf",
                    headers={"Content-Disposition": "attachment; filename=resume.pdf"})


SECTION = re.compile(r"^(professional summary|summary|objective|skills|technical skills|education|"
                     r"experience|work experience|internships|internship experience|projects|selected projects|certifications|"
                     r"awards|activities|languages|links|publications):?$", re.I)


def render_resume_pdf(text: str) -> bytes:
    """Single-column, selectable text with measured wrapping and no content truncation."""
    font = fitz.Font("cjk")  # Bundled with PyMuPDF; covers Unicode and embeds in the PDF.
    if any(not ch.isspace() and not font.has_glyph(ord(ch)) for ch in set(text)):
        raise HTTPException(status_code=422, detail="The PDF font cannot represent some characters. Edit them before export.")
    document = fitz.open()
    page = document.new_page(width=595, height=842)
    page.insert_font(fontname="APText", fontbuffer=font.buffer)
    y, left, right, bottom = 46, 46, 549, 798
    lines = [line.strip() for line in text.splitlines()]
    first = next((i for i, line in enumerate(lines) if line), -1)

    def wrap(line: str, size: float) -> list[str]:
        # Split long URLs and other unbroken tokens too, keeping them inside the page.
        pieces, current = [], ""
        for word in line.split():
            candidate = (current + " " + word).strip()
            if font.text_length(candidate, fontsize=size) <= right-left:
                current = candidate
                continue
            if current:
                pieces.append(current)
            current = ""
            for char in word:
                if current and font.text_length(current + char, fontsize=size) > right-left:
                    pieces.append(current)
                    current = ""
                current += char
        return pieces + ([current] if current else [])

    for index, line in enumerate(lines):
        if not line:
            y += 4
            continue
        heading = bool(SECTION.fullmatch(line))
        size = 17 if index == first and len(line) < 90 else 11.5 if heading else 10.2
        if heading:
            y += 5
        for piece in wrap(line, size):
            if y + size > bottom:
                page = document.new_page(width=595, height=842)
                page.insert_font(fontname="APText", fontbuffer=font.buffer)
                y = 46
            page.insert_text((left, y + size), piece, fontname="APText", fontsize=size,
                             color=(0.12, 0.19, 0.28) if heading or index == first else (0.12, 0.12, 0.12))
            y += size * 1.28
        y += 1.5
    # Subsetting keeps ordinary one-page resumes small while retaining selectable text.
    document.subset_fonts()
    data = document.tobytes(garbage=4, deflate=True)
    document.close()
    return data
