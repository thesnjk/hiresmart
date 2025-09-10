from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import OAuth2PasswordRequestForm
from pydantic import BaseModel, EmailStr
from sqlalchemy.orm import Session
from passlib.context import CryptContext
import jwt
import uuid

from ..db import get_db
from ..models import User
from ..config import settings

router = APIRouter(prefix="/auth", tags=["auth"])

pwd = CryptContext(schemes=["bcrypt"], deprecated="auto")


class RegisterBody(BaseModel):
    email: EmailStr
    password: str


def create_token(sub: str) -> str:
    exp = datetime.now(timezone.utc) + timedelta(
        minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES
    )
    return jwt.encode({"sub": sub, "exp": exp}, settings.SECRET_KEY, algorithm="HS256")


@router.post("/register")
def register(body: RegisterBody, db: Session = Depends(get_db)):
    # Enforce uniqueness
    existing = db.query(User).filter(User.email == body.email).first()
    if existing:
        raise HTTPException(400, "Email already registered")

    user = User(email=body.email, password_hash=pwd.hash(body.password))
    db.add(user)
    db.commit()
    db.refresh(user)

    token = create_token(str(user.id))
    return {"access_token": token, "token_type": "bearer"}


@router.post("/login")
def login(form: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    # OAuth2PasswordRequestForm maps "username" to email by convention
    user = db.query(User).filter(User.email == form.username).first()
    if not user or not pwd.verify(form.password, user.password_hash):
        raise HTTPException(401, "Invalid credentials")
    if not user.is_active:
        raise HTTPException(401, "Inactive user")

    token = create_token(str(user.id))
    return {"access_token": token, "token_type": "bearer"}


@router.get("/me")
def me(db: Session = Depends(get_db), form: OAuth2PasswordRequestForm = Depends(None)):
    # This endpoint is intentionally simple for Phase 1; use services.auth.get_current_user where needed
    return {"status": "ok"}
