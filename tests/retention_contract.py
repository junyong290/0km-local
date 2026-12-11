"""Exercise personal data boundaries on the disposable check service only."""
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from threading import Barrier
import community_contract as api

api.BASE = "http://127.0.0.1:18389/api/v1"
a, b = api.Browser(), api.Browser()
if a.call("GET", "/health").get("database") != "zkm_v5_studio":
    raise RuntimeError("Unexpected check service")
for client in (a, b):
    client.call("POST", "/auth/signup", api.credentials("qa"))
    client.refresh()
space = next(x for x in a.call("GET", "/spaces") if x["slug"] == "hangang-sunset")
sid, rid = space["id"], space["roomId"]
favorite = {"type": "SPACE", "targetId": sid}
for _ in range(2):
    a.call("POST", "/me/favorites", favorite)
assert [x["targetId"] for x in a.call("GET", "/me/favorites")] == [sid]
assert not b.call("GET", "/me/favorites")
a.call("DELETE", "/me/favorites/SPACE/" + sid)
assert not a.call("GET", "/me/favorites")
print("PASS isolated favorites, deduplication and removal")
plan = a.call("POST", "/me/plans", {"title":"Flight review","planDate":"2026-12-11","goalMinutes":30})
path = "/me/plans/" + plan["id"]
item = a.call("POST", path + "/items", {"title":"Read"})
a.call("PATCH", "/me/plan-items/" + item["id"], {"title":"Read","done":True})
assert a.call("GET", path)["items"][0]["done"]
assert not b.call("GET", "/me/plans")
a.call("DELETE", path)
assert not a.call("GET", "/me/plans")
print("PASS dated plan, checklist update, isolation and removal")
reviews = "/spaces/" + sid + "/reviews"
body = {"body":"A quiet seat with a river view.","rating":4}
b.call("POST", reviews, body, 403)
tab = str(uuid.uuid4())
member = a.call("POST", "/rooms/" + rid + "/join", {"tabId":tab,"transitionIntent":"ENTER_ONLY"})
a.call("POST", "/rooms/" + rid + "/leave", {"roomId":rid,"tabId":tab,
    "controllerVersion":member["controllerVersion"],"expectedVersion":member["version"]})
review = a.call("POST", reviews, body)
path = "/reviews/" + review["id"]
assert a.call("PATCH", path, {"rating":5,"body":body["body"]})["rating"] == 5
a.call("DELETE", path)
print("PASS visit requirement, room entry and exit, review creation, update and deletion")

route = a.call("GET", "/routes")[0]
when = datetime.now(timezone.utc) + timedelta(hours=2)
flight = a.call("POST", "/study-flights", {
    "name":"Seat race", "capacity":2, "zone":"UTC",
    "local":when.strftime("%Y-%m-%dT%H:%M:%S"),
    "routeId":route["id"], "routeVersion":route["routeVersion"],
})
path = "/study-flights/" + flight["id"]
try:
    info = a.call("GET", path)
    b.call("POST", path + "/accept", {"invite":info["inviteToken"],"revision":info["revision"]})
    barrier = Barrier(2)
    def compete(client):
        barrier.wait(timeout=10)
        try:
            client.call("POST", path + "/seat", {
                "revision":info["revision"], "seat":"04A", "layoutVersion":"6.0.0",
            })
            return 200
        except AssertionError as error:
            if not str(error).endswith("got 409"):
                raise
            return 409
    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(compete,(a,b))) == [200,409]
    seats = [client.call("GET", path)["mine"].get("seat") for client in (a,b)]
    assert seats.count("04A") == 1 and sum(map(bool,seats)) == 1
    print("PASS concurrent 04A requests, one 200 and one 409, one persisted owner")
finally:
    a.call("POST", path + "/cancel", {"revision":a.call("GET", path)["revision"]})
