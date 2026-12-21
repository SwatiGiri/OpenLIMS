"""Validate a sample sheet without storing it, then register confirmed rows together."""

from collections import Counter
from datetime import date, datetime, time
from io import BytesIO
from typing import Annotated
from zipfile import ZipFile

from fastapi import APIRouter, Body, HTTPException, Request
from openpyxl import load_workbook
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from starlette.concurrency import run_in_threadpool

from .auth import LabOperator
from .db import Database
from .integrations import events
from .models import Sample
from .schemas import SampleCreate, SampleView

router = APIRouter(prefix="/api/samples/import")
MAX_ROWS = 1000
MAX_BYTES = 2 * 1024 * 1024
HEADERS = ["sample id", "sample type", "container", "expiration date"]
MESSAGES = {
    "accession": "Use 1–40 letters, digits or hyphens, starting with a letter or digit.",
    "sample_type": "Choose Blood, Tissue, Plasma or Other.",
    "container_type": "Choose Tube, 96-well plate or Other.",
    "expires_on": "Enter an Excel date or YYYY-MM-DD.",
}


class PreviewRow(BaseModel):
    row: int
    values: list[str]
    errors: list[str]
    sample: SampleCreate | None = None


def read_cells(number, cells):
    values = [str(c.value).strip() if c.value is not None else "" for c in cells]
    values += [""] * (4 - len(values))
    expires = values[3]
    errors = []
    if any(c.data_type in ("f", "e") for c in cells):
        errors.append("Replace formulas and Excel errors with values.")
    if cells and cells[0].value is not None and not isinstance(cells[0].value, str):
        errors.append("Enter the sample ID as text to preserve all digits.")
    if expires:
        raw = cells[3].value
        if isinstance(raw, datetime) and raw.time() == time.min:
            expires = raw.date().isoformat()
    values[3] = expires
    return validate_row(number, values, errors)


def validate_row(number, values, errors):
    accession, kind, container, expires = [value.strip() for value in values]
    if expires:
        try:
            if date.fromisoformat(expires).isoformat() != expires:
                raise ValueError
        except ValueError:
            errors.append(MESSAGES["expires_on"])
            expires = None
    try:
        sample = SampleCreate(
            accession=accession,
            sample_type=kind.lower(),
            container_type=container.lower().replace("96-well plate", "96-well-plate"),
            expires_on=expires or None,
        )
    except ValidationError as exc:
        errors.extend(MESSAGES[item["loc"][0]] for item in exc.errors())
        sample = None
    return PreviewRow(row=number, values=[v[:120] for v in values], errors=errors, sample=sample)


def read_rows(sheet):
    sheet.reset_dimensions()
    rows = []
    start = None
    for number, cells in enumerate(sheet.iter_rows(), 1):
        if number > MAX_ROWS + 6:
            raise HTTPException(422, "Use up to 1,000 rows below the headers.")
        if not any(c.value is not None for c in cells):
            continue
        if start is None:
            labels = [str(c.value or "").strip().lower() for c in cells]
            if "sample id" not in labels:
                if number < 6:
                    continue
                break
            start = labels.index("sample id")
            headers = labels[start:]
            if headers[:3] != HEADERS[:3] or (len(headers) > 3 and headers[3] not in (
                "", "expiration date", "expiration date (optional)"
            )) or any(headers[4:]) or any(labels[:start]):
                raise HTTPException(422, "Use the column names and order in the Excel template.")
            continue
        if any(c.value is not None for c in (*cells[:start], *cells[start + 4:])):
            raise HTTPException(422, f"Row {number} has data outside the template columns.")
        if len(rows) >= MAX_ROWS:
            raise HTTPException(422, "Import up to 1,000 samples at a time.")
        rows.append(read_cells(number, cells[start:start + 4]))
    if start is None:
        raise HTTPException(422, "Missing sample headers. Use the Excel template.")
    if not rows:
        raise HTTPException(422, "Add at least one sample below the headers.")
    return rows


def parse_sheet(data: bytes) -> list[PreviewRow]:
    try:
        with ZipFile(BytesIO(data)) as archive:
            if len(archive.filelist) > 200 or sum(f.file_size for f in archive.filelist) > 12 * 1024**2:
                raise HTTPException(413, "Workbook is too large. Use a clean copy of the template.")
            if any(f.filename.lower().endswith("vbaproject.bin") for f in archive.filelist):
                raise HTTPException(422, "Save a macro-free .xlsx file.")
        book = load_workbook(BytesIO(data), read_only=True, keep_links=False)
        try:
            if len(book.sheetnames) != 1:
                raise HTTPException(422, "Upload a workbook with one worksheet.")
            return read_rows(book.worksheets[0])
        finally:
            book.close()
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(422, "Cannot read this file. Use an unprotected .xlsx workbook.") from exc


@router.post("/preview")
async def preview(request: Request, session: Database, actor: LabOperator) -> list[PreviewRow]:
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > MAX_BYTES:
            raise HTTPException(413, "Upload a file no larger than 2 MB.")
        data.extend(chunk)
    rows = await run_in_threadpool(parse_sheet, bytes(data))
    return check_duplicates(rows, session)


FieldText = Annotated[str, Field(max_length=120)]


@router.post("/validate")
def validate_entries(
    entries: Annotated[list[tuple[FieldText, FieldText, FieldText, FieldText]], Body(min_length=1, max_length=MAX_ROWS)],
    session: Database,
    actor: LabOperator,
) -> list[PreviewRow]:
    rows = [validate_row(i, list(values), []) for i, values in enumerate(entries, 1)]
    return check_duplicates(rows, session)


def check_duplicates(rows, session):
    counts = Counter(row.values[0].strip().upper() for row in rows if row.values[0])
    keys = [key for key in counts if "\x00" not in key]
    existing = set(session.scalars(select(Sample.accession).where(Sample.accession.in_(keys))))
    for row in rows:
        key = row.values[0].strip().upper()
        if counts[key] > 1:
            row.errors.append("Duplicate ID in this group.")
        if key in existing:
            row.errors.append("ID already registered.")
    return rows


@router.post("", status_code=201)
def register_many(
    samples: Annotated[list[SampleCreate], Body(min_length=1, max_length=MAX_ROWS)],
    session: Database,
    actor: LabOperator,
) -> list[SampleView]:
    statement = (
        insert(Sample)
        .values([dict(item.model_dump(), received_by_id=actor.id) for item in samples])
        .on_conflict_do_nothing(index_elements=[Sample.accession])
        .returning(Sample)
    )
    created = list(session.scalars(statement))
    if len(created) != len(samples):
        session.rollback()
        raise HTTPException(409, "Duplicate sample ID. Nothing was saved. Check the file again.")
    result = [
        SampleView(
            **SampleCreate.model_validate(item, from_attributes=True).model_dump(),
            id=item.id, received_at=item.received_at, status="unassigned",
            current_step_label=None, current_step=None, workflow_id=None,
        )
        for item in created
    ]
    events.publish(session, *(events.registration(item) for item in created))
    session.commit()
    return result
