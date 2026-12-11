"""Check the published HTTP catalogue against preserved source and Blender data."""
import argparse
import datetime
import hashlib
import json
from pathlib import Path
from urllib import error, parse, request
from uuid import UUID

ROOT=Path(__file__).resolve().parents[1]

def run(origin):
    def get(path):
        with request.urlopen(origin+"/api/v1/"+path,timeout=15) as response:
            return json.load(response)
    def check(condition,message):
        if not condition:
            raise AssertionError(message)
    release=json.loads((ROOT/"data/catalog.json").read_bytes())
    landmarks=get("landmarks")
    spaces=get("spaces")
    check(len(landmarks)==len(release)==6,"expected six published records")
    check(len(spaces)==4,"expected four public spaces")
    lookup={land["slug"]:land for land in landmarks}
    details=[]
    for record in release:
        entity=lookup[record["slug"]]
        for key in ("id","cityId","sourceRecordId"):
            UUID(entity[key])
        raw=ROOT/record["rawObjectUri"]
        check(hashlib.sha256(raw.read_bytes()).hexdigest()==entity["rawSha256"],"raw hash")
        check((entity["provider"],entity["datasetId"],entity["sourceId"])==(record["provider"],record["datasetId"],record["sourceId"]),"external identity")
        check(abs(entity["latitude"]-record["latitude"])<1e-6 and abs(entity["longitude"]-record["longitude"])<1e-6,"coordinate drift")
        check(get("landmarks/"+entity["id"])["id"]==entity["id"],"landmark detail")
        linked=get("landmarks/"+entity["id"]+"/spaces")
        for space in linked:
            check(space["primaryLandmarkId"]==entity["id"] and space["cityId"]==entity["cityId"],"crossed source linkage")
        details.append(dict(slug=entity["slug"],sourceRecordId=entity["sourceRecordId"],landmarkId=entity["id"],rawSha256=entity["rawSha256"],spaces=[x["id"] for x in linked]))
    rooms=set()
    for space in spaces:
        UUID(space["id"]); UUID(space["roomId"])
        check(space["id"]!=space["roomId"],"space and room share identifier")
        rooms.add(space["roomId"])
        asset=json.loads((ROOT/"client/public/models"/(space["slug"]+".json")).read_bytes())
        check(space["capacity"]==30 and space["assetVersion"]==asset["assetVersion"] and space["ready"],"ready / layout version")
        check(sorted(s["seatId"] for s in asset["seats"])==[f"seat_{i:03d}" for i in range(1,31)],"seat manifest")
    check(len(rooms)==4,"duplicate room")
    city=get("landmarks?citySlug=paris")
    check({x["slug"] for x in city}=={"eiffel-tower","louvre-museum"},"citySlug filter")
    eiffel=lookup["eiffel-tower"]["id"]
    check(get("spaces?citySlug=busan&landmarkId="+eiffel)==[],"city and landmark must both match")
    try: get("spaces?citySlug=unknown-town")
    except error.HTTPError as ex: check(ex.code in (400,422),"unexpected status for invalid city")
    else: raise AssertionError("unknown city accepted")
    return {"observedAt":datetime.datetime.now(datetime.timezone.utc).isoformat(),"origin":origin,"landmarks":details,"distinctRooms":len(rooms),"cityFilter":"PASS","crossCityFilter":"PASS","unknownCityRejected":True}

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--origin",default="http://127.0.0.1:18385")
    p.add_argument("--report",type=Path)
    args=p.parse_args()
    parsed=parse.urlsplit(args.origin)
    if parsed.scheme!="http" or parsed.hostname not in ("127.0.0.1","localhost") or parsed.path:
        p.error("choose a local API origin")
    result=json.dumps(run(args.origin),indent=2,ensure_ascii=False)
    if args.report: args.report.write_text(result+"\n",encoding="utf8")
    print(result)
