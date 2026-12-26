import os

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.llm import LLMError, LLMNotConfiguredError
from app.routers.courses import router as courses_router
from app.routers.documents import router as documents_router
from app.routers.admin import router as admin_router
from app.routers.learning import router as learning_router

app = FastAPI(title="CourseMate AI API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000", "http://127.0.0.1:3000",
        *filter(None, os.getenv("EXTRA_CORS_ORIGINS", "").split(",")),
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(courses_router)
app.include_router(documents_router)
app.include_router(learning_router)
app.include_router(admin_router)


@app.exception_handler(LLMNotConfiguredError)
async def llm_not_configured(request: Request, exc: LLMNotConfiguredError) -> JSONResponse:
    return JSONResponse({"detail": str(exc)}, status_code=409)


@app.exception_handler(LLMError)
async def llm_failed(request: Request, exc: LLMError) -> JSONResponse:
    return JSONResponse({"detail": str(exc)}, status_code=502)


@app.get("/")
async def root() -> dict[str, str]:
    return {"message": "CourseMate AI API"}


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}
