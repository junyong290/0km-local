"""Rebuild the approved passenger timetable facts from independently downloaded source files."""
import argparse
import csv
import hashlib
import json
import re
import zipfile
from domestic_schedule import domestic_routes, DOMESTIC_GEO
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import openpyxl

ROOT = Path(__file__).resolve().parent
ASIANACARGO = "https://www.asianacargo.com/schedule/nodeSchedule.do"
WORKBOOK = "https://www.asianacargo.com/file/download.do?fileId=QxpTSpHqBsNYmoCCE2JN1GyD1wsN8X"
COUNTRY = dict(KR="대한민국", JP="일본", CN="중국", HK="홍콩", TW="대만", PH="필리핀", VN="베트남", SG="싱가포르", TH="태국", ID="인도네시아", GB="영국", ES="스페인", US="미국", FR="프랑스")
# Direct, daily passenger service with an explicit operating aircraft on all seven weekdays.
# The row is the 1-based Excel row in the dated 01–17 December tab.
# GeoNames ID identifies the destination city, which may be distinct from the airport municipality.
REVIEW = [
    (162,"FUK",1863967,"fukuoka","후쿠오카"), (142,"KIX",1853909,"osaka","오사카"),
    (134,"NRT",1850147,"tokyo","도쿄"), (154,"HND",1850147,"tokyo","도쿄"),
    (124,"DLC",1814087,"dalian","다롄"), (88,"PVG",1796236,"shanghai","상하이"),
    (74,"TPE",1668341,"taipei","타이베이"), (70,"HKG",1819729,"hong-kong","홍콩"),
    (56,"MNL",1701668,"manila","마닐라"), (60,"CRK",1730737,"angeles","앙헬레스"),
    (44,"SGN",1566083,"ho-chi-minh-city","호찌민"), (48,"SIN",1880252,"singapore","싱가포르"),
    (50,"BKK",1609350,"bangkok","방콕"), (62,"CGK",1642911,"jakarta","자카르타"),
    (18,"LHR",2643743,"london","런던"), (26,"BCN",3128760,"barcelona","바르셀로나"),
    (4,"JFK",5128581,"new-york","뉴욕"), (8,"LAX",5368361,"los-angeles","로스앤젤레스"),
    (12,"SFO",5391959,"san-francisco","샌프란시스코")]

COUNTRY.update(DE="독일",IT="이탈리아",TR="튀르키예",CZ="체코",KH="캄보디아")
ADDITIONS = [
    (42,"HAN",1581130,"hanoi","하노이"), (54,"HKT",1151254,"phuket","푸껫"),
    (64,"KTI",1821306,"phnom-penh","프놈펜"), (82,"PEK",1816670,"beijing","베이징"),
    (98,"CAN",1809858,"guangzhou","광저우"), (104,"TSN",1792947,"tianjin","톈진"),
    (108,"NKG",1799962,"nanjing","난징"), (110,"HGH",1808926,"hangzhou","항저우"),
    (166,"OKA",1856035,"naha","오키나와 나하"), (168,"NGO",1856057,"nagoya","나고야")]
WEEKLY = [
    (20,"FRA",2925533,"frankfurt","프랑크푸르트"), (22,"CDG",2988507,"paris","파리"),
    (24,"FCO",3169070,"rome","로마"), (28,"IST",745044,"istanbul","이스탄불"),
    (30,"PRG",3067696,"prague","프라하"), (32,"MXP",3173435,"milan","밀라노")]

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def local_time(raw, day, zone):
    m = re.fullmatch(r"(\d{2})(\d{2})([+-]\d+)?", str(raw))
    if not m:
        raise ValueError(f"Ambiguous local schedule time {raw!r}")
    return datetime.combine(day + timedelta(days=int(m[3] or 0)), time(int(m[1]),int(m[2])), ZoneInfo(zone))

