"""Use a new, isolated account for a real issued ticket and a normally cancelled journey."""
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import community_contract as contract

origin=os.environ.get("ZERO_ROUTE_TEST_ORIGIN","http://127.0.0.1:18385")
if origin not in {"http://127.0.0.1:18385","http://127.0.0.1:18387"}: raise ValueError("local instance required")
contract.BASE=origin+"/api/v1"
browser=contract.Browser()
member=browser.call("POST","/auth/signup",contract.credentials("rt"))
browser.refresh()
r=next(x for x in browser.call("GET","/routes") if x["arrivalAirport"]=="CRK")
draft=browser.call("POST","/trip-drafts",dict(routeId=r["id"],routeVersion=r["routeVersion"],targetMinutes=25,plannedBreakMinutes=5))
base="/trip-drafts/"+draft["id"]
seat=browser.call("PUT",base+"/seat",dict(expectedVersion=draft["version"],confirmedSeatId="12F",layoutVersion="1.0.0"))
ticket=browser.call("POST",base+"/ticket",dict(expectedVersion=seat["version"]))
assert ticket["ticketIssuedMs"]>0
assert browser.call("GET","/tickets/"+ticket["ticketId"])["ticketIssuedMs"]==ticket["ticketIssuedMs"]
request=dict(expectedVersion=ticket["version"],ticketId=ticket["ticketId"],timezone="Asia/Seoul")
journey=browser.call("POST",base+"/board-and-start",request)
repeat=browser.call("POST",base+"/board-and-start",request)
snapshot=journey["routeSnapshot"]
assert repeat["id"]==journey["id"] and repeat["focusId"]==journey["focusId"]
assert snapshot["routeVersion"]==draft["routeVersion"] and snapshot["arrivalAirportInfo"]["iata"]=="CRK"
assert journey["endsMs"]-journey["startedMs"]==snapshot["routeDurationMs"]==r["representativeDurationSeconds"]*1000
assert journey["targetMinutes"]==25 and journey["plannedBreakMinutes"]==5
active=browser.call("GET","/me/active-state")
assert active["journey"]["routeSnapshot"]==snapshot
browser.call("POST","/journeys/"+journey["id"]+"/cancel",dict(expectedVersion=journey["version"]))
history=browser.call("GET","/journeys/"+journey["id"])
assert history["routeSnapshot"]==snapshot and history["state"]=="CANCELLED"
focus=browser.call("GET","/me/active-state")["focus"]
assert focus["id"]==journey["focusId"]
browser.call("POST","/focus-sessions/"+focus["id"]+"/end",dict(expectedVersion=focus["version"]))
report=dict(observedAt=datetime.now(timezone.utc).isoformat(),origin=origin,qaJourneyId=journey["id"],ticketIssuedMs=ticket["ticketIssuedMs"],
    routeVersion=snapshot["routeVersion"],flight=snapshot["flightNumber"],routeDurationMs=snapshot["routeDurationMs"],goalMinutes=25,breakMinutes=5,
    sameTicketJourneyCount=1,sameFocusId=True,persistedAfterCancel=True,focusContinuedOnCancel=True,secondsCrossCheck=r["representativeDurationSeconds"])
print(json.dumps(report,ensure_ascii=False,indent=2))
