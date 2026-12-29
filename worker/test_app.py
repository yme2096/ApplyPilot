import io
import unittest

import fitz
from docx import Document
from fastapi import HTTPException

from app import MAX_BYTES, parse_bytes, group_skills, resume_sections, render_resume_pdf


def synthetic_pdf(text: str = "Fictional Candidate\nPython engineer") -> bytes:
    document = fitz.open()
    page = document.new_page()
    page.insert_text((72, 72), text)
    data = document.tobytes()
    document.close()
    return data


class ResumeParserTests(unittest.TestCase):
    def test_two_columns_read_in_column_order(self):
        pdf = fitz.open()
        page = pdf.new_page()
        page.insert_text((40, 80), "Skills\nJava\nSpring Boot")
        page.insert_text((320, 80), "Education\nExample University\n2028")
        result = parse_bytes(pdf.tobytes(), "columns.pdf").extractedText
        pdf.close()
        self.assertLess(result.index("Spring Boot"), result.index("Education"))

    def test_ten_distinct_synthetic_resumes_and_layouts(self):
        cases = [
            ("Java backend", ["Java", "Spring Boot", "PostgreSQL"]),
            ("MERN full stack", ["MongoDB", "React", "Node.js", "JavaScript"]),
            ("Frontend", ["TypeScript", "React", "CSS"]),
            ("Python developer", ["Python", "Django", "SQL"]),
            ("Data analyst", ["SQL", "Python", "Communication"]),
            ("Machine learning", ["Python", "Linux", "Docker"]),
            ("Cloud DevOps", ["AWS", "Kubernetes", "Terraform"]),
            ("Computer science fresher", ["Java", "Git", "SQL"]),
            ("Student intern", ["Python", "Teamwork", "Git"]),
            ("Experienced engineer", ["Rust", "Kafka", "Leadership"]),
        ]
        for index, (role, skills) in enumerate(cases):
            with self.subTest(role=role):
                text = (f"Fictional Person {index}\nSkills\n{', '.join(skills)}\nEducation\n"
                        "Example University, expected 2028\nProjects\nBuilt a sample service\n"
                        "Experience\nExample internship\nCertifications\nExample credential")
                if index % 3 == 0:
                    doc = Document()
                    for line in text.splitlines():
                        doc.add_paragraph(line)
                    table = doc.add_table(rows=1, cols=1)
                    table.cell(0, 0).text = "Table evidence"
                    output = io.BytesIO()
                    doc.save(output)
                    result = parse_bytes(output.getvalue(), "fictional.docx")
                else:
                    pdf = fitz.open()
                    page = pdf.new_page()
                    if index % 3 == 1:
                        page.insert_text((45, 55), f"Fictional Person {index}")
                        page.insert_text((45, 110), "Skills\n" + ", ".join(skills))
                        page.insert_text((315, 110), "Education\nExample University, expected 2028")
                        pdf.new_page().insert_text((45, 55), "Projects\nBuilt a sample service\nExperience\nExample internship\nCertifications\nExample credential")
                    else:
                        page.insert_text((45, 55), text)
                    result = parse_bytes(pdf.tobytes(), "fictional.pdf")
                    pdf.close()
                self.assertTrue(set(skills).issubset(result.structuredData["skills"]))
                self.assertEqual(result.structuredData["possibleGraduationYear"], 2028)
                for section in ("education", "projects", "experience", "certifications"):
                    self.assertIn(section, result.structuredData["sections"])
                exported = render_resume_pdf(result.extractedText)
                self.assertIn(f"Fictional Person {index}", parse_bytes(exported, "export.pdf").extractedText)

    def test_encrypted_scanned_and_invalid_docx_are_controlled(self):
        pdf = fitz.open()
        page = pdf.new_page()
        page.insert_text((50, 50), "Fictional scanned resume")
        image = page.get_pixmap()
        scan = fitz.open()
        scan.new_page().insert_image(fitz.Rect(0, 0, 595, 842), pixmap=image)
        encrypted = pdf.tobytes(encryption=fitz.PDF_ENCRYPT_AES_256, owner_pw="fictional", user_pw="fictional")
        for data, filename in ((scan.tobytes(), "scan.pdf"), (encrypted, "locked.pdf"), (b"PKinvalid", "invalid.docx")):
            with self.subTest(filename=filename), self.assertRaises(HTTPException) as raised:
                parse_bytes(data, filename)
            self.assertEqual(raised.exception.status_code, 422)
        pdf.close()
        scan.close()
    def test_review_sections_and_skill_groups_preserve_explicit_evidence(self):
        sections = resume_sections("Education\nExample University, 2028\nProjects\nBuilt an API")
        self.assertEqual(sections["education"], "Example University, 2028")
        self.assertEqual(sections["projects"], "Built an API")
        groups = group_skills(["Java", "PostgreSQL", "Kubernetes", "Teamwork"])
        self.assertEqual(groups["Languages"], ["Java"])
        self.assertEqual(groups["Databases"], ["PostgreSQL"])
        self.assertEqual(groups["Professional skills"], ["Teamwork"])
    def test_parses_pdf_text_and_marks_extraction_for_review(self):
        parsed = parse_bytes(synthetic_pdf(), "synthetic.pdf")
        self.assertIn("Fictional Candidate", parsed.extractedText)
        self.assertIn("Python", parsed.structuredData["skills"])
        self.assertTrue(parsed.structuredData["needsReview"])

    def test_rejects_malformed_pdf_with_controlled_422(self):
        with self.assertRaises(HTTPException) as raised:
            parse_bytes(b"%PDF-1.7\nnot a complete PDF", "bad.pdf")
        self.assertEqual(raised.exception.status_code, 422)

    def test_rejects_wrong_extension_and_oversized_payload(self):
        with self.assertRaises(HTTPException) as unsupported:
            parse_bytes(b"content", "resume.txt")
        self.assertEqual(unsupported.exception.status_code, 415)
        with self.assertRaises(HTTPException) as too_large:
            parse_bytes(b"%PDF-" + b"x" * MAX_BYTES, "large.pdf")
        self.assertEqual(too_large.exception.status_code, 413)

    def test_parses_docx_paragraphs_and_tables(self):
        document = Document()
        document.add_paragraph("Fictional Candidate")
        table = document.add_table(rows=1, cols=1)
        table.cell(0, 0).text = "Java experience"
        output = io.BytesIO()
        document.save(output)
        parsed = parse_bytes(output.getvalue(), "synthetic.docx")
        self.assertIn("Fictional Candidate", parsed.extractedText)
        self.assertIn("Java experience", parsed.extractedText)
