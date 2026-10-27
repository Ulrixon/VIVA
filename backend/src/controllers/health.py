from fastapi import APIRouter, Request

router = APIRouter()


@router.get("/health")
def health(request: Request):
    # Worker bindings live in the ASGI scope; they are absent in local tests.
    env = request.scope.get("env")
    version = getattr(env, "BUILD_VERSION", None) or "dev"
    return {"status": "ok", "version": version}
