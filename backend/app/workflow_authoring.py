import json
import os
from typing import Annotated, Literal, Self
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from fastapi import APIRouter, HTTPException
from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    ValidationError,
    WithJsonSchema,
    model_validator,
)
from sqlalchemy.dialects.postgresql import insert

from .auth import Admin
from .db import Database
from .models import Workflow
from .schemas import InventoryType, WorkflowView

router = APIRouter(prefix="/api/admin/workflows", tags=["workflow authoring"])

MAX_STATES = 40
OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"
DEFAULT_MODEL = "openai/gpt-4.1-mini"
AUTHORING_PROMPT = """Draft declarative OpenLIMS state machines from descriptions of
sample tracking, review, and recordkeeping. Use only the requested administrative
states and transitions. State IDs and workflow codes are lowercase identifiers
starting with a letter and containing only letters, digits, underscores, and hyphens.
Keep state IDs within 50 characters and workflow codes within 60 characters.
The initial state is in-progress. Use next for state IDs an operator may select,
including rework loops when requested. Every state must be reachable from the initial
state and be able to reach a completed or failed state. Terminal states have an empty
next list. Set reagent_type and instrument_type to null unless the user explicitly
names a requirement on an in-progress state. Inventory requirements apply when
leaving that state on a non-failure transition. Include up to 40 states. Keep labels
and names within 100 characters and descriptions within 300 characters.
Return the workflow and a null clarification when it can be modeled. Otherwise
return a null workflow and a short clarification explaining what details are needed
or asking for an administrative workflow. Leave out procedures, executable code,
automation actions, and sensitive sample or patient information."""

# Keep string constraints in OpenLIMS validation so providers can use the same
# schema even if their structured output support omits JSON Schema string limits.
JsonString = WithJsonSchema({"type": "string"})
StateId = Annotated[
    str, StringConstraints(max_length=50, pattern=r"^[a-z][a-z0-9_-]*$"), JsonString
]
Name = Annotated[
    str,
    StringConstraints(strip_whitespace=True, max_length=100, pattern=r"^[^\x00]+$"),
    JsonString,
]
Description = Annotated[
    str,
    StringConstraints(strip_whitespace=True, max_length=300, pattern=r"^[^\x00]+$"),
    JsonString,
]


class StateSource(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: StateId
    label: Name
    status: Literal["in-progress", "completed", "failed"]
    next: Annotated[list[StateId], Field(max_length=MAX_STATES)]
    reagent_type: Annotated[InventoryType, JsonString] | None
    instrument_type: Annotated[InventoryType, JsonString] | None


def reachable_states(edges: dict[str, list[str]], start: list[str]) -> set[str]:
    reachable = set(start)
    pending = start.copy()
    while pending:
        for state_id in edges[pending.pop()]:
            if state_id not in reachable:
                reachable.add(state_id)
                pending.append(state_id)
    return reachable


class WorkflowSource(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: Annotated[
        str, StringConstraints(max_length=60, pattern=r"^[a-z][a-z0-9_-]*$"), JsonString
    ]
    name: Name
    description: Description
    initial_step: StateId
    states: Annotated[list[StateSource], Field(min_length=2, max_length=MAX_STATES)]

    @model_validator(mode="after")
    def validate_graph(self) -> Self:
        states = {state.id: state for state in self.states}
        if len(states) != len(self.states):
            raise ValueError("Each state ID must be unique.")
        initial = states.get(self.initial_step)
        if initial is None or initial.status != "in-progress":
            raise ValueError(
                "The initial state must exist and have status in-progress."
            )

        terminal = []
        edges = {state.id: state.next for state in self.states}
        predecessors: dict[str, list[str]] = {state_id: [] for state_id in states}
        for state in self.states:
            if state.status == "in-progress":
                if not state.next:
                    raise ValueError(
                        f"State '{state.id}' needs an outgoing transition."
                    )
            else:
                terminal.append(state.id)
                if state.next or state.reagent_type or state.instrument_type:
                    raise ValueError(
                        f"Terminal state '{state.id}' cannot have transitions or inventory requirements."
                    )
            if len(set(state.next)) != len(state.next):
                raise ValueError(f"State '{state.id}' has duplicate transitions.")
            for target in state.next:
                if target not in states:
                    raise ValueError(
                        f"State '{state.id}' points to unknown state '{target}'."
                    )
                predecessors[target].append(state.id)

        unreachable = states.keys() - reachable_states(edges, [self.initial_step])
        if unreachable:
            raise ValueError(
                f"State '{min(unreachable)}' is unreachable from the initial state."
            )
        trapped = states.keys() - reachable_states(predecessors, terminal)
        if trapped:
            raise ValueError(
                f"State '{min(trapped)}' must have a path to a terminal state."
            )
        return self


class DraftRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    description: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)
    ]


class SourceRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source: Annotated[str, StringConstraints(min_length=1, max_length=128_000)]


class ModelDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")

    workflow: WorkflowSource | None
    clarification: Description | None


def validation_message(error: ValidationError) -> str:
    issue = error.errors(include_input=False, include_context=False, include_url=False)[
        0
    ]
    message = issue["msg"].removeprefix("Value error, ")
    location = ".".join(str(part) for part in issue["loc"])
    return f"{location}: {message}" if location else message


def generate_source(description: str) -> str:
    key = os.getenv("OPENROUTER_API_KEY", "").strip()
    if not key:
        raise HTTPException(
            503,
            "Set OPENROUTER_API_KEY on the OpenLIMS API server to generate a draft.",
        )
    request = Request(
        OPENROUTER_URL,
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
        data=json.dumps(
            {
                "model": os.getenv("OPENROUTER_MODEL", "").strip() or DEFAULT_MODEL,
                "messages": [
                    {"role": "system", "content": AUTHORING_PROMPT},
                    {"role": "user", "content": description},
                ],
                "max_tokens": 8192,
                "provider": {"require_parameters": True, "data_collection": "deny"},
                "response_format": {
                    "type": "json_schema",
                    "json_schema": {
                        "name": "openlims_workflow_draft",
                        "strict": True,
                        "schema": ModelDraft.model_json_schema(),
                    },
                },
            }
        ).encode(),
    )
    try:
        with urlopen(request, timeout=30) as response:
            payload = json.loads(response.read(256 * 1024))
    except HTTPError as error:
        error.close()
        detail = {
            400: "OpenRouter rejected the draft request. Check OPENROUTER_MODEL and its structured output support.",
            401: "OpenRouter rejected the API key. Check OPENROUTER_API_KEY on the server.",
            402: "OpenRouter could not charge for this draft. Check the workspace credits and key limit.",
            403: "OpenRouter blocked this draft. Check the API key's workspace settings.",
            404: "No compatible OpenRouter endpoint was found. Check OPENROUTER_MODEL and workspace settings.",
            429: "OpenRouter is rate limiting drafts. Try again shortly.",
        }.get(error.code, "OpenRouter could not generate a draft. Try again.")
        raise HTTPException(502, detail) from error
    except (TimeoutError, URLError, OSError) as error:
        raise HTTPException(
            502, "Could not complete the OpenRouter request. Try again."
        ) from error
    except ValueError as error:
        raise HTTPException(
            502, "OpenRouter returned an unreadable response. Try again."
        ) from error

    try:
        choice = payload["choices"][0]
        if choice["finish_reason"] == "length":
            raise HTTPException(
                502, "The draft was cut short. Try describing a smaller workflow."
            )
        if choice["finish_reason"] == "content_filter" or choice["message"].get(
            "refusal"
        ):
            raise HTTPException(
                422,
                "The model could not draft this workflow. Try an administrative workflow description.",
            )
        if choice["finish_reason"] != "stop":
            raise ValueError("Incomplete response.")
        draft = ModelDraft.model_validate_json(choice["message"]["content"])
    except ValidationError as error:
        raise HTTPException(
            502, f"The model returned an invalid draft. {validation_message(error)}"
        ) from error
    except (AttributeError, KeyError, IndexError, TypeError, ValueError) as error:
        raise HTTPException(
            502, "OpenRouter returned an incomplete draft. Try again."
        ) from error

    if draft.workflow is None:
        raise HTTPException(
            422,
            draft.clarification
            or "Describe the starting state, allowed moves, and outcomes.",
        )
    return draft.workflow.model_dump_json(indent=2)


@router.post("/draft")
def draft_workflow(
    body: DraftRequest, _admin: Admin, session: Database
) -> SourceRequest:
    # Release the database connection used for authentication before waiting on AI.
    session.close()
    return SourceRequest(source=generate_source(body.description))


@router.post("", status_code=201)
def publish_workflow(
    body: SourceRequest, _admin: Admin, session: Database
) -> WorkflowView:
    try:
        definition = WorkflowSource.model_validate_json(body.source)
    except ValidationError as error:
        raise HTTPException(422, validation_message(error)) from error

    workflow = session.scalar(
        insert(Workflow)
        .values(
            code=definition.code,
            version=1,
            name=definition.name,
            description=definition.description,
            initial_step=definition.initial_step,
            steps={
                state.id: state.model_dump(exclude={"id"})
                for state in definition.states
            },
        )
        .on_conflict_do_nothing(index_elements=[Workflow.code, Workflow.version])
        .returning(Workflow)
    )
    if workflow is None:
        raise HTTPException(
            409,
            "That workflow code is already in use. Choose a unique code in the JSON.",
        )

    result = WorkflowView.model_validate(workflow)
    session.commit()
    return result
