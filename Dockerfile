FROM python:3.13-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY opengarage ./
COPY garage ./garage
COPY vehicles ./vehicles
COPY scripts ./scripts
COPY web ./web
RUN useradd --uid 10001 --create-home app && mkdir /data && chown app /data
USER app
# 0.0.0.0 is refused at start unless a sign-in is configured (OPENGARAGE_USERNAME, _PASSWORD_HASH, _SECRET).
ENV OPENGARAGE_DATA=/data OPENGARAGE_HOST=0.0.0.0 OPENGARAGE_PORT=3190 PYTHONUNBUFFERED=1
VOLUME /data
EXPOSE 3190
HEALTHCHECK --interval=30s --timeout=5s CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:3190/auth/me', timeout=4)"]
CMD ["python", "opengarage", "serve"]
