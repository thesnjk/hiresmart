from .openai_client import json_chat
from .parser import rule_based_score
import json

EXTRACT_SYSTEM = "You are an expert resume analyst. Output strictly valid JSON."
COMPARE_SYSTEM = "You are a hiring evaluator. Use the rubric to score. JSON only."
NOTES_SYSTEM = (
    "You are a senior recruiter. Create concise notes and interview Qs. JSON only."
)


def llm_compare(jd_text: str, candidate_json: dict, model: str):
    """Call the LLM to compare candidate vs JD.
    Returns a dict. Never raises: on failure returns a minimal structure
    so the caller can continue the pipeline.
    """
    rubric = """
Weights:
- Hard skill match (0.45)
- Relevant experience & years (0.35)
- Soft skills/leadership/impact (0.10)
- Domain/industry fit (0.10)

Return JSON:
{"llm_score": number(0-100), "strengths": string[], "weaknesses": string[], "llm_explanation": string}
"""
    user = f"{rubric}\n\nJob description:\n{jd_text}\n\nCandidate:\n{json.dumps(candidate_json)}"
    try:
        resp = json_chat(model, COMPARE_SYSTEM, user)
        # Ensure expected keys exist with correct types
        out = {
            "llm_score": resp.get("llm_score"),
            "strengths": resp.get("strengths") or [],
            "weaknesses": resp.get("weaknesses") or [],
            "llm_explanation": resp.get("llm_explanation") or "",
        }
        # Coerce score to float if possible
        try:
            if out["llm_score"] is not None:
                out["llm_score"] = float(out["llm_score"])  # type: ignore[assignment]
        except Exception:
            out["llm_score"] = None
        return out
    except Exception as e:
        # Fallback: no crash, return empty rationale and let rule-based score drive final
        return {
            "llm_score": None,
            "strengths": [],
            "weaknesses": [],
            "llm_explanation": f"LLM compare failed: {e}",
        }


def llm_notes(jd_text: str, candidate_json: dict, model: str):
    """Ask the LLM for recruiter notes/questions.
    Never raises; returns a minimal structure on failure.
    """
    spec = """
Return JSON:
{"summary_note": string, "red_flags": string[], "questions":[{"question": string, "rationale": string}]}
"""
    user = f"{spec}\n\nJob description:\n{jd_text}\n\nCandidate:\n{json.dumps(candidate_json)}"
    try:
        resp = json_chat(model, NOTES_SYSTEM, user)
        return {
            "summary_note": resp.get("summary_note") or "",
            "red_flags": resp.get("red_flags") or [],
            "questions": resp.get("questions") or [],
        }
    except Exception as e:
        return {
            "summary_note": "LLM notes unavailable.",
            "red_flags": [],
            "questions": [],
        }


def evaluate_one(parsed_candidate: dict, jd_text: str, model: str):
    """Combine rule-based scoring with LLM results safely.

    Returns:
        rb (float): rule-based score
        llm (Optional[float]): llm score (None if unavailable)
        final (float): final blended score (falls back to rb when llm missing)
        cmp (dict): raw comparison payload
        notes (dict): raw notes payload
    """
    rb = float(rule_based_score(parsed_candidate, jd_text))
    cmp = llm_compare(jd_text, parsed_candidate, model) or {}
    notes = llm_notes(jd_text, parsed_candidate, model) or {}

    llm_val = cmp.get("llm_score")
    llm_num = None
    if isinstance(llm_val, (int, float)):
        llm_num = float(llm_val)
    # Choose final: prefer llm when present, else rb
    final = float(llm_num) if llm_num is not None else rb

    return rb, llm_num, final, cmp, notes
