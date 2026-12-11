"""Stage reviewed records from the preserved publisher bytes. Python 3.10+, standard library."""
import argparse
import hashlib
import json
import math
import os
import re
import struct
import tempfile
import zipfile
from html import unescape
from pathlib import Path

BASE = Path(__file__).resolve().parent
RAW = BASE / "raw"
SEOUL = "https://data.seoul.go.kr/dataList/OA-21285/F/1/datasetView.do"
BUSAN = "https://www.visitbusan.net/archive/dataSearch/view.nm?dataSid=METADATA000926&lng=ko"
STANDARDS = "https://www.data.go.kr/data/15021141/standard.do"
CITY_BOUNDS = {"seoul": (37.4, 37.75, 126.75, 127.20), "busan": (35, 35.4, 128.8, 129.35), "paris": (48.79, 48.92, 2.22, 2.44)}


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def pack(file, provider, dataset, sid, slug, city, name, lat, lon, url, license, fields, role, corroboration, **more):
    s, n, w, e = CITY_BOUNDS[city]
    require(math.isfinite(lat) and math.isfinite(lon) and s < lat < n and w < lon < e, f"{slug}: coordinate outside expected city")
    source = RAW / file
    digest = hashlib.sha256(source.read_bytes()).hexdigest()
    capture = json.loads((RAW / "receipts.json").read_text(encoding="utf8"))[file]
    require(digest == capture["sha256"], f"{file}: raw snapshot changed")
    return dict(slug=slug, citySlug=city, name=name, latitude=lat, longitude=lon, provider=provider, datasetId=dataset,
                sourceId=sid, sourceIdKind="OFFICIAL_ID", sourceUrl=url, retrievedAt=capture["retrievedAt"], rawSha256=digest,
                rawObjectUri="data/raw/"+file, license=license, fieldProvenance=fields, coordinateRole=role,
                officialCrossCheckUrl=corroboration, adapterVersion="1.0.0", **more)


def hangang():
    file = "seoul-121.zip"
    with zipfile.ZipFile(RAW / file) as z:
        def part(ext):
            return z.read(next(n for n in z.namelist() if n.endswith(ext)))
        require(b"WGS_1984" in part(".prj") and part(".cpg").strip() == b"UTF-8", "Unexpected CRS or encoding")
        dbf, shp = part(".dbf"), part(".shp")
    count = struct.unpack_from("<I", dbf, 4)[0]
    header, size = struct.unpack_from("<HH", dbf, 8)
    columns = [(dbf[i:i+11].split(b"\0")[0].decode(), dbf[i+16]) for i in range(32, header-1, 32)]
    offset = 100
    for i in range(count):
        rawrow = dbf[header+i*size:header+(i+1)*size]
        pos, row = 1, {}
        for key, length in columns:
            row[key] = rawrow[pos:pos+length].decode("utf8").strip()
            pos += length
        length = struct.unpack_from(">i", shp, offset+4)[0]*2
        shape = shp[offset+8:offset+8+length]
        offset += length+8
        if row["AREA_NM"] != "여의도한강공원" or rawrow[:1] == b"*":
            continue
        require(row["CATEGORY"] == "공원" and struct.unpack_from("<i",shape)[0] == 5, "Unexpected feature type")
        rings, points = struct.unpack_from("<ii",shape,36)
        starts = list(struct.unpack_from("<"+"i"*rings,shape,44)) + [points]
        xy = list(struct.iter_unpack("<dd",shape[44+4*rings:44+4*rings+16*points]))
        # Choose the middle of the widest interior interval on the polygon's centre latitude.
        y = (min(b for a,b in xy)+max(b for a,b in xy))/2
        crosses = []
        for a,b in zip(starts, starts[1:]):
            ring = xy[a:b]
            for (x1,y1),(x2,y2) in zip(ring,ring[1:]+ring[:1]):
                if (y1>y) != (y2>y):
                    crosses.append(x1+(y-y1)*(x2-x1)/(y2-y1))
        crosses.sort()
        require(crosses and len(crosses)%2 == 0, "Invalid polygon")
        left,right = max(zip(crosses[::2],crosses[1::2]),key=lambda pair:pair[1]-pair[0])
        x = (left+right)/2
        return pack(file,"SEOUL_OPEN_DATA","OA-21285/121-areas",row["AREA_CD"],"yeouido-hangang-park","seoul",row["AREA_NM"],y,x,SEOUL,
                    "서울시 실시간 도시데이터 별도 이용조건 · 출처표시",{"name":"DBF.AREA_NM","sourceId":"DBF.AREA_CD","coordinates":"SHP.WGS84 polygon → horizontal interior midpoint"},
                    "공원 영역 안의 지도 대표점","https://hangang.seoul.go.kr/www/contents/669.do?mid=473",rowNumber=i+1)
    raise ValueError("Reviewed park row missing")


