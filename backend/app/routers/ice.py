"""Servidores ICE para las llamadas.

Las credenciales TURN se generan al vuelo con el esquema REST de coturn
(`use-auth-secret`): el usuario es `<expira>:<user_id>` y la contraseña el
HMAC-SHA1 del usuario con el secreto compartido, en base64. Así el secreto nunca
sale del servidor y las credenciales caducan solas — no hay que dar de alta
usuarios en coturn ni revocarlos.
"""

import base64
import hashlib
import hmac
import time

from fastapi import APIRouter, Depends

from .. import models
from ..auth import get_current_user
from ..config import STUN_URLS, TURN_SECRET, TURN_TTL_SECONDS, TURN_URLS

router = APIRouter(prefix="/api", tags=["ice"])


def _turn_credentials(user_id: int) -> tuple[str, str, int]:
    """(username, credential, ttl) con el formato REST de coturn."""
    ttl = TURN_TTL_SECONDS
    username = f"{int(time.time()) + ttl}:{user_id}"
    digest = hmac.new(
        TURN_SECRET.encode(), username.encode(), hashlib.sha1
    ).digest()
    return username, base64.b64encode(digest).decode(), ttl


@router.get("/ice-servers")
def ice_servers(current: models.User = Depends(get_current_user)) -> dict:
    servers: list[dict] = []
    if STUN_URLS:
        servers.append({"urls": STUN_URLS})

    ttl = TURN_TTL_SECONDS
    if TURN_URLS and TURN_SECRET:
        username, credential, ttl = _turn_credentials(current.id)
        servers.append(
            {"urls": TURN_URLS, "username": username, "credential": credential}
        )

    # `ttl` permite al cliente cachear la respuesta hasta que caduque
    return {"iceServers": servers, "ttl": ttl}
