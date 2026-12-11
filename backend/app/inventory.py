import os
from datetime import date, datetime
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert

from .auth import CurrentUser, LabOperator
from .db import Database
from .models import Instrument, ReagentLot
from .schemas import (
    CalibrationDates,
    InstrumentCreate,
    InstrumentView,
    InventoryType,
    ReagentLotCreate,
    ReagentLotView,
)

router = APIRouter(prefix="/api", tags=["inventory"])
LAB_TIMEZONE = ZoneInfo(os.getenv("OPENLIMS_LAB_TIMEZONE", "UTC"))
TypeFilter = Annotated[InventoryType | None, Query()]


def lab_today() -> date:
    return datetime.now(LAB_TIMEZONE).date()


def matches_type(column, inventory_type: str):
    return func.lower(column) == func.lower(inventory_type)


def reagent_view(lot: ReagentLot, today: date) -> ReagentLotView:
    return ReagentLotView(
        id=lot.id,
        name=lot.name,
        reagent_type=lot.reagent_type,
        lot_number=lot.lot_number,
        expires_on=lot.expires_on,
        active=lot.expires_on >= today,
    )


def instrument_view(instrument: Instrument, today: date) -> InstrumentView:
    return InstrumentView(
        id=instrument.id,
        instrument_id=instrument.instrument_id,
        instrument_type=instrument.instrument_type,
        calibrated_on=instrument.calibrated_on,
        calibration_expires_on=instrument.calibration_expires_on,
        active=instrument.calibration_expires_on >= today,
    )


@router.get("/reagents")
def list_reagents(
    session: Database,
    _user: CurrentUser,
    reagent_type: TypeFilter = None,
    active_only: bool = False,
) -> list[ReagentLotView]:
    today = lab_today()
    query = select(ReagentLot).order_by(
        ReagentLot.name, ReagentLot.expires_on, ReagentLot.lot_number
    )
    if reagent_type is not None:
        query = query.where(matches_type(ReagentLot.reagent_type, reagent_type))
    if active_only:
        query = query.where(ReagentLot.expires_on >= today)
    return [reagent_view(lot, today) for lot in session.scalars(query)]


@router.post("/reagents", status_code=201)
def register_reagent(
    body: ReagentLotCreate, session: Database, _actor: LabOperator
) -> ReagentLotView:
    lot = session.scalar(
        insert(ReagentLot)
        .values(**body.model_dump())
        .on_conflict_do_nothing(index_elements=[ReagentLot.lot_number])
        .returning(ReagentLot)
    )
    if lot is None:
        raise HTTPException(409, "This reagent lot number is already registered.")
    result = reagent_view(lot, lab_today())
    session.commit()
    return result


def validate_calibration(body: CalibrationDates, today: date) -> None:
    if body.calibrated_on > today:
        raise HTTPException(422, "The calibration date cannot be in the future.")
    if body.calibration_expires_on < body.calibrated_on:
        raise HTTPException(
            422, "Calibration must be valid through its calibration date."
        )


@router.get("/instruments")
def list_instruments(
    session: Database,
    _user: CurrentUser,
    instrument_type: TypeFilter = None,
    active_only: bool = False,
) -> list[InstrumentView]:
    today = lab_today()
    query = select(Instrument).order_by(
        Instrument.instrument_type, Instrument.instrument_id
    )
    if instrument_type is not None:
        query = query.where(matches_type(Instrument.instrument_type, instrument_type))
    if active_only:
        query = query.where(Instrument.calibration_expires_on >= today)
    return [instrument_view(instrument, today) for instrument in session.scalars(query)]


@router.post("/instruments", status_code=201)
def register_instrument(
    body: InstrumentCreate, session: Database, _actor: LabOperator
) -> InstrumentView:
    today = lab_today()
    validate_calibration(body, today)
    instrument = session.scalar(
        insert(Instrument)
        .values(**body.model_dump())
        .on_conflict_do_nothing(index_elements=[Instrument.instrument_id])
        .returning(Instrument)
    )
    if instrument is None:
        raise HTTPException(409, "This instrument ID is already registered.")
    result = instrument_view(instrument, today)
    session.commit()
    return result


@router.patch("/instruments/{record_id}/calibration")
def update_calibration(
    record_id: int, body: CalibrationDates, session: Database, _actor: LabOperator
) -> InstrumentView:
    today = lab_today()
    validate_calibration(body, today)
    instrument = session.scalar(
        update(Instrument)
        .where(Instrument.id == record_id)
        .values(**body.model_dump())
        .returning(Instrument)
    )
    if instrument is None:
        raise HTTPException(404, "Instrument not found.")
    result = instrument_view(instrument, today)
    session.commit()
    return result
