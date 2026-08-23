"""Canal de sala y canal de usuario, independientes de la llamada.

Hasta ahora el tiempo real del chat viajaba por el WebSocket de señalización
(`signaling.py`), de modo que quien no estaba en la llamada no recibía nada en
vivo. Aquí viven dos canales ligeros que no requieren llamada activa:

- `WS /ws/room/{group_id}` — chat, "escribiendo…", quién está mirando la sala y
  quién está en la llamada.
- `WS /ws/user` — avisos que interesan estés donde estés: que se ha iniciado
  una llamada en cualquiera de tus salas. Sustituye al sondeo REST cada 10s.

Igual que en `signaling.py`, el estado vive en memoria del proceso: con más de
un worker haría falta un backplane (Redis pub/sub).
"""

import asyncio
import json
from dataclasses import dataclass, field

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from sqlalchemy import select
from starlette.websockets import WebSocketState

from . import models
from .auth import decode_token
from .database import SessionLocal

router = APIRouter()

# mismo latido que la señalización
RECV_TIMEOUT = 45.0


@dataclass
class Client:
    ws: WebSocket
    user_id: int
    display_name: str
    initials: str
    avatar_url: str | None = None

    def info(self) -> dict:
        return {
            "userId": self.user_id,
            "displayName": self.display_name,
            "initials": self.initials,
            "avatarUrl": self.avatar_url,
        }


@dataclass
class _Registry:
    """Conjuntos de conexiones por clave (id de sala o de usuario).

    A diferencia de las salas de llamada, aquí una misma persona puede tener
    varias conexiones a la vez (dos pestañas abiertas), así que se guarda una
    lista y no una única conexión por usuario.
    """

    conns: dict[int, list[Client]] = field(default_factory=dict)

    def add(self, key: int, client: Client) -> None:
        self.conns.setdefault(key, []).append(client)

    def remove(self, key: int, client: Client) -> None:
        bucket = self.conns.get(key)
        if bucket is None:
            return
        if client in bucket:
            bucket.remove(client)
        if not bucket:
            self.conns.pop(key, None)

    def get(self, key: int) -> list[Client]:
        return list(self.conns.get(key, []))

    def user_ids(self, key: int) -> list[int]:
        # una persona con dos pestañas aparece una sola vez
        return sorted({c.user_id for c in self.conns.get(key, [])})


rooms = _Registry()  # group_id -> quienes miran la sala
users = _Registry()  # user_id  -> conexiones globales de esa persona


async def _send(client: Client, message: dict) -> None:
    if client.ws.client_state == WebSocketState.CONNECTED:
        try:
            await client.ws.send_text(json.dumps(message))
        except RuntimeError:
            pass


async def broadcast_room(
    group_id: int, message: dict, exclude: int | None = None
) -> None:
    """Difunde a quienes tienen la sala abierta (estén o no en la llamada)."""
    for client in rooms.get(group_id):
        if exclude is not None and client.user_id == exclude:
            continue
        await _send(client, message)


async def broadcast_users(user_ids: list[int], message: dict) -> None:
    """Difunde por el canal global a las personas indicadas."""
    for user_id in user_ids:
        for client in users.get(user_id):
            await _send(client, message)


def _group_member_ids(group_id: int) -> list[int]:
    with SessionLocal() as db:
        return list(
            db.scalars(
                select(models.GroupMember.user_id).where(
                    models.GroupMember.group_id == group_id
                )
            ).all()
        )


async def notify_call_state(group_id: int, participants: list[dict]) -> None:
    """Avisa del estado de la llamada de una sala.

    Lo llama `signaling.py` cada vez que alguien entra o sale. Va por los dos
    canales: al de sala para pintar quién está dentro, y al global de cada
    miembro para que se entere aunque esté en otra sección de la app.
    """
    payload = {
        "type": "call-participants",
        "groupId": group_id,
        "participants": participants,
        "count": len(participants),
    }
    await broadcast_room(group_id, payload)
    await broadcast_users(_group_member_ids(group_id), payload)


