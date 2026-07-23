from fastapi import Depends, FastAPI
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.routers import admin, auth, events, policies

app = FastAPI(title="Attendance Platform API", version="0.1.0")

app.include_router(auth.router)
app.include_router(admin.router)
app.include_router(policies.router)
app.include_router(events.router)


@app.get("/health")
async def health(session: AsyncSession = Depends(get_session)):
    try:
        await session.execute(text("SELECT 1"))
    except Exception:
        return JSONResponse({"status": "degraded", "db": "down"}, status_code=503)
    return {"status": "ok", "db": "up"}
