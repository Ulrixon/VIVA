from fastapi import FastAPI, Request

app = FastAPI(title="VIVA API")


@app.get("/health")
def health(request: Request):
    # Worker bindings live in the ASGI scope; they are absent in local tests.
    env = request.scope.get("env")
    version = getattr(env, "BUILD_VERSION", None) or "dev"
    return {"status": "ok", "version": version}
