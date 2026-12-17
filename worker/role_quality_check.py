"""Render the five Java-tailored fictional samples and verify selectable PDF text."""
from pathlib import Path
import json
import re
import fitz
from app import render_resume_pdf

source = Path("backend/target/role-quality")
destination = Path("QA_ARTIFACTS/resume-quality")
destination.mkdir(parents=True, exist_ok=True)
results = []
for role in ("java-backend", "software", "full-stack", "cloud", "systems"):
    text = (source / (role + ".txt")).read_text(encoding="utf-8")
    pdf = render_resume_pdf(text)
    with fitz.open(stream=pdf, filetype="pdf") as doc:
        extracted = "\n".join(page.get_text() for page in doc)
        normalize = lambda value: re.sub(r"\s+", "", value)
        assert normalize(extracted) == normalize(text), role + ": text changed"
        assert len(doc) == 1, role + ": expected one page"
        for page in doc:
            for block in page.get_text("blocks"):
                assert block[0] >= 40 and block[2] <= 555 and block[1] >= 38 and block[3] <= 810, role + ": overflow"
        results.append({"role":role,"pages":len(doc),"bytes":len(pdf),"textPreserved":True,"bounds":"PASS"})
    (destination / (role + ".pdf")).write_bytes(pdf)
(destination / "results.json").write_text(json.dumps(results,indent=2),encoding="utf-8")
print(json.dumps(results))
