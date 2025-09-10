import json
from openai import OpenAI
from ..config import settings

client = OpenAI(api_key=settings.OPENAI_API_KEY)


def json_chat(model: str, system: str, user: str) -> dict:
    """Call OpenAI and return parsed JSON.

    - Adds a network timeout so requests don't hang forever.
    - Strips accidental Markdown fences (```json ... ```).
    - Raises a clear RuntimeError if the model doesn't return valid JSON.
    """
    resp = client.chat.completions.create(
        model=model,
        temperature=0.2,
        messages=[
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ],
        timeout=30,
    )

    content = (resp.choices[0].message.content or "").strip()

    # If the model wrapped JSON in markdown fences, unwrap them
    if content.startswith("```"):
        # remove starting/ending backticks and optional language hint
        stripped = content.strip("`")
        # if it started with ```json, drop that label
        if "\n" in stripped:
            first, rest = stripped.split("\n", 1)
            # heuristic: first token like 'json' or '{'
            if first.strip().lower() in {"json", "jsonc"}:
                content = rest.strip()
            else:
                content = stripped.strip()
        else:
            content = stripped.strip()

    try:
        return json.loads(content)
    except Exception as e:
        # Provide a concise preview of the bad content to help debugging
        preview = content[:300].replace("\n", " ")
        raise RuntimeError(f"OpenAI returned non-JSON: {preview}... ({e})")
