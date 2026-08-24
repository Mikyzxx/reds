"""Señalización WebRTC para llamadas de voz por grupo.

Salas en memoria: group_id -> {user_id: conexión}. El cliente que entra recibe
la lista de peers presentes y crea una offer hacia cada uno (así nunca hay
glare). El servidor solo hace relay de offer/answer/ice-candidate al `target`.
"""

import asyncio
import itertools
import json
from dataclasses import dataclass, field
from datetime import datetime, timezone

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from sqlalchemy import select
from starlette.websockets import WebSocketState

from . import models
from .auth import decode_token
from .config import MAX_CALL_PARTICIPANTS
from .database import SessionLocal

router = APIRouter()

# El cliente manda "ping" cada 20s; si pasan RECV_TIMEOUT sin recibir nada la
# conexión se da por muerta y el participante se limpia de la sala. Sin esto un
# peer que pierde la red de golpe (sin close TCP) queda fantasma indefinidamente.
RECV_TIMEOUT = 45.0

# Roles que pueden moderar la llamada. El servidor comprueba el rol antes de
# reenviar cualquier orden: no basta con que el cliente esconda los botones.
MODERATOR_ROLES = ("owner", "admin")
ROLE_RANK = {"member": 0, "admin": 1, "owner": 2}
# type recibido -> type que se envía al objetivo
FORCE_ACTIONS = {
    "force-mute": "forced-mute",
    "force-cam-off": "forced-cam-off",
    "force-share-stop": "forced-share-stop",
}


# Contador monotónico de sesiones (un solo proceso, ver Dockerfile sin --workers)
_session_counter = itertools.count(1)


@dataclass
class Participant:
    ws: WebSocket
    user_id: int
    display_name: str
    initials: str
    avatar_url: str | None = None
    muted: bool = False
    cam_on: bool = False
    share_stream_id: str | None = None
    # rol en la sala, leído al conectar (owner | admin | member)
    role: str = "member"
    # epoch de sesión: distingue conexiones sucesivas del mismo usuario (p. ej.
    # tras un refresh). Los clientes lo usan para descartar señalización de una
    # sesión ya reemplazada, venga en el orden que venga.
    session: int = field(default_factory=lambda: next(_session_counter))

    def info(self) -> dict:
        return {
            "userId": self.user_id,
            "displayName": self.display_name,
            "initials": self.initials,
            "avatarUrl": self.avatar_url,
            "muted": self.muted,
            "camOn": self.cam_on,
            "shareStreamId": self.share_stream_id,
            "role": self.role,
            "session": self.session,
        }


class RoomManager:
    def __init__(self) -> None:
        self.rooms: dict[int, dict[int, Participant]] = {}

    def participant_count(self, group_id: int) -> int:
        return len(self.rooms.get(group_id, {}))

    def join(self, group_id: int, participant: Participant) -> list[Participant]:
        room = self.rooms.setdefault(group_id, {})
        existing = list(room.values())
        room[participant.user_id] = participant
        return existing

    def leave(self, group_id: int, user_id: int) -> None:
        room = self.rooms.get(group_id)
        if room is not None:
            room.pop(user_id, None)
            if not room:
                self.rooms.pop(group_id, None)

    def get(self, group_id: int, user_id: int) -> Participant | None:
        return self.rooms.get(group_id, {}).get(user_id)

    def peers(self, group_id: int, exclude: int | None = None) -> list[Participant]:
        return [
            p for uid, p in self.rooms.get(group_id, {}).items() if uid != exclude
        ]


room_manager = RoomManager()


# --- Registro de llamadas -------------------------------------------------
# Una "sesión" va desde que entra el primero hasta que se va el último. Se
# guarda para poder mostrar el historial y dejar un aviso en el chat con la
# duración; el estado vivo sigue siendo el diccionario en memoria de arriba.


