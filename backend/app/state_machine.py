import json
from functools import lru_cache

from statemachine import StateChart
from statemachine.exceptions import TransitionNotAllowed
from statemachine.io import load

STATE_PREFIX = "openlims_state_"
EVENT_PREFIX = "openlims_event_"


@lru_cache(maxsize=128)
def compile_chart(source: str) -> type[StateChart]:
    # The loader exposes IDs as Python attributes. Namespace them so names
    # such as "send" and "model" cannot shadow interpreter methods or fields.
    states = json.loads(source)["states"]
    namespaced_states = {
        STATE_PREFIX + state_id: {
            **state,
            "transitions": [
                {
                    "event": EVENT_PREFIX + move["event"],
                    "target": STATE_PREFIX + move["target"],
                }
                for move in state.get("transitions", [])
            ],
        }
        for state_id, state in states.items()
    }
    return load(json.dumps({"states": namespaced_states}), format="json", trusted=False)


def move_state(statechart: dict, current_step: str, target_step: str) -> str:
    moves = statechart["states"][current_step].get("transitions", [])
    event = next(
        (move["event"] for move in moves if move["target"] == target_step), None
    )
    unavailable = "That step is unavailable from the sample’s current step."
    if event is None:
        raise ValueError(unavailable)

    machine = compile_chart(json.dumps(statechart, sort_keys=True))(
        start_value=STATE_PREFIX + current_step
    )
    machine.allow_event_without_transition = False
    try:
        machine.send(EVENT_PREFIX + event)
    except TransitionNotAllowed as error:
        raise ValueError(unavailable) from error
    (destination,) = machine.configuration_values
    return destination.removeprefix(STATE_PREFIX)
