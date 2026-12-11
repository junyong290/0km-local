"""Compare two independent travellers picking the same cabin seat on the local QA service."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import json
from pathlib import Path
from community_contract import Browser, credentials


def run():
    clients = [Browser(), Browser()]
    assert clients[0].call("GET", "/health")["database"] == "zkm_v5_studio"
    route = next(r for r in clients[0].call("GET", "/routes?origin=ICN") if r["flightNumber"] == "AF267")
    def pick(client):
        client.call("POST", "/auth/signup", credentials("seat"))
        client.refresh()
        draft = client.call("POST", "/trip-drafts", {"routeId": route["id"], "routeVersion": route["routeVersion"]})
        base = "/trip-drafts/" + draft["id"]
        seat = client.call("PUT", base + "/seat", {"expectedVersion": draft["version"], "confirmedSeatId": "12F", "layoutVersion": "1.0.0"})
        ticket = client.call("POST", base + "/ticket", {"expectedVersion": seat["version"]})
        return draft["id"], ticket
    with ThreadPoolExecutor(2) as workers:
        drafts = list(workers.map(pick, clients))
        def board(pair):
            client, (draft, ticket) = pair
            return client.call("POST", "/trip-drafts/" + draft + "/board-and-start",
                {"expectedVersion": ticket["version"], "ticketId": ticket["ticketId"], "timezone": "Asia/Seoul", "targetMinutes": 25})
        trips = list(workers.map(board, zip(clients, drafts)))
    assert len({t["id"] for t in trips}) == 2
    assert all(t["seatId"] == "12F" for t in trips)
    for client, trip in zip(clients, trips):
        state = client.call("GET", "/me/active-state")
        assert state["membership"] is None and state["journey"]["id"] == trip["id"]
        client.call("POST", "/journeys/" + trip["id"] + "/cancel", {"expectedVersion": trip["version"]})
        client.call("POST", "/focus-sessions/" + state["focus"]["id"] + "/end", {"expectedVersion": state["focus"]["version"]})
    return {"at": datetime.now(timezone.utc).isoformat(), "flightNumber": route["flightNumber"], "cabinSeat": "12F",
            "journeys": [t["id"] for t in trips], "reservedStudySeats": 0, "bothCancelledAfterTest": True,
            "sharedStudyRaceEvidence": "../client/booth-browser.json"}


if __name__ == "__main__":
    output = Path(__file__).resolve().parent / "evidence/server/private-cabin-seats.json"
    output.write_text(json.dumps(run(), indent=2) + "\n", encoding="utf8")
