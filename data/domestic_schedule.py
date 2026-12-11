"""Reviewed KAC winter timetable subset. No observed flight or tracking data."""
import hashlib
import json

DOMESTIC_GEO = [
    (0,"GMP",1835848,"seoul","서울"), (0,"CJU",1846266,"jeju","제주"),
    (0,"PUS",1838524,"busan","부산"), (0,"USN",1833747,"ulsan","울산")]
KAC = "https://www.airport.co.kr/gimpo/cms/frCon/index.do?MENU_ID=1060&CONTENTS_NO=2"
AIP = "https://aim.koca.go.kr/eaipPub/Package/2023-10-19/pdf/AIP%20AMDT%2011_23.pdf#page=35"
# Published Y711 segment only. Airport connectors are estimates.
FIXES = [
    ("BULTI",364322,1264930), ("MEKIL",363322,1264953), ("GONAX",362311,1265016),
    ("BEDES",360905,1264844), ("ELPOS",355410,1264707), ("MANGI",353011,1264432),
    ("DALSU",350731,1264206), ("NULDI",342514,1263739), ("DOTOL",341515,1263637)]

def degrees(v):
    return v//10000+(v//100%100)/60+(v%100)/3600

def domestic_routes(file, verified, local_time):
    import datetime as dt
    day=dt.date(2026,12,8)
    zone="Asia/Seoul"
    raw=file.read_bytes()
    rows=json.loads(raw)["data"]["outList"]
    for _,airport,_,slug,name in DOMESTIC_GEO[1:]:
        samples={}
        for r in rows:
            # Reviewed KE domestic operating series only. Do not count marketing numbers.
            flight=r["DOMESTIC_NUM"]
            if not (r["INOUT_TYPE"]=="OUT" and r["DOMESTIC_START_CITY"]=="GMP"
                    and r["DOMESTIC_ARRIVAL_CITY"]==airport and r["AGENT_CD"]=="KE"
                    and flight in {"KE1017","KE1067","KE1075","KE1089","KE1127","KE1143",
                                   "KE1169","KE1185","KE1819","KE1835","KE1843","KE1847"}
                    and r["DOMESTIC_STDT"]=="2026.10.25" and r["DOMESTIC_EDDT"]=="2027.03.27"
                    and all(r["DOMESTIC_"+d]=="Y" for d in "MON TUE WED THU FRI SAT SUN".split())):
                continue
            dep=local_time(r["DOMESTIC_START_TIME"],day,zone)
            arr=local_time(r["DOMESTIC_ARRIVAL_TIME"],day,zone)
            seconds=int((arr.astimezone(dt.timezone.utc)-dep.astimezone(dt.timezone.utc)).total_seconds())
            if seconds<=0: raise ValueError(flight)
            sample=dict(flightNumber=flight,scheduledDepartureLocal=dep.isoformat(),
                        scheduledArrivalLocal=arr.isoformat(),seconds=seconds,sourceRow=r["DOMESTIC_IDX"])
            if flight in samples and any(samples[flight][k]!=sample[k] for k in sample if k!="sourceRow"):
                raise ValueError("Conflicting timetable "+flight)
            samples.setdefault(flight,sample)
        ordered=sorted(samples.values(),key=lambda x:x["flightNumber"])
        if len(ordered)!={"CJU":8,"PUS":2,"USN":2}[airport]: raise ValueError("Review changed KAC sample "+airport)
        seconds=round(sum(x["seconds"] for x in ordered)/len(ordered))
        first=min(ordered,key=lambda x:abs(x["seconds"]-seconds))
        result=dict(origin="GMP",arrivalAirport=airport,citySlug=slug,name=name,
            flightNumber=first["flightNumber"],durationMinutes=(seconds+59)//60,
            representativeDurationSeconds=seconds,representativeDate=day.isoformat(),
            scheduledDepartureLocal=first["scheduledDepartureLocal"],departureZone=zone,
            scheduledArrivalLocal=first["scheduledArrivalLocal"],arrivalZone=zone,
            validFrom="2026-10-25",validUntil="2027-03-27",operatingDays="DAILY",
            operatingCarrier="KE",nonstop=True,codeshare=False,sourceUrl=KAC,
            sourcePublisher="한국공항공사",sourceTitle="김포공항 국내선 출발 운항스케줄",
            verifiedOn=verified.isoformat(),sourceFileSha256=hashlib.sha256(raw).hexdigest(),
            durationMethod="MEAN",sampleCount=len(ordered),samples=ordered,
            aggregation="2026-12-08 김포 출발 대한항공 동계 전 기간 매일 직항 중 검토한 운항편별 예정 시간의 산술평균")
        if airport=="CJU":
            result["routePath"]=dict(kind="PUBLISHED",name="대한민국 AIP 2023 · Y711 BULTI–DOTOL",
                sourceUrl=AIP,via=[dict(iata=n,latitude=degrees(a),longitude=degrees(b)) for n,a,b in FIXES])
        yield result
