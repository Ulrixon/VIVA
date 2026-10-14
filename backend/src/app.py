from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from exam_documents import router as exam_documents_router

app = FastAPI(title="VIVA API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["https://viva-dev.pages.dev", "http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["POST"],
    allow_headers=["Authorization", "Content-Type", "X-Filename"],
    allow_credentials=False,
)
app.include_router(exam_documents_router)


@app.get("/health")
def health(request: Request):
    # Worker bindings live in the ASGI scope; they are absent in local tests.
    env = request.scope.get("env")
    version = getattr(env, "BUILD_VERSION", None) or "dev"
    return {"status": "ok", "version": version}