def busan():
    file = "busan.html"
    page = (RAW/file).read_text(encoding="utf8")
    require(all(x in page for x in ["METADATA000926","광안리해수욕장","부산 수영구","공공누리 제1유형"]), "Busan archive identity/licence mismatch")
    lat = float(re.search(r"lat:\s*parseFloat\('([\d.]+)'\)",page)[1])
    lon = float(re.search(r"lot:\s*parseFloat\('([\d.]+)'\)",page)[1])
    return pack(file,"BUSAN_TOURISM","관광아카이브","METADATA000926","gwangalli-beach","busan","광안리해수욕장",lat,lon,BUSAN,"KOGL-1 부산관광공사",
                {"name":"자료명","coordinates":"지도 lat, lot","license":"공공누리 유형"},"관광아카이브 지도 지점",BUSAN)


def wikidata(qid, slug, label, city, country, parent, kind, official):
    file = qid+".json"
    data = json.loads((RAW/file).read_bytes())["entities"][qid]
    def values(prop):
        return [s["mainsnak"]["datavalue"]["value"] for s in data["claims"].get(prop,[]) if s["rank"]!="deprecated" and s["mainsnak"]["snaktype"]=="value"]
    require(data["id"]==qid and data["labels"]["ko"]["value"].replace(" ","")==label.replace(" ",""),"Unexpected item identity")
    for prop, value in [("P17",country),("P131",parent),("P31",kind)]:
        require(value in [v["id"] for v in values(prop)],"Unexpected "+prop)
    if city=="paris":
        chain={"Q243":["Q259463","Q90"],"Q19675":["Q2409554","Q161741","Q90"]}[qid]
        for district,expected in zip(chain,chain[1:]):
            district_file=RAW/(district+".json")
            district_hash=hashlib.sha256(district_file.read_bytes()).hexdigest()
            trusted=json.loads((RAW/"receipts.json").read_bytes())[district_file.name]
            require(district_hash==trusted["sha256"],"Administrative source hash mismatch")
            region=json.loads(district_file.read_bytes())["entities"][district]
            parents=[s["mainsnak"].get("datavalue",{}).get("value",{}).get("id") for s in region["claims"]["P131"] if s["rank"]!="deprecated"]
            require(expected in parents,"Administrative chain does not reach Paris")
    coords = values("P625")
    require(len(coords)==1 and coords[0]["globe"].endswith("/Q2"),"Ambiguous coordinates")
    p=coords[0]
    return pack(file,"WIKIDATA","entities",qid,slug,city,label,p["latitude"],p["longitude"],"https://www.wikidata.org/wiki/"+qid,
                "CC0 1.0 · Wikidata",{"name":"labels.ko","coordinates":"claims.P625","country":"claims.P17","locality":"claims.P131","type":"claims.P31"},
                "지구 좌표 대표점",official,revisionId=str(data["lastrevid"]),sourceModifiedAt=data["modified"],coordinatePrecision=p["precision"])


def north_tower():
    file="standard.html"
    html=(RAW/file).read_text(encoding="utf8")
    rows=re.findall(r"<tr\b[^>]*>(.*?)</tr>",html,flags=re.S|re.I)
    for index,row in enumerate(rows,1):
        values=[unescape(re.sub("<[^>]+>","",td)).strip() for td in re.findall(r"<td\b[^>]*>(.*?)</td>",row,flags=re.S|re.I)]
        if "남산&N서울타워" not in values: continue
        start=values.index("남산&N서울타워")
        v=values[start:]
        require(v[1]=="관광지" and "남산공원길 105" in v[2] and "탑" in v[16],"Composite place could not be matched to the tower")
        digest=hashlib.sha256((RAW/file).read_bytes()).hexdigest()
        rec=pack(file,"DATA_GO_KR","15021141","sha256:"+digest+"#tr="+str(index),"n-seoul-tower","seoul","N서울타워",float(v[4]),float(v[5]),
                 STANDARDS,"공공데이터포털 표준데이터 · 사실 필드/출처표시",{"name":"관광지명 + 원천 소개의 전망탑 설명·주소 대조","coordinates":"위도, 경도"},
                 "용산구 공개 관광지 대표점","https://www.nseoultower.co.kr/global/customer/contact.asp",sourceName=v[0],rowNumber=index)
        rec["sourceIdKind"]="ROW_LOCATOR"
        return rec
    raise ValueError("N서울타워 source row missing")


def lotte():
    # Use the city's building record for identity and CC0 building coordinates.
    # The city also has a directions pin nearer the entrance. It is a different role.
    file="lotte.html"
    url="https://korean.visitseoul.net/attractions/롯데월드타워/KOP021278"
    official=(RAW/file).read_text(encoding="utf8")
    # Local Business, the tower, the observation deck and the mall may be present
    # in the same HTML. Match the published directions entry with the exact name.
    places=re.findall(r"f_open_route_map\('([\d.]+)',\s*'([\d.]+)',\s*'롯데월드타워',\s*'ko'\)",official)
    require(len(places)==1 and "KOP021278" in official, "Seoul attraction cannot be matched to the building")
    linked=wikidata("Q494895","lotte-world-tower","롯데월드타워","seoul","Q884","Q50415","Q11303",url)
    lat,lon=map(float,places[0])
    dy=111320*(lat-linked["latitude"])
    dx=111320*math.cos(math.radians(lat))*(lon-linked["longitude"])
    require(math.hypot(dx,dy)<275,"Directions pin does not corroborate building location")
    record=pack(file,"SEOUL_TOURISM","VisitSeoul-attractions","KOP021278","lotte-world-tower","seoul","롯데월드타워",linked["latitude"],linked["longitude"],
                url,"서울관광재단 명소 식별 사실·출처표시 / Wikidata 좌표 CC0 1.0",
                {"name":"Visit Seoul named directions entry","coordinates":"Q494895 P625 (서울관광재단 길찾기 지점 대조)"},
                "건물 대표점",url,supplementarySource=linked)
    return record


