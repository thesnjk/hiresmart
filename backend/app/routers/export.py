from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from sqlalchemy import literal
from io import StringIO, BytesIO
import csv
import datetime as dt
from uuid import UUID as PyUUID

from ..db import get_db
from ..models import Job, Evaluation, Resume

router = APIRouter(prefix="/export", tags=["export"])


def _validate_job(db: Session, job_id: str) -> PyUUID:
    """Normalize job_id to UUID and ensure the job exists."""
    try:
        jid = PyUUID(job_id)
    except ValueError:
        raise HTTPException(status_code=404, detail="Job not found")

    job = db.query(Job).filter(Job.id == jid).first()
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    return jid


def _query_rows(db: Session, jid: PyUUID):
    """Join resumes with evaluations for a job; order by final score desc."""
    q = (
        db.query(
            Resume.candidate_name,
            Resume.source_filename,
            Evaluation.llm_score,
            Evaluation.final_score,
            Evaluation.strengths,
            Evaluation.weaknesses,
            Evaluation.summary_note,
            Evaluation.suggested_questions,
        )
        .join(Evaluation, Evaluation.resume_id == Resume.id)
        .filter(Resume.job_id == jid)
        .order_by(Evaluation.final_score.desc())
    )
    return q.all()


def _coerce_score(v):
    if v is None:
        return ""
    try:
        return float(v)
    except Exception:
        return v


def _to_csv_response(job_title: str, rows) -> StreamingResponse:
    buffer = StringIO()
    writer = csv.writer(buffer)
    writer.writerow(
        [
            "Candidate",
            "Source File",
            "LLM Score",
            "Final Score",
            "Strengths",
            "Weaknesses",
            "Summary Note",
        ]
    )
    for (
        candidate_name,
        source_filename,
        llm_score,
        final_score,
        strengths,
        weaknesses,
        summary_note,
        suggested_questions,
    ) in rows:
        strengths_str = (
            "; ".join(strengths or [])
            if isinstance(strengths, list)
            else (strengths or "")
        )
        weaknesses_str = (
            "; ".join(weaknesses or [])
            if isinstance(weaknesses, list)
            else (weaknesses or "")
        )
        writer.writerow(
            [
                candidate_name or "",
                source_filename or "",
                _coerce_score(llm_score),
                _coerce_score(final_score),
                strengths_str,
                weaknesses_str,
                summary_note or "",
            ]
        )
    buffer.seek(0)
    filename = f"hiresmart_export_{job_title.replace(' ', '_').lower()}_{dt.datetime.utcnow().strftime('%Y%m%d-%H%M%S')}.csv"
    return StreamingResponse(
        buffer,
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename={filename}"},
    )


def _to_xlsx_response(job_title: str, rows) -> StreamingResponse:
    try:
        import pandas as pd  # type: ignore
    except Exception:
        # Fallback to CSV when pandas isn't available
        return _to_csv_response(job_title, rows)

    df_rows = []
    for (
        candidate_name,
        source_filename,
        llm_score,
        final_score,
        strengths,
        weaknesses,
        summary_note,
        suggested_questions,
    ) in rows:
        strengths_str = (
            "; ".join(strengths or [])
            if isinstance(strengths, list)
            else (strengths or "")
        )
        weaknesses_str = (
            "; ".join(weaknesses or [])
            if isinstance(weaknesses, list)
            else (weaknesses or "")
        )
        df_rows.append(
            {
                "Candidate": candidate_name or "",
                "Source File": source_filename or "",
                "LLM Score": _coerce_score(llm_score),
                "Final Score": _coerce_score(final_score),
                "Strengths": strengths_str,
                "Weaknesses": weaknesses_str,
                "Summary Note": summary_note or "",
            }
        )

    # Build questions sheet rows if available
    q_rows = []
    for (
        candidate_name,
        source_filename,
        _llm_score,
        _final_score,
        _strengths,
        _weaknesses,
        _summary_note,
        suggested_questions,
    ) in rows:
        if isinstance(suggested_questions, list):
            for idx, q in enumerate(suggested_questions, start=1):
                if isinstance(q, dict):
                    question = q.get("question") or q.get("q") or ""
                    rationale = q.get("rationale") or q.get("why") or ""
                else:
                    question = str(q)
                    rationale = ""
                q_rows.append(
                    {
                        "Candidate": candidate_name or "",
                        "Source File": source_filename or "",
                        "#": idx,
                        "Question": question,
                        "Rationale": rationale,
                    }
                )

    import pandas as pd  # type: ignore

    out = BytesIO()
    with pd.ExcelWriter(out, engine="xlsxwriter") as writer:  # type: ignore
        pd.DataFrame(df_rows).to_excel(writer, index=False, sheet_name="Candidates")
        if q_rows:
            pd.DataFrame(q_rows).to_excel(writer, index=False, sheet_name="Questions")
    out.seek(0)
    filename = f"hiresmart_export_{job_title.replace(' ', '_').lower()}_{dt.datetime.utcnow().strftime('%Y%m%d-%H%M%S')}.xlsx"
    return StreamingResponse(
        out,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename={filename}"},
    )


@router.get("/{job_id}")
async def export_job(job_id: str, format: str = "csv", db: Session = Depends(get_db)):
    jid = _validate_job(db, job_id)
    job = db.query(Job).filter(Job.id == jid).first()
    rows = _query_rows(db, jid)
    if not rows:
        raise HTTPException(status_code=400, detail="No evaluated candidates to export")

    fmt = (format or "csv").lower()
    if fmt == "csv":
        return _to_csv_response(job.title, rows)
    if fmt in {"xlsx", "excel"}:
        return _to_xlsx_response(job.title, rows)
    raise HTTPException(
        status_code=400, detail="Unsupported format. Use 'csv' or 'xlsx'."
    )


# Convenience routes that forward to the main handler
@router.get("/{job_id}/csv")
async def export_csv(job_id: str, db: Session = Depends(get_db)):
    return await export_job(job_id, format="csv", db=db)


@router.get("/{job_id}/xlsx")
async def export_xlsx(job_id: str, db: Session = Depends(get_db)):
    return await export_job(job_id, format="xlsx", db=db)