def _utcnow() -> datetime:
    """UTC sin tzinfo: todas las columnas DateTime del proyecto son naive."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _open_or_join_session(group_id: int, user_id: int, live_count: int) -> datetime:
    """Abre la sesión si no había, apunta el paso de esta persona y devuelve
    el inicio de la llamada (para el cronómetro del cliente)."""
    with SessionLocal() as db:
        session = db.scalar(
            select(models.CallSession)
            .where(
                models.CallSession.group_id == group_id,
                models.CallSession.ended_at.is_(None),
            )
            .order_by(models.CallSession.id.desc())
        )
        if session is None:
            session = models.CallSession(
                group_id=group_id,
                peak_participants=live_count,
                started_at=_utcnow(),
            )
            db.add(session)
            db.flush()
        elif live_count > session.peak_participants:
            session.peak_participants = live_count
        db.add(models.CallParticipant(session_id=session.id, user_id=user_id))
        started_at = session.started_at
        db.commit()
        return started_at


def _leave_session(group_id: int, user_id: int) -> models.CallSession | None:
    """Cierra el paso de esta persona y, si la sala quedó vacía, la sesión.

    Devuelve la sesión recién terminada (para el aviso en el chat) o None.
    """
    with SessionLocal() as db:
        session = db.scalar(
            select(models.CallSession)
            .where(
                models.CallSession.group_id == group_id,
                models.CallSession.ended_at.is_(None),
            )
            .order_by(models.CallSession.id.desc())
        )
        if session is None:
            return None

        entry = db.scalar(
            select(models.CallParticipant)
            .where(
                models.CallParticipant.session_id == session.id,
                models.CallParticipant.user_id == user_id,
                models.CallParticipant.left_at.is_(None),
            )
            .order_by(models.CallParticipant.id.desc())
        )
        if entry is not None:
            entry.left_at = _utcnow()

        finished = None
        if room_manager.participant_count(group_id) == 0:
            session.ended_at = _utcnow()
            finished = session
        db.commit()
        if finished is not None:
            db.refresh(finished)
            # desligar del Session cerrado: solo se leen atributos ya cargados
            return models.CallSession(
                id=finished.id,
                group_id=finished.group_id,
                started_at=finished.started_at,
                ended_at=finished.ended_at,
                peak_participants=finished.peak_participants,
            )
        return None


def _format_duration(seconds: int) -> str:
    if seconds < 60:
        return f"{seconds} s"
    minutes, secs = divmod(seconds, 60)
    if minutes < 60:
        return f"{minutes} min" if secs < 30 else f"{minutes + 1} min"
    hours, mins = divmod(minutes, 60)
    return f"{hours} h {mins} min" if mins else f"{hours} h"


async def _announce_call_end(session: models.CallSession) -> None:
    """Deja en el chat de la sala un aviso con la duración de la llamada."""
    from .presence import broadcast_room

    duration = int((session.ended_at - session.started_at).total_seconds())
    people = session.peak_participants
    body = (
        f"Llamada terminada · {_format_duration(duration)} · "
        f"{people} participante{'' if people == 1 else 's'}"
    )
    with SessionLocal() as db:
        msg = models.ChatMessage(
            group_id=session.group_id,
            # el aviso se atribuye a la sala, no a una persona: se usa el
            # creador del grupo solo para satisfacer la FK de user_id
            user_id=db.scalar(
                select(models.Group.created_by).where(
                    models.Group.id == session.group_id
                )
            ),
            kind="system",
            body=body,
        )
        db.add(msg)
        db.commit()
        db.refresh(msg)
        payload = {
            "type": "chat-message",
            "message": {
                "id": msg.id,
                "groupId": msg.group_id,
                "userId": msg.user_id,
                "kind": "system",
                "displayName": "",
                "initials": "",
                "avatarUrl": None,
                "body": msg.body,
                "attachment": None,
                "replyTo": None,
                "editedAt": None,
                "deletedAt": None,
                "createdAt": msg.created_at.isoformat(),
            },
        }
    await broadcast_room(session.group_id, payload)


async def _publish_call_state(group_id: int) -> None:
    from .presence import notify_call_state

    await notify_call_state(
        group_id, [p.info() for p in room_manager.peers(group_id, exclude=None)]
    )


async def _send(participant: Participant, message: dict) -> None:
    if participant.ws.client_state == WebSocketState.CONNECTED:
        try:
            await participant.ws.send_text(json.dumps(message))
        except RuntimeError:
            pass


async def _broadcast(group_id: int, message: dict, exclude: int | None = None) -> None:
    for peer in room_manager.peers(group_id, exclude=exclude):
        await _send(peer, message)


@router.websocket("/ws/call/{group_id}")
async def call_ws(ws: WebSocket, group_id: int, token: str = ""):
    # Aceptamos ANTES de validar: cerrar un WebSocket sin aceptar hace que
    # Starlette rechace el handshake con un HTTP 403 y el código de cierre
    # nunca llega al navegador, que solo ve "conexión fallida". Aceptando
    # primero, el cliente sí recibe el 4401/4403/4409/4429 y puede distinguir
    # un error definitivo de un corte de red que sí conviene reintentar.
    await ws.accept()

    try:
        user_id = decode_token(token)
    except Exception:
        await ws.close(code=4401)
        return

    with SessionLocal() as db:
        user = db.get(models.User, user_id)
        is_member = (
            None
            if user is None
            else db.query(models.GroupMember)
            .filter_by(group_id=group_id, user_id=user_id)
            .first()
        )
    if user is None:
        await ws.close(code=4401)
        return
    if is_member is None:
        await ws.close(code=4403)
        return
    member_role = is_member.role

    # una sola conexión por usuario y sala
    previous = room_manager.get(group_id, user_id)
    if previous is not None:
        # Reemplazo (refresh / otra pestaña): avisar peer-left ANTES del join
        # nuevo para que los demás destruyan su RTCPeerConnection vieja. Sin
        # esto la offer del reconectado aterriza sobre una PC con DTLS ya
        # establecido y la renegociación falla. No se cierra la CallSession
        # aquí: el usuario sigue en la llamada, solo cambia de socket.
        room_manager.leave(group_id, user_id)
        await _broadcast(
            group_id,
            {"type": "peer-left", "userId": user_id, "session": previous.session},
        )
        await previous.ws.close(code=4409)
    elif room_manager.participant_count(group_id) >= MAX_CALL_PARTICIPANTS:
        # reconectar no cuenta como plaza nueva (rama de arriba), así que aquí
        # solo caen los que de verdad entran a una sala llena
        await ws.close(code=4429)
        return

    me = Participant(
        ws=ws,
        user_id=user.id,
        display_name=user.display_name,
        initials=user.initials,
        avatar_url=user.avatar_url,
        role=member_role,
    )
    existing = room_manager.join(group_id, me)

    started_at = _open_or_join_session(
        group_id, user.id, room_manager.participant_count(group_id)
    )
    await _send(
        me,
        {
            "type": "peers",
            "peers": [p.info() for p in existing],
            "elapsedSeconds": max(0, int((_utcnow() - started_at).total_seconds())),
        },
    )
    await _broadcast(group_id, {"type": "peer-joined", "peer": me.info()}, exclude=user.id)
    await _publish_call_state(group_id)

    try:
        while True:
            try:
                raw = await asyncio.wait_for(ws.receive_text(), timeout=RECV_TIMEOUT)
            except asyncio.TimeoutError:
                # peer mudo demasiado tiempo: lo tratamos como desconectado
                await ws.close(code=4408)
                break
            try:
                msg = json.loads(raw)
            except json.JSONDecodeError:
                continue

            kind = msg.get("type")
            if kind == "ping":
                await _send(me, {"type": "pong"})
            elif kind in ("offer", "answer", "ice-candidate"):
                target = room_manager.get(group_id, msg.get("target"))
                if target is not None:
                    msg["from"] = user.id
                    # sesión del emisor: el receptor descarta señales obsoletas
                    msg["session"] = me.session
                    await _send(target, msg)
            elif kind in ("mute", "unmute"):
                me.muted = kind == "mute"
                await _broadcast(
                    group_id,
                    {"type": "peer-mute", "userId": user.id, "muted": me.muted},
                    exclude=user.id,
                )
            elif kind in ("cam-on", "cam-off"):
                me.cam_on = kind == "cam-on"
                await _broadcast(
                    group_id,
                    {"type": "peer-cam", "userId": user.id, "camOn": me.cam_on},
                    exclude=user.id,
                )
            elif kind in FORCE_ACTIONS or kind == "kick":
                # Moderación: solo owner/admin, y solo sobre alguien de rango
                # menor. El objetivo aplica la orden de verdad (apaga su
                # propio track); aquí solo se valida y se reenvía.
                target = room_manager.get(group_id, msg.get("target"))
                if (
                    me.role not in MODERATOR_ROLES
                    or target is None
                    or target.user_id == user.id
                    or ROLE_RANK.get(target.role, 0) >= ROLE_RANK.get(me.role, 0)
                ):
                    await _send(me, {"type": "moderation-denied", "action": kind})
                elif kind == "kick":
                    # 4410 y no 4403: sigue siendo miembro de la sala, solo se
                    # le saca de esta llamada, así que puede volver a entrar
                    await target.ws.close(code=4410)
                else:
                    await _send(
                        target, {"type": FORCE_ACTIONS[kind], "by": user.id}
                    )
            elif kind in ("share-start", "share-stop"):
                stream_id = msg.get("streamId")
                me.share_stream_id = (
                    stream_id if kind == "share-start" and isinstance(stream_id, str) else None
                )
                await _broadcast(
                    group_id,
                    {
                        "type": "peer-share",
                        "userId": user.id,
                        "shareStreamId": me.share_stream_id,
                    },
                    exclude=user.id,
                )
    except WebSocketDisconnect:
        pass
    finally:
        # otra conexión pudo habernos reemplazado; solo salir si seguimos siendo nosotros
        if room_manager.get(group_id, user_id) is me:
            room_manager.leave(group_id, user_id)
            await _broadcast(
                group_id,
                {"type": "peer-left", "userId": user.id, "session": me.session},
                exclude=user.id,
            )
            finished = _leave_session(group_id, user.id)
            await _publish_call_state(group_id)
            if finished is not None:
                await _announce_call_end(finished)
