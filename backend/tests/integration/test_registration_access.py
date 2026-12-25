"""Tests verifying registration API endpoints respond correctly."""

from __future__ import annotations

from httpx import AsyncClient


async def test_drugs_authenticated(auth_client: AsyncClient) -> None:
    """GET /api/v1/registration/drugs returns 200 with authentication."""
    response = await auth_client.get("/api/v1/registration/drugs")
    assert response.status_code == 200


async def test_drugs_anonymous(anonymous_client: AsyncClient) -> None:
    """GET /api/v1/registration/drugs returns 401 without authentication."""
    response = await anonymous_client.get("/api/v1/registration/drugs")
    assert response.status_code == 401
