FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY alembic.ini .
COPY migrations migrations
COPY bradys_scraper bradys_scraper
RUN useradd --create-home app
USER app
ENV PYTHONUNBUFFERED=1