async def _authenticate(ws: WebSocket, token: str) -> models.User | None:
    """Acepta y devuelve el usuario, o cierra con el código adecuado.

    Se acepta antes de validar por el mismo motivo que en `signaling.py`: un
    cierre previo al accept llega al navegador como HTTP 403 sin código.
    """
    await ws.accept()
    try:
        user_id = decode_token(token)
    except Exception:
        await ws.close(code=4401)
        return None
    with SessionLocal() as db:
        user = db.get(models.User, user_id)
    if user is None:
        await ws.close(code=4401)
        return None
    return user


@router.websocket("/ws/room/{group_id}")
async def room_ws(ws: WebSocket, group_id: int, token: str = ""):
    user = await _authenticate(ws, token)
    if user is None:
        return

    with SessionLocal() as db:
        is_member = db.scalar(
            select(models.GroupMember).where(
                models.GroupMember.group_id == group_id,
                models.GroupMember.user_id == user.id,
            )
        )
    if is_member is None:
        await ws.close(code=4403)
        return

    me = Client(
        ws=ws,
        user_id=user.id,
        display_name=user.display_name,
        initials=user.initials,
        avatar_url=user.avatar_url,
    )
    rooms.add(group_id, me)

    # import local: signaling importa este módulo, y al revés sería circular
    from .signaling import room_manager

    await _send(
        me,
        {
            "type": "room-state",
            "groupId": group_id,
            "watching": rooms.user_ids(group_id),
            "participants": [
                p.info() for p in room_manager.peers(group_id, exclude=None)
            ],
        },
    )
    await broadcast_room(
        group_id,
        {"type": "watching", "watching": rooms.user_ids(group_id)},
        exclude=user.id,
    )

    try:
        while True:
            try:
                raw = await asyncio.wait_for(ws.receive_text(), timeout=RECV_TIMEOUT)
            except asyncio.TimeoutError:
                await ws.close(code=4408)
                break
            try:
                msg = json.loads(raw)
            except json.JSONDecodeError:
                continue

            kind = msg.get("type")
            if kind == "ping":
                await _send(me, {"type": "pong"})
            elif kind == "typing":
                # el propio emisor no necesita verse escribiendo
                await broadcast_room(
                    group_id,
                    {
                        "type": "typing",
                        "userId": user.id,
                        "displayName": user.display_name,
                    },
                    exclude=user.id,
                )
    except WebSocketDisconnect:
        pass
    finally:
        rooms.remove(group_id, me)
        await broadcast_room(
            group_id, {"type": "watching", "watching": rooms.user_ids(group_id)}
        )


@router.websocket("/ws/user")
async def user_ws(ws: WebSocket, token: str = ""):
    """Canal global: avisos de llamada en cualquiera de mis salas."""
    user = await _authenticate(ws, token)
    if user is None:
        return

    me = Client(
        ws=ws,
        user_id=user.id,
        display_name=user.display_name,
        initials=user.initials,
        avatar_url=user.avatar_url,
    )
    users.add(user.id, me)

    from .signaling import room_manager

    # estado inicial: llamadas ya en curso en mis salas, para no esperar al
    # próximo evento (si no, una llamada empezada antes de conectar no se ve)
    with SessionLocal() as db:
        my_groups = list(
            db.scalars(
                select(models.GroupMember.group_id).where(
                    models.GroupMember.user_id == user.id
                )
            ).all()
        )
    await _send(
        me,
        {
            "type": "calls-state",
            "calls": {
                str(gid): room_manager.participant_count(gid)
                for gid in my_groups
                if room_manager.participant_count(gid) > 0
            },
        },
    )

    try:
        while True:
            try:
                raw = await asyncio.wait_for(ws.receive_text(), timeout=RECV_TIMEOUT)
            except asyncio.TimeoutError:
                await ws.close(code=4408)
                break
            try:
                msg = json.loads(raw)
            except json.JSONDecodeError:
                continue
            if msg.get("type") == "ping":
                await _send(me, {"type": "pong"})
    except WebSocketDisconnect:
        pass
    finally:
        users.remove(user.id, me)
