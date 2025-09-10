from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from math import isnan
from ..db import get_db
from ..models import Job, Resume, Evaluation
from ..config import settings
from ..services import evaluator
import logging, traceback
from uuid import UUID as PyUUID

from ..services.auth import get_current_user
from ..services.usage import get_or_create_counter, get_user_plan_and_limit
from ..models import PlanTier

router = APIRouter(prefix="/analyze", tags=["analyze"])


@router.post("/{job_id}")
async def analyze_job(
    job_id: str, db: Session = Depends(get_db), user=Depends(get_current_user)
):
    # Validate and normalize the path param as a UUID
    try:
        jid = PyUUID(job_id)
    except ValueError:
        raise HTTPException(404, "Job not found")

    # UUID-safe lookups against UUID(as_uuid=True) columns
    job = db.query(Job).filter(Job.id == jid).first()
    if not job:
        raise HTTPException(404, "Job not found")

    # Enforce plan limits per user (Free vs Pro)
    plan, _ = get_user_plan_and_limit(user.id, db)
    counter = get_or_create_counter(user.id, db)
    free_limit = int(settings.FREE_TIER_LIMIT_PER_MONTH or 0)
    pro_limit = int(settings.PRO_TIER_LIMIT_PER_MONTH or 0)
    limit = pro_limit if plan == PlanTier.PRO else free_limit

    if counter.resumes_analyzed is None:
        counter.resumes_analyzed = 0

    if counter.resumes_analyzed >= limit:
        raise HTTPException(
            status_code=403,
            detail=f"Monthly limit reached for {plan.name}. {counter.resumes_analyzed}/{limit} used. Upgrade to PRO for higher limits.",
        )

    resumes = db.query(Resume).filter(Resume.job_id == jid).all()
    if not resumes:
        raise HTTPException(400, "No resumes uploaded for this job")
    results = []

    def _safe_num(x, default=0.0):
        try:
            if x is None:
                return default
            v = float(x)
            if isnan(v):
                return default
            return v
        except Exception:
            return default

    for rs in resumes:
        try:
            parsed = rs.parsed_json or {}
            rb, llm, final, cmp, notes = evaluator.evaluate_one(
                parsed, job.description_text, settings.OPENAI_MODEL
            )

            # Normalize structures for robustness
            cmp = cmp or {}
            notes = notes or {}
            strengths_val = cmp.get("strengths") or []
            weaknesses_val = cmp.get("weaknesses") or []
            if isinstance(strengths_val, list):
                strengths_text = "\n".join(strengths_val)
            else:
                strengths_text = str(strengths_val)
            if isinstance(weaknesses_val, list):
                weaknesses_text = "\n".join(weaknesses_val)
            else:
                weaknesses_text = str(weaknesses_val)

            # Normalize interview questions into a list of dicts
            raw_q = notes.get("questions") or []
            if isinstance(raw_q, str):
                questions = [{"question": raw_q.strip()}] if raw_q.strip() else []
            elif isinstance(raw_q, list):
                # list of strings -> list of {"question": ...}
                if all(isinstance(x, str) for x in raw_q):
                    questions = [
                        {"question": x.strip()} for x in raw_q if str(x).strip()
                    ]
                # list of dicts -> keep question/rationale keys only
                elif all(isinstance(x, dict) for x in raw_q):
                    questions = []
                    for d in raw_q:
                        if not isinstance(d, dict):
                            continue
                        q_text = (d.get("question") or "").strip()
                        if not q_text:
                            continue
                        item = {"question": q_text}
                        if d.get("rationale"):
                            item["rationale"] = str(d.get("rationale")).strip()
                        questions.append(item)
                else:
                    # mixed types -> coerce everything to strings
                    questions = [
                        {"question": str(x).strip()} for x in raw_q if str(x).strip()
                    ]
            else:
                questions = []

            rb_v = _safe_num(rb)
            llm_v = _safe_num(llm)
            final_v = _safe_num(final)
            ev = Evaluation(
                job_id=job.id,
                resume_id=rs.id,
                rule_score=rb_v,
                llm_score=llm_v,
                final_score=final_v,
                strengths=strengths_text,
                weaknesses=weaknesses_text,
                suggested_questions=questions,
                llm_explanation=cmp.get("llm_explanation"),
                summary_note=notes.get("summary_note"),
            )
            db.add(ev)
            db.flush()
            counter.resumes_analyzed = (counter.resumes_analyzed or 0) + 1
            results.append(
                {
                    "resume_id": str(rs.id),
                    "candidate_name": rs.candidate_name,
                    "llm_score": llm_v,
                    "final_score": final_v,
                    "strengths": ev.strengths,
                    "weaknesses": ev.weaknesses,
                    "suggested_questions": ev.suggested_questions,
                    "llm_explanation": ev.llm_explanation,
                    "summary_note": ev.summary_note,
                }
            )
        except Exception:
            db.rollback()
            logging.exception("Failed to evaluate resume %s", rs.id)
            continue
    db.commit()
    results.sort(key=lambda r: r["final_score"], reverse=True)
    return {"job_id": job_id, "results": results}
