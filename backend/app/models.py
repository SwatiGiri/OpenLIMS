from datetime import date, datetime

from sqlalchemy import Date, DateTime, ForeignKey, String, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    pass


class LabUser(Base):
    __tablename__ = "lab_users"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    email: Mapped[str] = mapped_column(String(254), unique=True)


class Workflow(Base):
    __tablename__ = "workflows"
    __table_args__ = (UniqueConstraint("code", "version"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(60))
    version: Mapped[int]
    name: Mapped[str] = mapped_column(String(100))
    description: Mapped[str] = mapped_column(String(300))
    initial_step: Mapped[str] = mapped_column(String(50))
    steps: Mapped[dict] = mapped_column(JSONB)


class Sample(Base):
    __tablename__ = "samples"

    id: Mapped[int] = mapped_column(primary_key=True)
    accession: Mapped[str] = mapped_column(String(40), unique=True)
    sample_type: Mapped[str] = mapped_column(String(30))
    container_type: Mapped[str] = mapped_column(String(30))
    received_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    expires_on: Mapped[date | None] = mapped_column(Date)
    received_by_id: Mapped[int] = mapped_column(ForeignKey("lab_users.id"))

    received_by: Mapped[LabUser] = relationship(lazy="joined")
    run: Mapped["WorkflowRun | None"] = relationship(back_populates="sample")


class WorkflowRun(Base):
    __tablename__ = "workflow_runs"

    id: Mapped[int] = mapped_column(primary_key=True)
    sample_id: Mapped[int] = mapped_column(ForeignKey("samples.id"), unique=True)
    workflow_id: Mapped[int] = mapped_column(ForeignKey("workflows.id"))
    current_step: Mapped[str] = mapped_column(String(50))
    revision: Mapped[int]

    sample: Mapped[Sample] = relationship(back_populates="run")
    workflow: Mapped[Workflow] = relationship(lazy="joined")
    events: Mapped[list["WorkflowEvent"]] = relationship(
        order_by="WorkflowEvent.revision"
    )


class WorkflowEvent(Base):
    __tablename__ = "workflow_events"
    __table_args__ = (UniqueConstraint("run_id", "revision"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    run_id: Mapped[int] = mapped_column(ForeignKey("workflow_runs.id"))
    revision: Mapped[int]
    from_step: Mapped[str | None] = mapped_column(String(50))
    to_step: Mapped[str] = mapped_column(String(50))
    actor_id: Mapped[int] = mapped_column(ForeignKey("lab_users.id"))
    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    note: Mapped[str | None] = mapped_column(String(500))
    volume_ul: Mapped[float | None]
    concentration_ng_ul: Mapped[float | None]

    actor: Mapped[LabUser] = relationship(lazy="joined")
