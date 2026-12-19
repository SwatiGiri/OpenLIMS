import os

from sqlalchemy import URL


def database_url() -> str | URL:
    if "DATABASE_URL" in os.environ:
        return os.environ["DATABASE_URL"]
    return URL.create(
        "postgresql+psycopg",
        username=os.environ["DB_USER"],
        password=os.environ["DB_PASSWORD"],
        host=os.environ["DB_HOST"],
        database=os.environ["DB_NAME"],
        query={"sslmode": "require"},
    )
