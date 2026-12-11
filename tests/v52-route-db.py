"""Read-only route publication and immutable history fingerprint on a named loopback instance."""
import argparse, datetime, hashlib, json, os, subprocess
from pathlib import Path

p=argparse.ArgumentParser()
p.add_argument("--runtime",type=Path,required=True); p.add_argument("--mysql",type=Path,required=True)
p.add_argument("--port",type=int,choices=[13385,13386],required=True);p.add_argument("--out",type=Path,required=True)
args=p.parse_args()
def query(sql):
    env={**os.environ,"MYSQL_PWD":(args.runtime/"app.pass").read_text().strip()}
    proc=subprocess.run([str(args.mysql),"--no-defaults","--default-character-set=utf8mb4","--protocol=TCP","--host=127.0.0.1",f"--port={args.port}","--user=zkm_v5_app","-N","-B","zkm_v5_studio","-e",sql],
        env=env,capture_output=True,text=True,encoding="utf-8",timeout=30)
    if proc.returncode: raise RuntimeError("Local SQL verification failed: "+proc.stderr[:240])
    return proc.stdout.strip()

if Path(query("SELECT @@datadir").replace("\\\\","\\")).resolve()!=(args.runtime/"mysql").resolve():
    raise ValueError("Unexpected MySQL directory")
checks={}
for day in ["2026-11-30","2026-12-03","2026-12-07","2026-12-18"]:
    checks[day]=int(query(f"SELECT COUNT(*) FROM route r WHERE r.origin='ICN' AND DATE('{day}') BETWEEN r.valid_from AND r.valid_until"))
assert checks=={"2026-11-30":1,"2026-12-03":20,"2026-12-07":19,"2026-12-18":0}
rows={}
statements={
  "route":"SELECT id,destination_id,version,minutes,valid_from,valid_until FROM route ORDER BY id",
  "destination":"SELECT id,airport,city_id,HEX(name) FROM destination ORDER BY id",
  "revisions":"SELECT route_id,revision,SHA2(CAST(metadata AS CHAR),256) FROM route_revision ORDER BY route_id,revision",
  "snapshot":"SELECT journey_id,SHA2(CAST(metadata AS CHAR),256) FROM journey_route_snapshot ORDER BY journey_id",
  "journeyTimes":"SELECT id,draft_id,start_ms,end_ms FROM journey ORDER BY id",
  "ledgerStart":"SELECT id,started_ms FROM focus_session ORDER BY id",
}
for key,sql in statements.items():
    value=query(sql)
    rows[key]=dict(count=len(value.splitlines()),sha256=hashlib.sha256(value.encode()).hexdigest())
orphans=int(query("SELECT COUNT(*) FROM journey j LEFT JOIN trip_draft d ON d.id=j.draft_id LEFT JOIN route_revision v ON v.route_id=d.route_id AND v.revision=d.route_version WHERE v.route_id IS NULL"))
mismatched=int(query("SELECT COUNT(*) FROM journey j JOIN journey_route_snapshot s ON s.journey_id=j.id WHERE CAST(JSON_UNQUOTE(JSON_EXTRACT(s.metadata,'$.routeDurationMs')) AS UNSIGNED)<>(j.end_ms-j.start_ms)"))
assert orphans==0 and mismatched==0
out=dict(observedAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),port=args.port,sqlMode="read only",rows=rows,
    validPublicationByDepartureDate=checks,missingHistoricalRouteRevisions=orphans,wrongCapturedDurations=mismatched)
args.out.parent.mkdir(exist_ok=True,parents=True)
with args.out.open("x",encoding="utf-8") as f:json.dump(out,f,indent=2); f.write("\n")
print(json.dumps(out))
