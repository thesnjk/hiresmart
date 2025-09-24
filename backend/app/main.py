from fastapi import FastAPI, Request, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from .routers import jobs, resumes, analyze, export, auth, billing, stripe_webhook
import logging, time
import stripe
import os

app = FastAPI(title="HireSmart API", version="0.1.0")

stripe.api_key = os.getenv("STRIPE_SECRET_KEY")


@app.middleware("http")
async def timing_middleware(request, call_next):
    start = time.time()
    try:
        response = await call_next(request)
        return response
    finally:
        logging.info(
            {
                "path": str(request.url.path),
                "method": request.method,
                "duration_ms": int((time.time() - start) * 1000),
            }
        )


# Configure CORS: credentials + wildcard is invalid, so list explicit origins.
# You can override with a comma-separated list via FRONTEND_ORIGINS env var.
frontend_origins = os.getenv("FRONTEND_ORIGINS")
if frontend_origins:
    allowed_origins = [o.strip() for o in frontend_origins.split(",") if o.strip()]
else:
    # sensible defaults for local dev + production
    allowed_origins = [
        # local dev
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        # production frontend (Vercel)
        "https://hiresmartapp.com",
        "https://www.hiresmartapp.com",
        # fallback to the default Vercel domain for this project
        "https://hiresmart-frontend.vercel.app",
    ]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)


app.include_router(jobs.router)
app.include_router(resumes.router)
app.include_router(analyze.router)
app.include_router(export.router)
app.include_router(auth.router)
app.include_router(billing.router)
app.include_router(stripe_webhook.router)


@app.get("/health")
def health():
    return {"status": "ok"}