def snapshot_uri(records, prefix):
    for record in records:
        name = Path(record["rawObjectUri"]).name
        record["rawObjectUri"] = prefix + "/" + name
        if "supplementarySource" in record:
            snapshot_uri([record["supplementarySource"]], prefix)


def preserve_collection(source, release_root):
    """Archive verified publisher bytes before an atomic switch of catalog.json."""
    receipt_bytes = (source / "receipts.json").read_bytes()
    batch = hashlib.sha256(receipt_bytes).hexdigest()
    receipts = json.loads(receipt_bytes)
    release_root.mkdir(parents=True, exist_ok=True)
    destination = release_root / batch
    with tempfile.TemporaryDirectory(dir=release_root) as scratch:
        prepared = Path(scratch) / "batch"
        prepared_raw = prepared / "raw"
        prepared_raw.mkdir(parents=True)
        for name, receipt in receipts.items():
            require(Path(name).name == name and name not in (".", ".."), "Invalid source filename")
            contents = (source / name).read_bytes()
            require(hashlib.sha256(contents).hexdigest() == receipt["sha256"], "Snapshot changed: " + name)
            (prepared_raw / name).write_bytes(contents)
        (prepared_raw / "receipts.json").write_bytes(receipt_bytes)
        if not destination.exists():
            try:
                prepared.rename(destination)
            except OSError:
                if not destination.is_dir():
                    raise
        # Includes replay after an interrupted publication and concurrent reviewers.
        saved = destination / "raw"
        require((saved / "receipts.json").read_bytes() == receipt_bytes, "Archive receipt mismatch")
        for name, receipt in receipts.items():
            require(hashlib.sha256((saved / name).read_bytes()).hexdigest() == receipt["sha256"], "Archive hash mismatch")
    return destination / "raw"


def active_source():
    published = BASE / "catalog.json"
    if published.exists():
        records = json.loads(published.read_bytes())
        if records:
            source = (BASE.parent / records[0]["rawObjectUri"]).resolve().parent
            if source.is_relative_to(BASE.resolve()) and source.is_dir():
                return source
    return BASE / "raw"


def main():
    global RAW
    parser=argparse.ArgumentParser()
    parser.add_argument("--publish",action="store_true",help="replace reviewed ingestion file only after all candidates validate")
    parser.add_argument("--raw-dir",type=Path,default=active_source(),help="publisher bytes and receipts.json (default: current release)")
    args=parser.parse_args()
    RAW=args.raw_dir.resolve()
    expected_receipts = (RAW / "receipts.json").read_bytes()
    entries=[hangang(),busan(),
             wikidata("Q243","eiffel-tower","에펠탑","paris","Q142","Q259463","Q1440476","https://www.toureiffel.paris/en/access-map"),
             wikidata("Q19675","louvre-museum","루브르 박물관","paris","Q142","Q2409554","Q207694","https://www.louvre.fr/en/visit/map-entrances-directions")]
    entries.extend([north_tower(),lotte()])
    require(len({(e['provider'],e['datasetId'],e['sourceId']) for e in entries})==len(entries),"Duplicate source")
    original = (BASE / "raw").resolve()
    releases = (BASE / "releases").resolve()
    if args.publish and RAW != original:
        RAW = preserve_collection(RAW, releases)
    require((RAW / "receipts.json").read_bytes() == expected_receipts, "Collection changed during validation")
    if RAW.is_relative_to(BASE.parent):
        snapshot_uri(entries, RAW.relative_to(BASE.parent).as_posix())
    data=json.dumps(entries,ensure_ascii=False,indent=2)+"\n"
    if args.publish:
        target = BASE / "catalog.json"
    elif RAW == original or RAW.is_relative_to(releases):
        target = BASE / "review/staged.json"
    else:
        target = RAW.parent / "review/staged.json"
    target.parent.mkdir(parents=True,exist_ok=True)
    if target.exists() and target.read_text(encoding="utf8")==data:
        print(f"UNCHANGED {len(entries)} records: {target.name}")
    else:
        with tempfile.NamedTemporaryFile(mode="w",encoding="utf8",dir=target.parent,delete=False) as draft:
            draft.write(data)
        os.replace(draft.name,target)
        print(f"STAGED {len(entries)} records: {target.name}")
    for e in entries: print(e["slug"],e["sourceId"],round(e["latitude"],6),round(e["longitude"],6))

if __name__=="__main__": main()
