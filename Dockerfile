FROM node:24-bookworm-slim AS ui
WORKDIR /ui
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ .
RUN npm run build

FROM python:3.15-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && useradd --uid 10001 --create-home desk && mkdir data && chown desk data
COPY backend backend
COPY alembic.ini .
COPY --from=ui /ui/dist frontend/dist
USER desk
CMD ["python","-m","uvicorn","backend.api:app","--host","0.0.0.0","--no-proxy-headers","--timeout-graceful-shutdown","30"]
