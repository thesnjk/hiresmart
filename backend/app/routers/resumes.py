from fastapi import APIRouter, Depends, UploadFile, File, HTTPException
from fastapi.responses import JSONResponse
from typing import List
from sqlalchemy.orm import Session
from ..db import get_db
from ..models import Resume, Job
from ..config import settings
from ..utils.files import safe_save_upload
from ..services import parser
import logging, traceback
from uuid import UUID as PyUUID


def _derive_candidate_name(filename: str) -> str:
    import os, re

    base = os.path.splitext(filename or "")[0]
    # Replace separators with spaces and collapse multiple spaces
    base = re.sub(r"[_\-.]+", " ", base).strip()
    # Heuristic: take first 2 tokens that look like words
    parts = [p for p in base.split() if p.isalpha()]
    if not parts:
        return "Unknown"
    if len(parts) == 1:
        return parts[0].capitalize()
    return f"{parts[0].capitalize()} {parts[1].capitalize()}"


router = APIRouter(prefix="/resumes", tags=["resumes"])


@router.post("/{job_id}")
async def upload_resumes(
    job_id: str, files: List[UploadFile] = File(...), db: Session = Depends(get_db)
):
    try:
        # Validate that the job exists
        try:
            jid = PyUUID(job_id)
        except ValueError:
            raise HTTPException(status_code=404, detail="Job not found")
        job = db.query(Job).filter(Job.id == jid).first()
        if not job:
            raise HTTPException(status_code=404, detail="Job not found")

        allowed_ext = {".pdf", ".docx"}
        successes = []
        errors = []

        import os

        for upl in files:
            # quick extension check to fail fast on unsupported types
            ext = os.path.splitext(upl.filename or "")[1].lower()
            if ext not in allowed_ext:
                errors.append(
                    {
                        "file": upl.filename,
                        "error": f"Unsupported file type: {ext}. Only PDF and DOCX are allowed.",
                    }
                )
                continue
            try:
                # Save file
                path = safe_save_upload(upl, settings.STORAGE_DIR, f"resumes/{jid}")
                # Extract & parse
                raw = parser.extract_text(path)
                parsed = parser.simple_parse_resume(raw)
                # Persist
                r = Resume(
                    job_id=jid,
                    source_filename=upl.filename,
                    candidate_name=_derive_candidate_name(upl.filename or ""),
                    file_path=path,
                    raw_text=raw,
                    parsed_json=parsed,
                )
                db.add(r)
                db.flush()  # get id without committing the whole transaction yet
                successes.append(
                    {"id": str(r.id), "source_filename": r.source_filename}
                )
            except Exception as e:
                logging.exception(
                    "Failed to process resume %s", getattr(upl, "filename", "unknown")
                )
                errors.append(
                    {
                        "file": getattr(upl, "filename", "unknown"),
                        "error": str(e),
                        "trace": traceback.format_exc(),
                    }
                )

        db.commit()
        status_code = 207 if errors and successes else (200 if successes else 400)
        return JSONResponse(
            content={"resumes": successes, "errors": errors}, status_code=status_code
        )

    except Exception as e:
        logging.exception("Fatal error in upload_resumes for job_id=%s", job_id)
        try:
            db.rollback()
        except Exception:
            pass
        return JSONResponse(
            content={
                "resumes": [],
                "errors": [
                    {
                        "file": "__batch__",
                        "error": str(e),
                        "trace": traceback.format_exc(),
                    }
                ],
            },
            status_code=500,
        )
