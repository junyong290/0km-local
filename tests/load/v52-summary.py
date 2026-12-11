"""Summarize actual completed load reports. Supply absolute or relative evidence paths."""
import argparse, json, math
from pathlib import Path

p=argparse.ArgumentParser()
p.add_argument("--before",type=Path,required=True);p.add_argument("--after",type=Path,required=True)
p.add_argument("--gpu-before",type=Path,required=True);p.add_argument("--gpu-after",type=Path,required=True)
p.add_argument("--out",type=Path,required=True)
p.add_argument("--gpu-room",type=Path,action="append",default=[])
p.add_argument("--final-gpu",type=Path,action="append",default=[])
p.add_argument("--third",type=Path,help="Full load rerun after correcting cold room version lookup")
args=p.parse_args()
def read(path): return json.loads(path.read_text(encoding="utf-8-sig"))
def quant(values,percent=.95):
    return sorted(values)[max(0,math.ceil(len(values)*percent)-1)] if values else None
def summarize(run):
    raw=read(run/"results.json")
    logs=[json.loads(line) for line in (run/"observations.ndjson").read_text(encoding="utf-8").splitlines()]
    seats=[l for l in logs if l.get("phase")=="seat-event"]
    return dict(run=run.name,jar=raw["environment"]["jarSha256"],heldSeconds=raw["heldSeconds"],distribution=raw["distribution"],minConnected=raw["minConnected"],
        stopReason=raw["stopReason"],unexpectedClose=raw["totals"]["unexpectedClose"],recovered=raw["totals"]["recovered"],lostMemberships=raw["totals"]["lostMemberships"],
        overflowVerified=raw["overflowVerified"],moved=raw["physicallyMoved"],allMovingTicks=raw["allMovingTicks"],errors=raw["errorsByCode"],clean=raw["occupantsAfterCleanup"],
        http=raw["latencies"].get("http.steady"),movement=raw["latencies"].get("ws.emitToDelivery"),chat=raw["latencies"].get("chat.sendToPeer"),
        seatEvent=raw["latencies"].get("seat.requestToPeerEvent"),seatBatch=raw["latencies"].get("seat.requestToPeerBatch"),
        seatRequestToCommitP95Ms=quant([s["requestToPeerMs"]-s["commitToPeerMs"] for s in seats]),
        seatCommitToPeerP95Ms=quant([s["commitToPeerMs"] for s in seats]),seatCommitToPublishP95Ms=quant([s["commitToPublishMs"] for s in seats if "commitToPublishMs" in s]),
        seatPublishToPeerP95Ms=quant([s["publishToPeerMs"] for s in seats if s.get("publishToPeerMs",-1)>=0]),
        expectedSeatCount=40,observedSeatCount=len(seats),negativePublishSamples=sum(s.get("publishToPeerMs",0)<0 for s in seats),staleSamples=raw["staleSamples"],minFresh=raw["minFresh"],seat300MsWithCompleteCoverage=bool(len(seats)==40 and quant([s["requestToPeerMs"] for s in seats])<=300),
        minFreeHostMiB=min(s["freeMiB"] for s in raw["memory"]),driverStallMaxMs=max((s["maxMs"] for s in logs if s.get("kind")=="driver-event-loop"),default=None))
before,after=summarize(args.before),summarize(args.after)
def support_for(browser, directory):
    supports=[]
    for file in directory.glob("gpu-support-*/results.json"):
        run=read(file)
        if run.get("holdStartedAt") and browser["startedAt"] <= run["holdStartedAt"] <= browser["finishedAt"]:
            supports.append((file,run))
    assert len(supports)==1, f"Expected one matching 29-user cohort for {browser['slug']}"
    file,run=supports[0]
    assert run["physicallyMoved"]==29 and max(run["distribution"])==29
    return dict(file=file.relative_to(directory).as_posix(),jarSha256=run["environment"]["jarSha256"],moved=run["physicallyMoved"],holdStartedAt=run["holdStartedAt"],holdEndedAt=run["holdEndedAt"],errors=run["errorsByCode"],clean=run["occupantsAfterCleanup"])
gpu_old,gpu_new=read(args.gpu_before),read(args.gpu_after)
assert gpu_old["occupancyEnd"]==gpu_new["occupancyEnd"]==30
for doc in (gpu_old,gpu_new): assert "failure" not in doc
summary=dict(normalNetwork="Windows loopback, four rooms and a single 100-peer driver; no WAN or mobile hardware",first=before,improved=after,
    gpu=dict(before=gpu_old["measurement"],beforePeers=support_for(gpu_old,args.gpu_before.parent),afterPeers=support_for(gpu_new,args.gpu_after.parent),after=gpu_new["profiles"],device=gpu_new["audioDevice"],tracks=gpu_new["recommendedTracks"],modelHashes=gpu_new["modelHashes"]))
if args.third:
    summary["finalColdCacheFix"]=summarize(args.third)
def browser_room(room_path):
    room=read(room_path)
    assert "failure" not in room and room["occupancyStart"]==room["occupancyEnd"]==30
    return dict(file=room_path.name,slug=room["slug"],device=room["browser"],roomSourceSha256=room.get("roomSourceSha256"),servedRoomModuleSha256=room.get("servedRoomModuleSha256"),
        peers=support_for(room,room_path.parent),quality=room["quality"],occupancy=[room["occupancyStart"],room["occupancyEnd"]],measurement=room["measurement"],modelHashes=room["modelHashes"])
summary["otherRoomSamples"]=[browser_room(p) for p in args.gpu_room]
summary["postFixRoomSamples"]=[browser_room(p) for p in args.final_gpu]
if args.final_gpu:
    assert args.third and all(r["peers"]["jarSha256"]==summary["finalColdCacheFix"]["jar"] for r in summary["postFixRoomSamples"])
with args.out.open("x",encoding="utf-8") as f:json.dump(summary,f,ensure_ascii=False,indent=2);f.write("\n")
