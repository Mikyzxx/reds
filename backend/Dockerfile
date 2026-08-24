# Backend NEXA (FastAPI + uvicorn)
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app

# config.py resuelve uploads/ relativo a la raíz del backend (/app/uploads);
# se crea aquí para que el volumen montado encima herede permisos correctos.
RUN mkdir -p /app/uploads/avatars /app/uploads/chat

EXPOSE 8000

# slim no trae curl: el healthcheck usa la stdlib.
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=3)"

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
