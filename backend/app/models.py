from datetime import date, datetime
from enum import StrEnum

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    String,
    UniqueConstraint,
    func,
    true,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    pass


class UserRole(StrEnum):
    LAB_USER = "lab_user"
    ADMIN = "admin"
    MANAGER = "manager"


class LabUser(Base):
    __tablename__ = "lab_users"
    __table_args__ = (
        CheckConstraint("role IN ('lab_user', 'admin', 'manager')", name="valid_user_role"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    email: Mapped[str] = mapped_column(String(254), unique=True)
    role: Mapped[str] = mapped_column(
        String(16), server_default=UserRole.LAB_USER.value
    )
    password_hash: Mapped[str | None] = mapped_column(String(255), deferred=True)


class AuthSession(Base):
    __tablename__ = "auth_sessions"

    token_digest: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("lab_users.id", ondelete="CASCADE"), index=True
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


class ReagentLot(Base):
    __tablename__ = "reagent_lots"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    reagent_type: Mapped[str] = mapped_column(String(100))
    lot_number: Mapped[str] = mapped_column(String(80), unique=True)
    expires_on: Mapped[date] = mapped_column(Date)


class Instrument(Base):
    __tablename__ = "instruments"
    __table_args__ = (
        CheckConstraint(
            "calibration_expires_on >= calibrated_on", name="valid_calibration_dates"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    instrument_id: Mapped[str] = mapped_column(String(80), unique=True)
    instrument_type: Mapped[str] = mapped_column(String(100))
    calibrated_on: Mapped[date] = mapped_column(Date)
    calibration_expires_on: Mapped[date] = mapped_column(Date)


class Workflow(Base):
    __tablename__ = "workflows"
    __table_args__ = (UniqueConstraint("code", "version"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(60))
    version: Mapped[int]
    name: Mapped[str] = mapped_column(String(100))
    description: Mapped[str] = mapped_column(String(300))
    initial_step: Mapped[str] = mapped_column(String(50))
    active: Mapped[bool] = mapped_column(server_default=true())
    statechart: Mapped[dict] = mapped_column(JSONB)
    step_details: Mapped[dict] = mapped_column("steps", JSONB)

    @property
    def steps(self) -> dict:
        return {
            step_id: {
                **details,
                "next": [
                    move["target"]
                    for move in self.statechart["states"][step_id].get(
                        "transitions", []
                    )
                ],
            }
            for step_id, details in self.step_details.items()
        }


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
    reagent_lot_id: Mapped[int | None] = mapped_column(ForeignKey("reagent_lots.id"))
    instrument_id: Mapped[int | None] = mapped_column(ForeignKey("instruments.id"))
    instrument_calibrated_on: Mapped[date | None] = mapped_column(Date)
    instrument_calibration_expires_on: Mapped[date | None] = mapped_column(Date)

    actor: Mapped[LabUser] = relationship(lazy="joined")
    reagent_lot: Mapped[ReagentLot | None] = relationship(lazy="joined")
    instrument: Mapped[Instrument | None] = relationship(lazy="joined")


class Batch(Base):
    __tablename__ = "batches"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100), unique=True)
    workflow_id: Mapped[int] = mapped_column(ForeignKey("workflows.id"))
    step: Mapped[str] = mapped_column(String(50))
    created_by_id: Mapped[int] = mapped_column(ForeignKey("lab_users.id"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    created_by: Mapped[LabUser] = relationship(lazy="joined")
    members: Mapped[list["BatchMember"]] = relationship(order_by="BatchMember.sample_id")


class BatchMember(Base):
    __tablename__ = "batch_members"

    batch_id: Mapped[int] = mapped_column(ForeignKey("batches.id"), primary_key=True)
    sample_id: Mapped[int] = mapped_column(ForeignKey("samples.id"), primary_key=True)
