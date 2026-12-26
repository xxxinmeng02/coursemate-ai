FROM python:3.12-slim
WORKDIR /srv
COPY requirements.txt requirements-local.txt ./
# The free local model makes search work without any key. Pass an empty value to leave it out.
ARG LOCAL_EMBEDDINGS=1
ENV EMBEDDING_PROVIDER=${LOCAL_EMBEDDINGS:+local} FASTEMBED_CACHE_PATH=/srv/models
RUN pip install --no-cache-dir -r requirements.txt ${LOCAL_EMBEDDINGS:+-r requirements-local.txt}
COPY alembic.ini ./
COPY alembic ./alembic
COPY demo ./demo
COPY app ./app
EXPOSE 8000
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port 8000"]
