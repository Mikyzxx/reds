"""Migraciones ligeras al arrancar.

`Base.metadata.create_all` crea las tablas que faltan pero nunca añade columnas
a una tabla que ya existe. Como el proyecto no usa Alembic, aquí se completan a
mano las columnas nuevas; la sintaxis usada es válida en MySQL y PostgreSQL.
"""

import secrets

from sqlalchemy import Engine, inspect, text

# tabla -> [(columna, tipo SQL)]
# El SQL debe valer en MySQL y PostgreSQL: por eso los booleanos usan FALSE
# (literal válido en ambos) y no 0, que PostgreSQL rechaza para BOOLEAN, y las
# fechas-hora usan el marcador {DATETIME}, que se resuelve por dialecto (MySQL
# no entiende TIMESTAMP igual que PostgreSQL, y PostgreSQL no tiene DATETIME).
NEW_COLUMNS: dict[str, list[tuple[str, str]]] = {
    "tasks": [("start_date", "DATE"), ("end_date", "DATE")],
    "group_members": [("role", "VARCHAR(16) NOT NULL DEFAULT 'member'")],
    "chat_messages": [
        ("kind", "VARCHAR(8) NOT NULL DEFAULT 'user'"),
        ("reply_to_id", "INTEGER"),
        ("edited_at", "{DATETIME} NULL"),
        ("deleted_at", "{DATETIME} NULL"),
    ],
    "groups_": [
        ("is_private", "BOOLEAN NOT NULL DEFAULT FALSE"),
        ("is_locked", "BOOLEAN NOT NULL DEFAULT FALSE"),
        ("invite_code", "VARCHAR(16)"),
    ],
}


# tipo equivalente a DateTime de SQLAlchemy en cada motor
_DATETIME_SQL = {"postgresql": "TIMESTAMP", "mysql": "DATETIME", "sqlite": "DATETIME"}


def run_light_migrations(engine: Engine) -> None:
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    datetime_sql = _DATETIME_SQL.get(engine.dialect.name, "TIMESTAMP")

    for table, columns in NEW_COLUMNS.items():
        if table not in tables:
            continue  # la acaba de crear create_all, ya viene completa
        existing = {c["name"] for c in inspector.get_columns(table)}
        missing = [(name, sql) for name, sql in columns if name not in existing]
        if not missing:
            continue
        with engine.begin() as conn:
            for name, sql_type in missing:
                sql_type = sql_type.format(DATETIME=datetime_sql)
                conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {name} {sql_type}"))
                print(f"[migrate] {table}.{name} añadida")


def backfill_owner_roles(engine: Engine) -> None:
    """Marca como "owner" a quien creó cada grupo.

    `run_light_migrations` solo sabe añadir columnas, así que el valor inicial
    de `role` para los grupos que ya existían se pone aquí. Es idempotente: en
    arranques posteriores no encuentra filas que actualizar.
    """
    with engine.begin() as conn:
        result = conn.execute(
            text(
                """
                UPDATE group_members
                   SET role = 'owner'
                 WHERE role <> 'owner'
                   AND user_id = (
                        SELECT g.created_by FROM groups_ g
                         WHERE g.id = group_members.group_id
                   )
                """
            )
        )
        if result.rowcount:
            print(f"[migrate] {result.rowcount} miembro(s) marcados como owner")


def backfill_invite_codes(engine: Engine) -> None:
    """Da código de invitación a los grupos creados antes de que existieran.

    Uno por grupo y en Python porque deben ser distintos entre sí; un UPDATE
    masivo pondría el mismo valor en todas las filas y rompería el índice único.
    """
    with engine.begin() as conn:
        ids = [
            row[0]
            for row in conn.execute(
                text("SELECT id FROM groups_ WHERE invite_code IS NULL")
            )
        ]
        for group_id in ids:
            conn.execute(
                text("UPDATE groups_ SET invite_code = :code WHERE id = :id"),
                {"code": secrets.token_urlsafe(8)[:12], "id": group_id},
            )
        if ids:
            print(f"[migrate] código de invitación generado para {len(ids)} grupo(s)")
