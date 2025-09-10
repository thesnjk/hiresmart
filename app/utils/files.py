import os, uuid
from fastapi import UploadFile


def safe_save_upload(upload: UploadFile, base_dir: str, subdir: str) -> str:
    os.makedirs(os.path.join(base_dir, subdir), exist_ok=True)
    ext = os.path.splitext(upload.filename)[1].lower()
    fname = f"{uuid.uuid4()}{ext}"
    dest = os.path.join(base_dir, subdir, fname)
    with open(dest, "wb") as f:
        f.write(upload.file.read())
    return dest
