from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from . import models  # noqa: F401 — registra los modelos en Base.metadata
from . import presence, signaling
from .config import AVATAR_DIR, CHAT_DIR, CORS_ORIGINS, MDNS_ENABLED, STORAGE_BACKEND
from .database import Base, SessionLocal, engine
from .discovery import start_mdns, stop_mdns
from .migrate import (
    backfill_invite_codes,
    backfill_owner_roles,
    run_light_migrations,
)
from .routers import auth, chat, github, groups, ice, tasks, users
from .seed import seed


if STORAGE_BACKEND == "local":
    AVATAR_DIR.mkdir(parents=True, exist_ok=True)
    CHAT_DIR.mkdir(parents=True, exist_ok=True)


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)
    run_light_migrations(engine)
    backfill_owner_roles(engine)
    backfill_invite_codes(engine)
    with SessionLocal() as db:
        seed(db)
    if MDNS_ENABLED:
        await start_mdns()
    yield
    await stop_mdns()


app = FastAPI(title="NEXA API", version="0.1.0", lifespan=lifespan)

# Dominio propio del despliegue (además de los orígenes configurables por env).
# "app://nexa" es el origen de la app de escritorio (Electron sirve el export
# estático desde un protocolo propio); con allow_credentials no vale el regex,
# tiene que estar listado explícitamente.
EXTRA_ORIGINS = ["https://chat.noria.dev", "app://nexa"]
ALLOWED_ORIGINS = list(dict.fromkeys(CORS_ORIGINS + EXTRA_ORIGINS))

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    # subdominios de noria.dev, túneles ngrok y previews de Vercel
    allow_origin_regex=r"https://([a-z0-9-]+\.)*noria\.dev|https://.*\.(ngrok(-free)?\.(app|dev|io)|vercel\.app)",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(github.router)
app.include_router(users.router)
app.include_router(groups.router)
app.include_router(tasks.router)
app.include_router(chat.router)
app.include_router(chat.files_router)
app.include_router(users.avatars_router)
app.include_router(ice.router)
app.include_router(signaling.router)
app.include_router(presence.router)


@app.get("/api/health")
def health():
    return {"status": "ok", "service": "nexa-api"}  
