FROM python:3.12-slim AS build

WORKDIR /app
COPY requirements.txt ./
RUN python -m venv /opt/analytics && /opt/analytics/bin/pip install --no-cache-dir -r requirements.txt

FROM python:3.12-slim AS runtime
WORKDIR /app
COPY --from=build /opt/analytics /opt/analytics
COPY app ./app
COPY task_activity ./task_activity
ENV PATH="/opt/analytics/bin:$PATH" PYTHONDONTWRITEBYTECODE=1
USER 10001:10001

EXPOSE 8000
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
