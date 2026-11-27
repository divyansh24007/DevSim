"""In-memory sliding-window quota limiter keyed per user and bucket."""

import threading
import time
from collections import defaultdict, deque

from fastapi import Depends, HTTPException, status

from src.backend.core.config import get_settings
from src.backend.core.security import get_current_user
from src.backend.db.models import User


class SlidingWindowLimiter:
    """Thread-safe 60-second sliding-window request limiter."""

    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, key: str, limit_per_min: int) -> None:
        now = time.monotonic()
        cutoff = now - 60.0
        with self._lock:
            q = self._hits[key]
            while q and q[0] < cutoff:
                q.popleft()
            if len(q) >= limit_per_min:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=f"Rate limit exceeded ({limit_per_min}/min). Retry shortly.",
                )
            q.append(now)

    def reset(self) -> None:
        """Clear hit counters (used in automated tests)."""
        with self._lock:
            self._hits.clear()


rate_limiter = SlidingWindowLimiter()


def enforce_rate_limit(bucket: str):
    """Dependency factory enforcing per-user per-bucket request caps."""

    def _dep(user: User = Depends(get_current_user)) -> User:
        limit = get_settings().rate_limit_per_min
        rate_limiter.check(f"{bucket}:{user.id}", limit)
        return user

    return _dep
