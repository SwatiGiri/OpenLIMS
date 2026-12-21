FROM python:3.12-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt \
    && useradd --create-home openlims
COPY --chown=openlims:openlims . .
RUN install -d -m 700 -o openlims -g openlims /app/keys
USER openlims

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0"]
