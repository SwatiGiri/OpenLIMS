from typing import Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Report(Strict):
    worklist_item_id: int = Field(gt=0)
    sample_id: str = Field(min_length=1, max_length=40)
    well: str = Field(pattern=r"^[A-H](0[1-9]|1[0-2])$")
    status: Literal["SUCCESS", "FAILED"]
    error_message: str = Field(default="", max_length=300)


class Event(Strict):
    schema_version: Literal["1.0"]
    event_id: UUID
    event_type: Literal[
        "instrument.run.started",
        "instrument.run.paused",
        "instrument.run.resumed",
        "instrument.run.completed",
        "instrument.run.aborted",
        "instrument.run.failed",
        "instrument.error",
    ]
    occurred_at: AwareDatetime
    instrument_id: str = Field(min_length=1, max_length=80)
    worklist_id: int = Field(gt=0)
    run_id: str = Field(min_length=1, max_length=80)
    protocol: str = Field(min_length=1, max_length=100)
    source_plate: str = Field(min_length=1, max_length=80)
    destination_plate: str = Field(min_length=1, max_length=80)
    operator: str = Field(default="", max_length=100)
    results: list[Report] = Field(default_factory=list, max_length=96)
    message: str = Field(default="", max_length=300)

    @model_validator(mode="after")
    def check(self):
        if self.results and self.event_type != "instrument.run.completed":
            raise ValueError("Only a final report can include results")
        return self
