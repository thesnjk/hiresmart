from typing import List, Optional, Any, Dict
from uuid import UUID
from pydantic import BaseModel, ConfigDict


class JobOut(BaseModel):
    id: UUID
    title: str
    description_text: str

    # Pydantic v2: replace orm_mode with from_attributes
    model_config = ConfigDict(from_attributes=True)


class EvaluationOut(BaseModel):
    resume_id: UUID
    candidate_name: Optional[str]
    rule_score: float
    llm_score: Optional[float]
    final_score: float
    strengths: Optional[str]
    weaknesses: Optional[str]
    summary_note: Optional[str]
    suggested_questions: Optional[List[Dict[str, Any]]]
    llm_explanation: Optional[str]

    model_config = ConfigDict(from_attributes=True)


class AnalyzeResponse(BaseModel):
    job_id: UUID
    results: List[EvaluationOut]
