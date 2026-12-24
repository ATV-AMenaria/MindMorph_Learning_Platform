"""SlowAPI rate limiter instance, key resolvers, FastAPI router-aware middleware, and 429 handler."""
import os
from fastapi import Request
from fastapi.responses import JSONResponse, Response
from slowapi import Limiter
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware, _should_exempt, sync_check_limits
from slowapi.util import get_remote_address
from starlette.middleware.base import RequestResponseEndpoint
from starlette.routing import Match

RATELIMIT_ENABLED = os.getenv("RATELIMIT_ENABLED", "true").lower() in ("true", "1", "yes")
RATELIMIT_HEADERS_ENABLED = os.getenv("RATELIMIT_HEADERS_ENABLED", "true").lower() in ("true", "1", "yes")
RATELIMIT_STORAGE_URL = os.getenv("RATELIMIT_STORAGE_URL", "memory://")
DEFAULT_RATELIMIT = os.getenv("RATELIMIT_DEFAULT", "100/minute")


def get_user_or_ip_key(request: Request) -> str:
    """Return user_id if authenticated, otherwise remote IP address."""
    user_id = getattr(request.state, "user_id", None)
    if user_id:
        return f"usr:{user_id}"
    return f"ip:{get_remote_address(request)}"


def get_session_rate_limit_key(request: Request) -> str:
    """Return composite key user_id:session_id for per-session limits."""
    user_id = getattr(request.state, "user_id", None) or get_remote_address(request)
    session_id = request.path_params.get("session_id", "nosession")
    return f"{user_id}:{session_id}"


def rate_limit_exceeded_handler(request: Request, exc: RateLimitExceeded) -> Response:
    """Return a consistent 429 JSON error with standard rate-limit and Retry-After headers."""
    response = JSONResponse(
        {
            "detail": f"Rate limit exceeded ({exc.detail}). Please try again shortly.",
            "error": f"Rate limit exceeded: {exc.detail}",
        },
        status_code=429,
    )
    limiter_obj = getattr(request.app.state, "limiter", limiter)
    view_limit = getattr(request.state, "view_rate_limit", None)
    response = limiter_obj._inject_headers(response, view_limit)
    retry_after = response.headers.get("Retry-After")
    try:
        if retry_after is None or int(retry_after) < 1:
            response.headers["Retry-After"] = "1"
    except ValueError:
        pass
    return response


limiter = Limiter(
    key_func=get_user_or_ip_key,
    default_limits=[DEFAULT_RATELIMIT] if DEFAULT_RATELIMIT else [],
    storage_uri=RATELIMIT_STORAGE_URL,
    headers_enabled=RATELIMIT_HEADERS_ENABLED,
    enabled=RATELIMIT_ENABLED,
)


def _find_route_handler(routes, scope):
    """Resolve endpoint callable across both flat Starlette routes and FastAPI _IncludedRouter wrappers."""
    for route in routes:
        if hasattr(route, "effective_route_contexts"):
            for ctx in route.effective_route_contexts():
                match, _ = ctx.matches(scope)
                if match == Match.FULL:
                    endpoint = getattr(ctx, "endpoint", None) or getattr(
                        getattr(ctx, "original_route", None), "endpoint", None
                    )
                    if endpoint is not None:
                        return endpoint
        else:
            match, _ = route.matches(scope)
            if match == Match.FULL and hasattr(route, "endpoint"):
                return route.endpoint
    return None


class MindMorphSlowAPIMiddleware(SlowAPIMiddleware):
    """SlowAPIMiddleware that also resolves endpoints inside FastAPI _IncludedRouter."""

    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        app = request.app
        limiter_obj: Limiter = app.state.limiter

        if not limiter_obj.enabled:
            return await call_next(request)

        handler = _find_route_handler(app.routes, request.scope)
        if _should_exempt(limiter_obj, handler):
            return await call_next(request)

        error_response, should_inject_headers = sync_check_limits(
            limiter_obj, request, handler, app
        )
        if error_response is not None:
            return error_response

        response = await call_next(request)
        if should_inject_headers:
            response = limiter_obj._inject_headers(
                response, getattr(request.state, "view_rate_limit", None)
            )
        return response

