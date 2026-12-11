# Image unique de SafeRoute : l'appli web construite + l'API FastAPI.
# docker build -t saferoute .  puis  docker run -p 8000:8000 -v saferoute-data:/data saferoute

# 1) Construction de l'appli web
FROM node:22-alpine AS frontend
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# 2) Serveur Python
FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8000 \
    SAFEROUTE_DB=/data/saferoute.db \
    FRONTEND_DIST=/srv/frontend/dist
WORKDIR /srv/backend
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/app ./app
COPY --from=frontend /src/frontend/dist /srv/frontend/dist
RUN useradd --create-home saferoute && mkdir -p /data && chown saferoute /data
USER saferoute
VOLUME ["/data"]
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s CMD python -c "import urllib.request,os; urllib.request.urlopen(f'http://127.0.0.1:{os.environ[\"PORT\"]}/api/health')"
CMD ["sh", "-c", "uvicorn app.server:app --host 0.0.0.0 --port ${PORT} --proxy-headers --forwarded-allow-ips='*'"]
