import re
import secrets
import unicodedata

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from .. import models, schemas
from ..auth import get_current_user
from ..database import get_db
from ..signaling import room_manager

router = APIRouter(prefix="/api/groups", tags=["groups"])


def slugify(name: str) -> str:
    normalized = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    slug = re.sub(r"[^a-z0-9]+", "-", normalized.lower()).strip("-")
    return slug or "grupo"


# Jerarquía de roles dentro de una sala. El "owner" es único por grupo.
ROLE_OWNER = "owner"
ROLE_ADMIN = "admin"
ROLE_MEMBER = "member"
ROLE_RANK = {ROLE_MEMBER: 0, ROLE_ADMIN: 1, ROLE_OWNER: 2}
MODERATOR_ROLES = (ROLE_OWNER, ROLE_ADMIN)


def _new_invite_code() -> str:
    """Código corto y no adivinable para el enlace de invitación."""
    return secrets.token_urlsafe(8)[:12]


def to_group_out(group: models.Group, current_user_id: int) -> schemas.GroupOut:
    mine = next((m for m in group.members if m.user_id == current_user_id), None)
    my_role = mine.role if mine is not None else None
    return schemas.GroupOut(
        id=group.id,
        name=group.name,
        slug=group.slug,
        description=group.description,
        created_by=group.created_by,
        created_at=group.created_at,
        members=[
            schemas.GroupMemberOut(
                **schemas.UserOut.model_validate(m.user).model_dump(), role=m.role
            )
            for m in group.members
        ],
        is_member=mine is not None,
        active_call_count=room_manager.participant_count(group.id),
        is_private=group.is_private,
        is_locked=group.is_locked,
        my_role=my_role,
        # el código es la llave de entrada: solo lo ven quienes pueden invitar
        invite_code=group.invite_code if my_role in MODERATOR_ROLES else None,
    )


def _membership(db: Session, group_id: int, user_id: int) -> models.GroupMember | None:
    return db.scalar(
        select(models.GroupMember).where(
            models.GroupMember.group_id == group_id,
            models.GroupMember.user_id == user_id,
        )
    )


def _require_role(
    db: Session, group_id: int, user_id: int, allowed: tuple[str, ...]
) -> models.GroupMember:
    """Membresía de `user_id` en la sala, exigiendo uno de los roles dados."""
    member = _membership(db, group_id, user_id)
    if member is None:
        raise HTTPException(status_code=403, detail="No eres miembro de esta sala")
    if member.role not in allowed:
        raise HTTPException(
            status_code=403, detail="No tienes permisos para hacer esto en la sala"
        )
    return member


@router.get("", response_model=list[schemas.GroupOut])
def list_groups(
    db: Session = Depends(get_db),
    current: models.User = Depends(get_current_user),
):
    groups = db.scalars(
        select(models.Group)
        .options(selectinload(models.Group.members).selectinload(models.GroupMember.user))
        .order_by(models.Group.created_at)
    ).all()
    # una sala privada no existe para quien no está dentro: ni se lista
    visible = [
        g
        for g in groups
        if not g.is_private or any(m.user_id == current.id for m in g.members)
    ]
    return [to_group_out(g, current.id) for g in visible]


@router.post("", response_model=schemas.GroupOut, status_code=status.HTTP_201_CREATED)
def create_group(
    body: schemas.GroupIn,
    db: Session = Depends(get_db),
    current: models.User = Depends(get_current_user),
):
    name = body.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="El nombre es obligatorio")

    base_slug = slugify(name)
    slug = base_slug
    n = 2
    while db.scalar(select(models.Group).where(models.Group.slug == slug)) is not None:
        slug = f"{base_slug}-{n}"
        n += 1

    group = models.Group(
        name=name,
        slug=slug,
        description=body.description.strip(),
        created_by=current.id,
        invite_code=_new_invite_code(),
    )
    db.add(group)
    db.flush()
    db.add(
        models.GroupMember(group_id=group.id, user_id=current.id, role=ROLE_OWNER)
    )
    db.commit()
    db.refresh(group)
    return to_group_out(group, current.id)


