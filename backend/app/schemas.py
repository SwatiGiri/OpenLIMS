from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

SampleType = Literal["blood", "tissue", "plasma", "other"]
ContainerType = Literal["tube", "96-well-plate", "other"]
Status = Literal["unassigned", "in-progress", "completed", "failed"]
Accession = Annotated[str, StringConstraints(pattern=r"^[A-Z0-9][A-Z0-9-]{0,39}$")]
Measurement = Annotated[float, Field(ge=0, allow_inf_nan=False)]
InventoryType = Annotated[
    str, StringConstraints(strip_whitespace=True, max_length=100, pattern=r"^[^\x00]+$")
]
InventoryIdentifier = Annotated[
    str, StringConstraints(max_length=80, pattern=r"^[^\x00]+$")
]


def normalize_identifier(value):
    return value.strip().upper() if isinstance(value, str) else value


class ReagentLotReference(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    name: InventoryType
    reagent_type: InventoryType
    lot_number: InventoryIdentifier
    expires_on: date


class ReagentLotCreate(ReagentLotReference):
    _normalize = field_validator("lot_number", mode="before")(normalize_identifier)


class ReagentLotView(ReagentLotReference):
    id: int
    active: bool


class InstrumentReference(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    instrument_id: InventoryIdentifier
    instrument_type: InventoryType


class CalibrationDates(BaseModel):
    calibrated_on: date
    calibration_expires_on: date


class InstrumentCreate(InstrumentReference, CalibrationDates):
    _normalize = field_validator("instrument_id", mode="before")(normalize_identifier)


class InstrumentView(InstrumentReference, CalibrationDates):
    id: int
    active: bool


class SampleCreate(BaseModel):
    accession: Accession
    sample_type: SampleType
    container_type: ContainerType
    expires_on: date | None = None

    @field_validator("accession", mode="before")
    @classmethod
    def normalize_accession(cls, value):
        return normalize_identifier(value)


class WorkflowAssignment(BaseModel):
    workflow_id: int


class Transition(BaseModel):
    revision: Annotated[int, Field(ge=1)]
    to_step: Annotated[str, Field(min_length=1, max_length=50)]
    note: (
        Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None
    ) = None
    volume_ul: Measurement | None = None
    concentration_ng_ul: Measurement | None = None
    reagent_lot_id: Annotated[int, Field(gt=0)] | None = None
    instrument_id: Annotated[int, Field(gt=0)] | None = None


class UserView(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    name: str


class StepRequirements(BaseModel):
    protocol: InventoryType | None = None
    success_step: Annotated[str, Field(min_length=1, max_length=50)] | None = None
    exception_step: Annotated[str, Field(min_length=1, max_length=50)] | None = None

    def validate_routing(self, allowed: set[str]) -> None:
        if self.protocol and not self.instrument_type:
            raise ValueError("Specify an instrument type for the protocol.")
        targets = [
            target for target in (self.success_step, self.exception_step) if target
        ]
        if targets and (
            not self.protocol
            or len(set(targets)) != len(targets)
            or not set(targets) <= allowed
        ):
            raise ValueError(
                "Automated routing requires a protocol and distinct non-terminal next steps."
            )

    reagent_type: InventoryType | None = None
    instrument_type: InventoryType | None = None


class WorkflowRequirements(BaseModel):
    steps: Annotated[dict[str, StepRequirements], Field(min_length=1)]


class StepView(StepRequirements):
    label: str
    status: Literal["in-progress", "completed", "failed"]
    next: list[str]


class WorkflowView(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    code: str
    name: str
    description: str
    version: int
    active: bool
    initial_step: str
    steps: dict[str, StepView]


class SampleView(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    accession: str
    sample_type: SampleType
    container_type: ContainerType
    received_at: datetime
    completed_at: datetime | None = None
    expires_on: date | None
    status: Status
    current_step_label: str | None
    workflow_id: int | None
    current_step: str | None


class EventView(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    from_step: str | None
    to_step: str
    actor: UserView
    occurred_at: datetime
    note: str | None
    volume_ul: float | None
    concentration_ng_ul: float | None
    reagent_lot_id: int | None
    instrument_id: int | None
    reagent_lot: ReagentLotReference | None
    instrument: InstrumentReference | None
    instrument_calibrated_on: date | None
    instrument_calibration_expires_on: date | None


class RunView(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    workflow: WorkflowView
    current_step: str
    revision: int
    events: list[EventView]


class SampleDetail(SampleView):
    received_by: UserView
    run: RunView | None


class BatchCreate(BaseModel):
    name: Annotated[
        str,
        StringConstraints(strip_whitespace=True, max_length=100, pattern=r"^[^\x00]+$"),
    ]
    workflow_id: int = Field(gt=0)
    step: str = Field(min_length=1, max_length=50)
    sample_ids: list[Annotated[int, Field(gt=0)]] = Field(min_length=2)

    @field_validator("sample_ids")
    @classmethod
    def distinct_samples(cls, ids: list[int]) -> list[int]:
        if len(set(ids)) != len(ids):
            raise ValueError("Select distinct samples.")
        return ids


class BatchView(BatchCreate):
    id: int
    created_at: datetime
    created_by: str
