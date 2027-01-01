FROM python:3.13-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app.py .
COPY templates templates
RUN useradd -u 1000 cat && mkdir -p /data/sounds && chown -R cat /data/sounds
USER cat
# One worker, because sign-ins are kept in memory
CMD ["gunicorn", "--workers=1", "--threads=4", "--bind=0.0.0.0:8000", "--worker-tmp-dir=/dev/shm", "app:app"]
