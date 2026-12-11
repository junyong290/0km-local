"""Low-frequency independent HTTP observations, using the existing run's UTC clock."""
import datetime,http.client,json,time,sys
from pathlib import Path
p=Path(sys.argv[1]);start=next(json.loads(line)['at'] for line in (p/'observations.ndjson').read_text().splitlines() if json.loads(line).get('phase')=='hold-start')
began=datetime.datetime.fromisoformat(start.replace('Z','+00:00')).timestamp()
conn=http.client.HTTPConnection('127.0.0.1',18387,timeout=12)
with (p/'phase-http.ndjson').open('a',encoding='utf8') as file:
    while time.time()<began+1800 and not (p/'results.json').exists():
        elapsed=time.time()-began
        before=time.monotonic()
        rec=dict(at=datetime.datetime.now(datetime.timezone.utc).isoformat(),elapsed=round(elapsed,3),
                 phase='all-moving' if 300<=elapsed<360 or 1440<=elapsed<1500 else 'mixed')
        try:
            conn.request('GET','/api/v1/spaces',headers={'Accept':'application/json'})
            res=conn.getresponse();body=res.read();rec['status']=res.status
            rec['durationMs']=round((time.monotonic()-before)*1000,2)
            rec['population']={s['slug']:s['occupancy'] for s in json.loads(body)}
        except Exception as error:
            rec['error']=type(error).__name__;conn.close()
        file.write(json.dumps(rec,separators=(',',':'))+'\n');file.flush()
        time.sleep(8)
conn.close()