def _get_group(db: Session, group_id: int) -> models.Group:
    group = db.get(models.Group, group_id)
    if group is None:
        raise HTTPException(status_code=404, detail="Grupo no encontrado")
    return group


@router.post("/{group_id}/join", response_model=schemas.GroupOut)
def join_group(
    group_id: int,
    db: Session = Depends(get_db),
    current: models.User = Depends(get_current_user),
):
    group = _get_group(db, group_id)
    if _membership(db, group_id, current.id) is None:
        if group.is_private:
            raise HTTPException(
                status_code=403,
                detail="Esta sala es privada: necesitas un enlace de invitación",
            )
        if group.is_locked:
            raise HTTPException(status_code=403, detail="Esta sala está cerrada")
        db.add(models.GroupMember(group_id=group_id, user_id=current.id))
        db.commit()
    db.refresh(group)
    return to_group_out(group, current.id)


@router.post("/join-by-code", response_model=schemas.GroupOut)
def join_by_code(
    body: schemas.JoinByCodeIn,
    db: Session = Depends(get_db),
    current: models.User = Depends(get_current_user),
):
    """Entrar con el código del enlace de invitación (también en salas privadas)."""
    group = db.scalar(
        select(models.Group).where(models.Group.invite_code == body.code.strip())
    )
    if group is None:
        raise HTTPException(status_code=404, detail="Enlace de invitación no válido")
    if _membership(db, group.id, current.id) is None:
        if group.is_locked:
            raise HTTPException(status_code=403, detail="Esta sala está cerrada")
        db.add(models.GroupMember(group_id=group.id, user_id=current.id))
        db.commit()
    db.refresh(group)
    return to_group_out(group, current.id)


@router.post("/{group_id}/leave", response_model=schemas.GroupOut)
def leave_group(
    group_id: int,
    db: Session = Depends(get_db),
    current: models.User = Depends(get_current_user),
):
    group = _get_group(db, group_id)
    membership = db.scalar(
        select(models.GroupMember).where(
            models.GroupMember.group_id == group_id,
            models.GroupMember.user_id == current.id,
        )
    )
    if membership is not None:
        if membership.role == ROLE_OWNER and len(group.members) > 1:
            raise HTTPException(
                status_code=409,
                detail="Transfiere la propiedad de la sala antes de salir",
            )
        db.delete(membership)
        db.commit()
    db.refresh(group)
    return to_group_out(group, current.id)


@router.delete("/{group_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_group(
    group_id: int,
    db: Session = Depends(get_db),
    current: models.User = Depends(get_current_user),
):
    group = _get_group(db, group_id)
    _require_role(db, group_id, current.id, (ROLE_OWNER,))
    db.delete(group)
    db.commit()


# --- Gestión de miembros -------------------------------------------------


async def _disconnect_from_call(group_id: int, user_id: int) -> None:
    """Saca a un usuario de la llamada en curso, si está en ella.

    Sin esto, expulsar a alguien lo quita de la sala en la base de datos pero
    su WebSocket sigue abierto y seguiría viendo y oyendo la llamada.
    """
    participant = room_manager.get(group_id, user_id)
    if participant is not None:
        await participant.ws.close(code=4403)


@router.patch("/{group_id}/members/{user_id}", response_model=schemas.GroupOut)
async def set_member_role(
    group_id: int,
    user_id: int,
    body: schemas.MemberRoleIn,
    db: Session = Depends(get_db),
    current: models.User = Depends(get_current_user),
):
    """Nombrar o retirar administradores. Solo el owner."""
    group = _get_group(db, group_id)
    _require_role(db, group_id, current.id, (ROLE_OWNER,))

    if body.role not in (ROLE_ADMIN, ROLE_MEMBER):
        raise HTTPException(status_code=422, detail="Rol no válido")
    if user_id == current.id:
        raise HTTPException(
            status_code=409,
            detail="Para dejar de ser owner, transfiere la propiedad de la sala",
        )

    target = _membership(db, group_id, user_id)
    if target is None:
        raise HTTPException(status_code=404, detail="Esa persona no está en la sala")

    target.role = body.role
    db.commit()
    db.refresh(group)
    return to_group_out(group, current.id)


