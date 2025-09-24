from fastapi import APIRouter, Depends, UploadFile, File, Form, HTTPException
from sqlalchemy.orm import Session
from ..db import get_db, Base, engine
from ..models import Job
from ..schemas import JobOut
from ..config import settings
from ..services import parser
from ..utils.files import safe_save_upload
from typing import List
from uuid import UUID as PyUUID

router = APIRouter(prefix="/jobs", tags=["jobs"])
Base.metadata.create_all(bind=engine)  # MVP init


@router.post("", response_model=JobOut)
async def create_job(
    title: str = Form(...),
    jd: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    jd_path = safe_save_upload(jd, settings.STORAGE_DIR, "jd")
    jd_text = parser.extract_text(jd_path)
    job = Job(title=title, description_text=jd_text, jd_file_path=jd_path)
    db.add(job)
    db.commit()
    db.refresh(job)
    return job


@router.get("", response_model=List[JobOut])
async def list_jobs(limit: int = 20, db: Session = Depends(get_db)):
    """Return the most recent jobs (default 20)."""
    q = db.query(Job).order_by(Job.created_at.desc()).limit(max(1, min(limit, 100)))
    return q.all()


@router.get("/{job_id}", response_model=JobOut)
async def get_job(job_id: str, db: Session = Depends(get_db)):
    """Return a single job by UUID; 404 if not found or invalid UUID."""
    try:
        jid = PyUUID(job_id)
    except ValueError:
        raise HTTPException(status_code=404, detail="Job not found")

    job = db.query(Job).filter(Job.id == jid).first()
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    return job
