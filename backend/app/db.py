from collections.abc import Iterator
from typing import Annotated

from fastapi import Depends
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from .database_url import database_url

engine = create_engine(database_url(), pool_pre_ping=True, hide_parameters=True)


def database_session() -> Iterator[Session]:
    with Session(engine) as session:
        yield session


Database = Annotated[Session, Depends(database_session)]
