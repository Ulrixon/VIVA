from fastapi import HTTPException, Request
from httpx import AsyncClient, HTTPError


async def review(request: Request, actor_id: str, **args) -> dict:
    env = request.scope.get("env")
    url, key = getattr(env, "SUPABASE_URL", None), getattr(env, "SUPABASE_SECRET_KEY", None)
    unavailable = HTTPException(503, "Summary review unavailable")
    if not url or not key:
        raise unavailable
    try:
        async with AsyncClient(timeout=10) as client:
            response = await client.post(f"{url.rstrip('/')}/rest/v1/rpc/viva_summary_review",
                headers={"apikey": key}, json={"p_actor_id": actor_id, **args})
        data = response.json()
    except (HTTPError, ValueError):
        raise unavailable from None
    if response.status_code == 200 and isinstance(data, dict) and data.get("submission_id") == args["p_submission_id"]:
        return data
    if response.status_code in (401, 403, 404, 409, 422) and isinstance(data, dict) and data.get("code") == f"PT{response.status_code}":
        raise HTTPException(response.status_code, "Summary review refused. Reload to check the saved comment.")
    raise unavailable
