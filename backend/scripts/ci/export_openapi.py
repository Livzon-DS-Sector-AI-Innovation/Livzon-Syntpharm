#!/usr/bin/env python3
"""Export FastAPI OpenAPI spec to openapi.json"""

import json
import os
import sys
from pathlib import Path

# Add app to path
sys.path.insert(0, str(Path(__file__).parent.parent.parent))

# Set dummy values for required env vars that aren't needed for spec generation
# This allows the script to run in CI without a .env file
# Uses nested delimiter format (FEISHU__PLATFORM__*) to match pydantic-settings config
os.environ.setdefault("FEISHU__PLATFORM__APP_ID", "dummy")
os.environ.setdefault("FEISHU__PLATFORM__APP_SECRET", "dummy")
os.environ.setdefault("FRONTEND_URL", "http://frontend:3000")
os.environ.setdefault("DATABASE_URL", "postgresql+asyncpg://erp-postgres:5432/ci")
os.environ.setdefault("REDIS_URL", "redis://erp-redis:6379/0")

from app.main import app


def main():
    spec = app.openapi()
    output_path = Path(__file__).parent.parent.parent / "openapi.json"
    output_path.write_text(json.dumps(spec, indent=2))
    print(f"✓ OpenAPI spec exported to {output_path}")


if __name__ == "__main__":
    main()
