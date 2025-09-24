from fastapi import Depends, HTTPException
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session
import jwt
import uuid

from ..db import get_db
from ..config import settings
from ..models import User

# HTTP Bearer scheme for Authorization: Bearer <token>
bearer_scheme = HTTPBearer(auto_error=False)


def get_current_user(
    creds: HTTPAuthorizationCredentials = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    """
    Dependency to fetch the currently authenticated user using a JWT bearer token.
    - Expects Authorization: Bearer <token>
    - Decodes token with HS256 and SECRET_KEY
    - Loads the User from the DB and verifies is_active
    Raises 401 on missing/invalid token or inactive user.
    """
    if not creds:
        raise HTTPException(401, "Missing Authorization header")

    token = creds.credentials
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=["HS256"])
        uid = uuid.UUID(payload.get("sub"))
    except Exception:
        raise HTTPException(401, "Invalid or expired token")

    user = db.query(User).filter(User.id == uid).first()
    if not user or not user.is_active:
        raise HTTPException(401, "User not active or not found")

    return user
