from fastapi import FastAPI, HTTPException
from sqlalchemy import text

from app.db.session import engine


app = FastAPI()


@app.get("/health")
def health_check():
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))

        return {"status": "ok"}

    except Exception:
        raise HTTPException(
            status_code=503,
            detail="Database unavailable",
        )