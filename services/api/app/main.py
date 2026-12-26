import os

from fastapi import Depends, FastAPI, Header, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.i18n import use_language
from app.llm import InvalidLLMSettingsError, LLMError, LLMNotConfiguredError, use_request_config
from app.routers.courses import router as courses_router
from app.routers.documents import router as documents_router
from app.routers.admin import router as admin_router
from app.routers.learning import router as learning_router


async def request_language(accept_language: str | None = Header(default=None)) -> None:
    """Must stay async, for the same reason as request_llm."""
    use_language(accept_language)


async def request_llm(
    x_llm_provider: str | None = Header(default=None), x_llm_model: str | None = Header(default=None),
    x_llm_key: str | None = Header(default=None),
) -> None:
    """Must stay async: a sync dependency runs in a thread and would lose the setting."""
    use_request_config(x_llm_provider, x_llm_model, x_llm_key)


app = FastAPI(title="CourseMate AI API", dependencies=[Depends(request_language), Depends(request_llm)])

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


@app.exception_handler(InvalidLLMSettingsError)
async def llm_settings_invalid(request: Request, exc: InvalidLLMSettingsError) -> JSONResponse:
    return JSONResponse({"detail": str(exc)}, status_code=400)


@app.exception_handler(LLMError)
async def llm_failed(request: Request, exc: LLMError) -> JSONResponse:
    return JSONResponse({"detail": str(exc)}, status_code=502)


@app.get("/")
async def root() -> dict[str, str]:
    return {"message": "CourseMate AI API"}


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}
