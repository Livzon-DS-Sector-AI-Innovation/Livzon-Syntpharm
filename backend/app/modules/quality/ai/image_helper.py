"""Quality module image helper — converts local `/uploads/...` paths to data URIs for vision LLM."""

import base64
import mimetypes
import os
from pathlib import Path

from app.core.config import get_settings


def prepare_vision_image_urls(image_urls: list[str]) -> list[str]:
    """Normalize local `/uploads/...` paths into `data:<mime>;base64,...` URLs."""
    settings = get_settings()
    upload_root = Path(os.path.abspath(settings.UPLOAD_DIR))
    resolved: list[str] = []

    for url in image_urls:
        if url.startswith(("data:", "http://", "https://")):
            resolved.append(url)
            continue
        rel = url.removeprefix("/uploads/").lstrip("/")
        local_path = (upload_root / rel).resolve()
        if not local_path.is_file():
            # Fallback to backend/uploads relative layout used by legacy inspection uploads
            alt_root = Path(__file__).resolve().parents[4] / "uploads"
            alt_path = (alt_root / rel).resolve()
            if alt_path.is_file():
                local_path = alt_path
        if local_path.is_file():
            mime, _ = mimetypes.guess_type(str(local_path))
            mime_type = mime or "image/png"
            b64 = base64.b64encode(local_path.read_bytes()).decode("ascii")
            resolved.append(f"data:{mime_type};base64,{b64}")
        else:
            resolved.append(url)

    return resolved
