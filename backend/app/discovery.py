# Anuncio mDNS/Bonjour del backend en la red local.
#
# Publica el servicio `_nexa._tcp.local.` con el puerto del servidor para que
# la app de escritorio (desktop/main.js, "Buscar en mi red") lo descubra sin
# teclear la URL. Se usa la API asíncrona de zeroconf porque se llama desde el
# lifespan de FastAPI (la síncrona bloquea el event loop → EventLoopBlocked).
# Todo es de mejor esfuerzo: si el paquete no está instalado o la red no
# permite multicast (PaaS, contenedores), el backend arranca igual y solo
# queda un warning en el log.
import logging
import socket

from .config import MDNS_PORT

logger = logging.getLogger("nexa.discovery")

_aiozc = None
_service_info = None


def _local_ip() -> str | None:
    """IP LAN de esta máquina: el destino del connect() no recibe tráfico,
    solo obliga al SO a elegir la interfaz de salida."""
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("8.8.8.8", 80))
            return s.getsockname()[0]
    except OSError:
        return None


async def start_mdns() -> None:
    global _aiozc, _service_info
    try:
        from zeroconf import ServiceInfo
        from zeroconf.asyncio import AsyncZeroconf
    except ImportError:
        logger.warning("zeroconf no instalado; sin anuncio mDNS")
        return

    ip = _local_ip()
    if not ip:
        logger.warning("sin IP local; sin anuncio mDNS")
        return

    hostname = socket.gethostname().split(".")[0]
    try:
        _service_info = ServiceInfo(
            "_nexa._tcp.local.",
            f"NEXA ({hostname})._nexa._tcp.local.",
            addresses=[socket.inet_aton(ip)],
            port=MDNS_PORT,
            properties={"service": "nexa-api"},
        )
        _aiozc = AsyncZeroconf()
        await _aiozc.async_register_service(_service_info)
        logger.info("anunciado por mDNS como NEXA (%s) en %s:%s", hostname, ip, MDNS_PORT)
    except Exception as e:  # mejor esfuerzo: nunca tumbar el arranque
        logger.warning("no se pudo anunciar por mDNS: %s", e)
        _aiozc = None
        _service_info = None


async def stop_mdns() -> None:
    global _aiozc, _service_info
    if _aiozc is None:
        return
    try:
        if _service_info is not None:
            await _aiozc.async_unregister_service(_service_info)
        await _aiozc.async_close()
    except Exception:
        pass
    _aiozc = None
    _service_info = None
