from datetime import date, datetime

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    String,
    UniqueConstraint,
    false,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    username: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    display_name: Mapped[str] = mapped_column(String(128))
    initials: Mapped[str] = mapped_column(String(4))
    password_hash: Mapped[str] = mapped_column(String(255))
    avatar_url: Mapped[str | None] = mapped_column(String(255), nullable=True, default=None)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    memberships: Mapped[list["GroupMember"]] = relationship(back_populates="user")
    github_account: Mapped["GitHubAccount | None"] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )


class GitHubAccount(Base):
    __tablename__ = "github_accounts"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), unique=True, index=True
    )
    encrypted_token: Mapped[str] = mapped_column(String(512))
    github_login: Mapped[str] = mapped_column(String(128))
    github_avatar_url: Mapped[str | None] = mapped_column(String(255), nullable=True, default=None)
    scopes: Mapped[str] = mapped_column(String(128), default="")
    connected_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    user: Mapped[User] = relationship(back_populates="github_account")


class Group(Base):
    __tablename__ = "groups_"  # "groups" es palabra reservada en MySQL 8

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(128))
    slug: Mapped[str] = mapped_column(String(160), unique=True, index=True)
    description: Mapped[str] = mapped_column(String(255), default="")
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    # privada: no aparece en el listado a quien no es miembro, y solo se entra
    # con el código de invitación. bloqueada: nadie nuevo puede unirse.
    is_private: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default=false(), nullable=False
    )
    is_locked: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default=false(), nullable=False
    )
    # código corto regenerable por los administradores de la sala
    invite_code: Mapped[str | None] = mapped_column(
        String(16), unique=True, index=True, nullable=True, default=None
    )
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    members: Mapped[list["GroupMember"]] = relationship(
        back_populates="group", cascade="all, delete-orphan"
    )
    tasks: Mapped[list["Task"]] = relationship(
        back_populates="group", cascade="all, delete-orphan"
    )
    chat_messages: Mapped[list["ChatMessage"]] = relationship(
        back_populates="group", cascade="all, delete-orphan"
    )


class GroupMember(Base):
    __tablename__ = "group_members"
    __table_args__ = (UniqueConstraint("group_id", "user_id", name="uq_group_user"),)

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    group_id: Mapped[int] = mapped_column(ForeignKey("groups_.id", ondelete="CASCADE"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    # "owner" | "admin" | "member" (ver ROLE_* en routers/groups.py)
    role: Mapped[str] = mapped_column(
        String(16), default="member", server_default="member", nullable=False
    )
    joined_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    group: Mapped[Group] = relationship(back_populates="members")
    user: Mapped[User] = relationship(back_populates="memberships")


class Task(Base):
    """Tarjeta del planner kanban. `position` ordena dentro de su columna
    (`status`) y el router la renumera 0..n-1 en cada movimiento."""

    __tablename__ = "tasks"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    group_id: Mapped[int] = mapped_column(
        ForeignKey("groups_.id", ondelete="CASCADE"), index=True
    )
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(String(1000), default="")
    status: Mapped[str] = mapped_column(String(16), default="pendiente", index=True)
    priority: Mapped[str] = mapped_column(String(8), default="media")
    assignee_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True, default=None
    )
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    position: Mapped[int] = mapped_column(Integer, default=0)
    start_date: Mapped[date | None] = mapped_column(Date, nullable=True, default=None)
    end_date: Mapped[date | None] = mapped_column(Date, nullable=True, default=None)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, server_default=func.now(), onupdate=func.now()
    )

    group: Mapped[Group] = relationship(back_populates="tasks")
    assignee: Mapped[User | None] = relationship(foreign_keys=[assignee_id])


class ChatMessage(Base):
    """Mensaje del chat de sala; un adjunto opcional embebido por mensaje."""

    __tablename__ = "chat_messages"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    group_id: Mapped[int] = mapped_column(
        ForeignKey("groups_.id", ondelete="CASCADE"), index=True
    )
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    # "user" | "system" (avisos automáticos: llamada iniciada/terminada)
    kind: Mapped[str] = mapped_column(
        String(8), default="user", server_default="user", nullable=False
    )
    body: Mapped[str] = mapped_column(String(2000), default="")
    attachment_name: Mapped[str | None] = mapped_column(String(255), nullable=True, default=None)
    attachment_url: Mapped[str | None] = mapped_column(String(255), nullable=True, default=None)
    attachment_size: Mapped[int | None] = mapped_column(Integer, nullable=True, default=None)
    attachment_mime: Mapped[str | None] = mapped_column(String(128), nullable=True, default=None)
    # id del mensaje citado; sin ForeignKey porque run_light_migrations solo
    # sabe hacer ADD COLUMN — la integridad se valida en el router
    reply_to_id: Mapped[int | None] = mapped_column(Integer, nullable=True, default=None)
    edited_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True, default=None)
    # borrado lógico: la fila se conserva para no romper las citas
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True, default=None)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    group: Mapped[Group] = relationship(back_populates="chat_messages")
    user: Mapped[User] = relationship()


class CallSession(Base):
    """Una llamada, de cuando entra el primero hasta que se va el último."""

    __tablename__ = "call_sessions"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    group_id: Mapped[int] = mapped_column(
        ForeignKey("groups_.id", ondelete="CASCADE"), index=True
    )
    started_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    ended_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True, default=None)
    peak_participants: Mapped[int] = mapped_column(Integer, default=1)

    participants: Mapped[list["CallParticipant"]] = relationship(
        back_populates="session", cascade="all, delete-orphan"
    )


class CallParticipant(Base):
    """Paso de una persona por una llamada; puede haber varios por sesión."""

    __tablename__ = "call_participants"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    session_id: Mapped[int] = mapped_column(
        ForeignKey("call_sessions.id", ondelete="CASCADE"), index=True
    )
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    joined_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    left_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True, default=None)

    session: Mapped[CallSession] = relationship(back_populates="participants")
    user: Mapped[User] = relationship()
