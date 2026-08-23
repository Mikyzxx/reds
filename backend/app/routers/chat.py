"""Chat de sala: historial persistente por grupo + adjuntos.

El envío es por REST (persistencia y validación); el tiempo real sale del
mismo POST por el canal de sala (`presence.py`), que no depende de estar en
la llamada — antes viajaba por el WebSocket de señalización y quien no
llamaba no recibía nada en vivo.
"""

import re
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from .. import models, schemas
from ..auth import get_current_user
from ..config import MAX_CHAT_FILE_BYTES
from ..database import get_db
from ..storage import storage
from ..presence import broadcast_room

router = APIRouter(prefix="/api/groups", tags=["chat"])

# Servido de adjuntos (sin prefijo de grupo)
files_router = APIRouter(tags=["chat"])

_FILENAME_RE = re.compile(r"^[0-9a-f]{32}(\.[A-Za-z0-9]{1,10})?$")
_EXT_RE = re.compile(r"^[A-Za-z0-9]{1,10}$")


def _require_member(db: Session, group_id: int, user: models.User) -> models.Group:
    group = db.get(models.Group, group_id)
    if group is None:
        raise HTTPException(status_code=404, detail="Grupo no encontrado")
    is_member = db.scalar(
        select(models.GroupMember).where(
            models.GroupMember.group_id == group_id,
            models.GroupMember.user_id == user.id,
        )
    )
    if is_member is None:
        raise HTTPException(status_code=403, detail="No eres miembro de este grupo")
    return group


def _reply_stub(db: Session, reply_to_id: int | None, group_id: int):
    """Cita del mensaje respondido, recortada; None si no existe o es de otra sala."""
    if reply_to_id is None:
        return None
    quoted = db.get(models.ChatMessage, reply_to_id)
    if quoted is None or quoted.group_id != group_id:
        return None
    return schemas.ChatReplyOut(
        id=quoted.id,
        user_id=quoted.user_id,
        display_name=quoted.user.display_name,
        body="" if quoted.deleted_at else quoted.body[:160],
        deleted=quoted.deleted_at is not None,
    )


def _prepare(
    db: Session, rows: list[models.ChatMessage]
) -> list[schemas.ChatMessageOut]:
    """Convierte filas en la salida REST.

    Construye objetos nuevos en vez de tocar los del ORM: los borrados salen
    sin cuerpo ni adjunto (la fila se conserva para no romper las citas), y
    mutar el modelo para eso arriesgaría que un autoflush escribiera el
    vaciado en la base de datos.
    """
    out: list[schemas.ChatMessageOut] = []
    for row in rows:
        deleted = row.deleted_at is not None
        out.append(
            schemas.ChatMessageOut(
                id=row.id,
                group_id=row.group_id,
                user_id=row.user_id,
                kind=row.kind,
                body="" if deleted else row.body,
                attachment_name=None if deleted else row.attachment_name,
                attachment_url=None if deleted else row.attachment_url,
                attachment_size=None if deleted else row.attachment_size,
                attachment_mime=None if deleted else row.attachment_mime,
                reply_to_id=row.reply_to_id,
                reply_to=_reply_stub(db, row.reply_to_id, row.group_id),
                edited_at=row.edited_at,
                deleted_at=row.deleted_at,
                created_at=row.created_at,
                user=schemas.UserOut.model_validate(row.user),
            )
        )
    return out


def _payload(msg: models.ChatMessage, user: models.User | None) -> dict:
    """Mismo shape camelCase que consume el frontend por WebSocket."""
    return {
        "id": msg.id,
        "groupId": msg.group_id,
        "userId": msg.user_id,
        "kind": msg.kind,
        "displayName": user.display_name if user else "",
        "initials": user.initials if user else "",
        "avatarUrl": user.avatar_url if user else None,
        "body": "" if msg.deleted_at else msg.body,
        "attachment": (
            {
                "name": msg.attachment_name,
                "url": msg.attachment_url,
                "size": msg.attachment_size,
                "mime": msg.attachment_mime,
            }
            if msg.attachment_url and not msg.deleted_at
            else None
        ),
        "replyToId": msg.reply_to_id,
        "editedAt": msg.edited_at.isoformat() if msg.edited_at else None,
        "deletedAt": msg.deleted_at.isoformat() if msg.deleted_at else None,
        "createdAt": msg.created_at.isoformat(),
    }


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