@router.delete("/{group_id}/members/{user_id}", response_model=schemas.GroupOut)
async def remove_member(
    group_id: int,
    user_id: int,
    db: Session = Depends(get_db),
    current: models.User = Depends(get_current_user),
):
    """Expulsar a alguien de la sala; también lo saca de la llamada en curso."""
    group = _get_group(db, group_id)
    me = _require_role(db, group_id, current.id, MODERATOR_ROLES)

    if user_id == current.id:
        raise HTTPException(
            status_code=409, detail="Para salir de la sala usa el botón de salir"
        )

    target = _membership(db, group_id, user_id)
    if target is None:
        raise HTTPException(status_code=404, detail="Esa persona no está en la sala")
    # solo se expulsa a quien está por debajo: un admin no toca a otro admin
    if ROLE_RANK[target.role] >= ROLE_RANK[me.role]:
        raise HTTPException(
            status_code=403, detail="No puedes expulsar a alguien de tu mismo rango"
        )

    db.delete(target)
    db.commit()
    await _disconnect_from_call(group_id, user_id)
    db.refresh(group)
    return to_group_out(group, current.id)


@router.post("/{group_id}/transfer/{user_id}", response_model=schemas.GroupOut)
def transfer_ownership(
    group_id: int,
    user_id: int,
    db: Session = Depends(get_db),
    current: models.User = Depends(get_current_user),
):
    """Ceder la propiedad de la sala; quien la cede queda como admin."""
    group = _get_group(db, group_id)
    me = _require_role(db, group_id, current.id, (ROLE_OWNER,))

    target = _membership(db, group_id, user_id)
    if target is None:
        raise HTTPException(status_code=404, detail="Esa persona no está en la sala")
    if target.user_id == current.id:
        raise HTTPException(status_code=409, detail="Ya eres el owner de la sala")

    target.role = ROLE_OWNER
    me.role = ROLE_ADMIN
    # `created_by` deja de ser la fuente de verdad del owner, pero se mantiene
    # al día para que el histórico y el listado sigan coincidiendo
    group.created_by = target.user_id
    db.commit()
    db.refresh(group)
    return to_group_out(group, current.id)


@router.patch("/{group_id}/settings", response_model=schemas.GroupOut)
def update_settings(
    group_id: int,
    body: schemas.GroupSettingsIn,
    db: Session = Depends(get_db),
    current: models.User = Depends(get_current_user),
):
    """Privacidad y bloqueo de la sala. Owner o admin."""
    group = _get_group(db, group_id)
    _require_role(db, group_id, current.id, MODERATOR_ROLES)

    if body.is_private is not None:
        group.is_private = body.is_private
    if body.is_locked is not None:
        group.is_locked = body.is_locked
    # una sala privada sin código sería inaccesible para invitar
    if group.is_private and not group.invite_code:
        group.invite_code = _new_invite_code()
    db.commit()
    db.refresh(group)
    return to_group_out(group, current.id)


@router.post("/{group_id}/invite-code", response_model=schemas.GroupOut)
def regenerate_invite_code(
    group_id: int,
    db: Session = Depends(get_db),
    current: models.User = Depends(get_current_user),
):
    """Rota el código: invalida los enlaces de invitación repartidos antes."""
    group = _get_group(db, group_id)
    _require_role(db, group_id, current.id, MODERATOR_ROLES)
    group.invite_code = _new_invite_code()
    db.commit()
    db.refresh(group)
    return to_group_out(group, current.id)