def reviewed_operating_row(row, code):
    return (row[3]=="ICN" and row[4]==code and not row[18]
        and re.fullmatch(r"OZ[1-9]\d{2}",str(row[2])) is not None
        and all(str(e) in {"321","333","359","388","772","781"} for e in row[11:18]))

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    for name in ("schedule","airports","cities","domestic"):
        parser.add_argument("--"+name, type=Path, required=True)
    parser.add_argument("--verified", type=date.fromisoformat, required=True)
    parser.add_argument("--output", type=Path, required=True, help="New empty staging directory for review")
    args=parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    if args.output.resolve()==ROOT or any(args.output.iterdir()):
        raise ValueError("Choose an empty staging directory outside the source data")
    workbook=openpyxl.load_workbook(args.schedule,read_only=True,data_only=True)
    sheet=workbook["DEC26(01~17DEC)"]
    rows=list(sheet.values)
    with args.airports.open(encoding="utf-8-sig",newline="") as f:
        airports={r["iata_code"]:r for r in csv.DictReader(f) if r["type"] in {"medium_airport","large_airport"} and r["scheduled_service"]=="yes"}
    with zipfile.ZipFile(args.cities) as z:
        cities={r[0]:r for r in (line.split("\t") for line in z.read("cities15000.txt").decode().splitlines())}
    previous=json.loads((ROOT/"routes.json").read_text(encoding="utf-8-sig"))
    review=REVIEW+ADDITIONS+WEEKLY
    selected={rows[index-1][2] for index,*rest in review}
    routes=[r for r in previous if r["flightNumber"] not in selected and r["origin"]!="GMP"]
    geo={}
    for index,code,city_id,slug,name in [(0,"ICN",1843564,"incheon","인천"),*review,*DOMESTIC_GEO]:
        a,c=airports[code],cities[str(city_id)]
        if c[8]!=a["iso_country"] or c[6]!="P":
            raise ValueError((code,c[0:9]))
        zone=c[17]
        geo[code]={"iata":code,"icao":a["icao_code"] or a["ident"],"name":a["name"],
            "latitude":float(a["latitude_deg"]),"longitude":float(a["longitude_deg"]),"elevationFt":int(a["elevation_ft"]),
            "timeZone":zone,"countryCode":c[8],"countryName":COUNTRY[c[8]],
            "city":{"name":name,"slug":slug,"geonamesId":int(c[0]),"latitude":float(c[4]),"longitude":float(c[5]),"sourceUrl":"https://www.geonames.org/"+c[0]+"/"},
            "sourceUrl":"https://ourairports.com/airports/"+a["ident"]+"/"}
        if not index: continue
        r=rows[index-1]
        weekly=any(index==x[0] for x in WEEKLY)
        days=''.join(str(i+1) for i,v in enumerate(r[11:18]) if v!='-')
        check=list(r)
        if weekly:
            if not days: raise ValueError("No operating days")
            equipment=r[10+int(days[0])]
            check[11:18]=[equipment if v=='-' else v for v in r[11:18]]
        if not reviewed_operating_row(check,code): raise ValueError((code,index,r[:19]))
        day=date(2026,12,3)
        if weekly:
            day=date(2026,12,7)+timedelta(days=int(days[0])-1)
        start=local_time(r[5],day,"Asia/Seoul"); end=local_time(r[8],day,zone)
        seconds=int((end.astimezone(timezone.utc)-start.astimezone(timezone.utc)).total_seconds())
        if not 0<seconds<=86400: raise ValueError((code,start,end))
        routes.append(dict(origin="ICN",arrivalAirport=code,citySlug=slug,name=name,flightNumber=r[2],
            durationMinutes=seconds//60,representativeDurationSeconds=seconds,representativeDate=day.isoformat(),
            scheduledDepartureLocal=start.isoformat(),departureZone="Asia/Seoul",scheduledArrivalLocal=end.isoformat(),arrivalZone=zone,
            validFrom="2026-12-07" if code=="CDG" else "2026-12-01",validUntil="2026-12-17",operatingDays=days if weekly else "DAILY",operatingCarrier="OZ",nonstop=True,codeshare=False,
            sourceUrl=ASIANACARGO,sourcePublisher="아시아나항공",sourceTitle="OZ SKD(W26) · DEC26(01~17DEC)",
            sourcePublishedDate="2026-10-19",verifiedOn=args.verified.isoformat(),sourceFileUrl=WORKBOOK,sourceFileSha256=sha(args.schedule),sourceRow=index))
    routes.extend(domestic_routes(args.domestic,args.verified,local_time))
    # Rechecking an identical record must not invalidate existing ticket drafts.
    for i,row in enumerate(routes):
        old=next((o for o in previous if o["origin"]==row["origin"] and o["flightNumber"]==row["flightNumber"]),None)
        if old and dict(row,verifiedOn=old["verifiedOn"])==old:
            routes[i]=old
    def save(name, obj):
        with (args.output/name).open("x",encoding="utf-8") as staged:
            staged.write(json.dumps(obj,ensure_ascii=False,indent=2)+"\n")
    save("routes.json",routes)
    save("route-geography.json",dict(airports=geo,airportSource="https://github.com/davidmegginson/ourairports-data",airportLicense="Public domain",airportCsvSha256=sha(args.airports),
        citySource="https://download.geonames.org/export/dump/cities15000.zip",cityLicense="GeoNames CC BY 4.0",cityZipSha256=sha(args.cities),verifiedOn=args.verified.isoformat()))
    by_key=lambda values:{(r["origin"],r["arrivalAirport"],r["flightNumber"]):r for r in values}
    before,after=by_key(previous),by_key(routes)
    if not before.keys()<=after.keys(): raise ValueError("Candidate would drop an existing route")
    save("review.json",dict(added=sorted(after.keys()-before.keys()),modified=sorted(k for k in before if before[k]!=after[k]),
        unchanged=sorted(k for k in before if before[k]==after[k])))
    print(f"{len(routes)} routes, {len(geo)} airports")

if __name__=="__main__":
    main()