@router.get("/{group_id}/messages", response_model=list[schemas.ChatMessageOut])
def list_messages(
    group_id: int,
    before_id: int | None = None,
    limit: int = 50,
    current: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _require_member(db, group_id, current)
    query = (
        select(models.ChatMessage)
        .options(selectinload(models.ChatMessage.user))
        .where(models.ChatMessage.group_id == group_id)
    )
    if before_id is not None:
        query = query.where(models.ChatMessage.id < before_id)
    rows = list(
        db.scalars(
            query.order_by(models.ChatMessage.id.desc()).limit(min(max(limit, 1), 100))
        ).all()
    )
    rows.reverse()
    return _prepare(db, rows)


@router.post(
    "/{group_id}/messages",
    response_model=schemas.ChatMessageOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_message(
    group_id: int,
    body: schemas.ChatMessageIn,
    current: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    # async por el broadcast; las llamadas sync a BD bloquean el loop unos ms
    # por mensaje, aceptable a esta escala.
    _require_member(db, group_id, current)

    text = body.body.strip()
    attachment = body.attachment
    if not text and attachment is None:
        raise HTTPException(status_code=422, detail="Mensaje vacío")
    if attachment is not None:
        filename = attachment.url.removeprefix("/api/files/")
        if (
            not attachment.url.startswith("/api/files/")
            or not _FILENAME_RE.match(filename)
            or not storage.exists("chat", filename)
        ):
            raise HTTPException(status_code=422, detail="Adjunto inválido")

    # responder a un mensaje de otra sala (o inexistente) no tiene sentido
    reply_to_id = body.reply_to_id
    if reply_to_id is not None:
        quoted = db.get(models.ChatMessage, reply_to_id)
        if quoted is None or quoted.group_id != group_id:
            raise HTTPException(status_code=422, detail="Mensaje citado no válido")

    msg = models.ChatMessage(
        group_id=group_id,
        user_id=current.id,
        body=text,
        reply_to_id=reply_to_id,
        attachment_name=attachment.name if attachment else None,
        attachment_url=attachment.url if attachment else None,
        attachment_size=attachment.size if attachment else None,
        attachment_mime=attachment.mime if attachment else None,
    )
    db.add(msg)
    db.commit()
    db.refresh(msg)

    await broadcast_room(
        group_id,
        {"type": "chat-message", "message": _payload(msg, current)},
        exclude=current.id,
    )
    return _prepare(db, [msg])[0]


@router.patch(
    "/{group_id}/messages/{message_id}", response_model=schemas.ChatMessageOut
)
async def edit_message(
    group_id: int,
    message_id: int,
    body: schemas.ChatMessageEdit,
    current: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Editar el texto. Solo el autor, y solo si el mensaje sigue vivo."""
    _require_member(db, group_id, current)
    msg = db.get(models.ChatMessage, message_id)
    if msg is None or msg.group_id != group_id:
        raise HTTPException(status_code=404, detail="Mensaje no encontrado")
    if msg.user_id != current.id or msg.kind != "user":
        raise HTTPException(status_code=403, detail="Solo puedes editar tus mensajes")
    if msg.deleted_at is not None:
        raise HTTPException(status_code=409, detail="El mensaje está eliminado")

    text = body.body.strip()
    if not text:
        raise HTTPException(status_code=422, detail="Mensaje vacío")

    msg.body = text
    msg.edited_at = _now()
    db.commit()
    db.refresh(msg)

    await broadcast_room(
        group_id,
        {"type": "chat-updated", "message": _payload(msg, current)},
        exclude=current.id,
    )
    return _prepare(db, [msg])[0]


@router.delete(
    "/{group_id}/messages/{message_id}", response_model=schemas.ChatMessageOut
)
async def delete_message(
    group_id: int,
    message_id: int,
    current: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Borrado lógico: el autor, o quien modera la sala.

    La fila se conserva para que las citas de otros mensajes no queden rotas;
    el cuerpo y el adjunto dejan de servirse (ver `_payload`).
    """
    _require_member(db, group_id, current)
    msg = db.get(models.ChatMessage, message_id)
    if msg is None or msg.group_id != group_id:
        raise HTTPException(status_code=404, detail="Mensaje no encontrado")

    if msg.user_id != current.id:
        membership = db.scalar(
            select(models.GroupMember).where(
                models.GroupMember.group_id == group_id,
                models.GroupMember.user_id == current.id,
            )
        )
        if membership is None or membership.role not in ("owner", "admin"):
            raise HTTPException(
                status_code=403, detail="Solo puedes borrar tus mensajes"
            )

    if msg.deleted_at is None:
        msg.deleted_at = _now()
        db.commit()
        db.refresh(msg)

    await broadcast_room(
        group_id,
        {"type": "chat-deleted", "message": _payload(msg, msg.user)},
        exclude=current.id,
    )
    return _prepare(db, [msg])[0]


@router.post("/{group_id}/attachments", response_model=schemas.ChatUploadOut)
def upload_attachment(
    group_id: int,
    file: UploadFile = File(...),
    current: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _require_member(db, group_id, current)

    data = file.file.read(MAX_CHAT_FILE_BYTES + 1)
    if len(data) > MAX_CHAT_FILE_BYTES:
        raise HTTPException(status_code=413, detail="El archivo supera 1GB")
    if not data:
        raise HTTPException(status_code=400, detail="Archivo vacío")

    original = (file.filename or "archivo").strip()[:255]
    ext = original.rsplit(".", 1)[-1] if "." in original else ""
    suffix = f".{ext.lower()}" if _EXT_RE.match(ext) else ""

    # Nombre uuid no adivinable; si nadie referencia el adjunto en un mensaje
    # queda huérfano en disco (limitación aceptada).
    filename = f"{uuid.uuid4().hex}{suffix}"
    storage.save("chat", filename, data, file.content_type or "application/octet-stream")

    return schemas.ChatUploadOut(
        name=original,
        url=f"/api/files/{filename}",
        size=len(data),
        mime=file.content_type or "application/octet-stream",
    )


@files_router.get("/api/files/{filename}")
def get_file(filename: str, name: str | None = None):
    # Content-Disposition: attachment evita servir HTML/SVG subido inline en
    # el origen de la app (XSS almacenado); las <img> de miniaturas lo ignoran.
    # `name` fija el nombre de descarga (el atributo `download` de un <a> se
    # ignora cross-origin, así que el nombre tiene que venir del servidor).
    if not _FILENAME_RE.match(filename):
        raise HTTPException(status_code=404, detail="No encontrado")
    if not storage.exists("chat", filename):
        raise HTTPException(status_code=404, detail="No encontrado")
    download_name = re.sub(r"[\\/\r\n\"';]", "_", name).strip()[:255] if name else filename
    return storage.response(
        "chat",
        filename,
        download_name=download_name or filename,
        disposition="attachment",
    )
