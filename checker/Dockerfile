FROM python:3.13-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 PLAYWRIGHT_BROWSERS_PATH=/browsers HOME=/tmp
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
# libatomic1 is for the Node that Playwright brings along
RUN apt-get update && apt-get install -y --no-install-recommends libatomic1 \
    && playwright install --with-deps --only-shell chromium && rm -rf /var/lib/apt/lists/*
COPY ismis_monitor.py checker.py screenshot.py ./
RUN useradd -u 1000 cat && mkdir -p /data/status /data/audit && chown -R cat /data
USER cat
CMD ["python", "checker.py"]
