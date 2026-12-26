FROM python:3.12-slim
WORKDIR /srv
COPY requirements.txt requirements-local.txt ./
# Pass --build-arg LOCAL_EMBEDDINGS=1 to include the free offline model runtime.
ARG LOCAL_EMBEDDINGS=
RUN pip install --no-cache-dir -r requirements.txt ${LOCAL_EMBEDDINGS:+-r requirements-local.txt}
COPY alembic.ini ./
COPY alembic ./alembic
COPY demo ./demo
COPY app ./app
EXPOSE 8000
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port 8000"]
