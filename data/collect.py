"""Fetch the six whitelisted landmark source documents into a new isolated review batch."""
import datetime as dt
import hashlib
import json
import os
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib import error, parse, request
from uuid import uuid4

ROOT=Path(__file__).resolve().parent
WD="https://www.wikidata.org/wiki/Special:EntityData/"
SOURCES={
    "seoul-121.zip":("https://datafile.seoul.go.kr/bigfile/iot/inf/nio_download.do?useCache=false",
                     {"infId":"OA-21285","seqNo":"","seq":"24","infSeq":"2"}),
    "busan.html":("https://www.visitbusan.net/archive/dataSearch/view.nm?dataSid=METADATA000926&lng=ko",None),
    "standard.html":("https://www.data.go.kr/data/15021141/standard.do",None),
    "lotte.html":("https://korean.visitseoul.net/attractions/"+parse.quote("롯데월드타워")+"/KOP021278",None),
    **{qid+".json":(WD+qid+".json",None) for qid in ("Q243","Q19675","Q494895","Q259463","Q2409554","Q161741")}
}

def main():
    stamp=dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    directory=ROOT/"inbox"/(stamp+"-"+uuid4().hex[:8])/"raw"
    directory.mkdir(parents=True,exist_ok=False)
    def fetch(item):
        name,(url,fields)=item
        req=request.Request(url,data=parse.urlencode(fields).encode() if fields else None,
                            headers={"User-Agent":"0kmStudyAtlas/1.0 (educational landmark catalog)"})
        for attempt in (1, 2):
            try:
                with request.urlopen(req,timeout=30) as response:
                    body=response.read(10_000_001)
                if not 1<=len(body)<=10_000_000:
                    raise ValueError("Invalid source size")
                (directory/name).write_bytes(body)
                return name, dict(retrievedAt=dt.datetime.now(dt.timezone.utc).isoformat(),sha256=hashlib.sha256(body).hexdigest(),sourceUrl=url,
                                  method="POST" if fields else "GET",parameters=fields), None
            except (OSError, ValueError) as exc:
                retryable = isinstance(exc, (error.URLError, TimeoutError, ConnectionError))
                if isinstance(exc, error.HTTPError):
                    retryable = exc.code == 429 or exc.code >= 500
                if attempt == 2 or not retryable:
                    return name, None, {"type": type(exc).__name__, "code": getattr(exc, "code", None), "attempts": attempt}
                time.sleep(1)
    # A failed collection writes only new, unreviewed bytes. The release is untouched.
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(fetch,SOURCES.items()))
    receipts = {name: receipt for name, receipt, failure in results if not failure}
    failures = {name: failure for name, receipt, failure in results if failure}
    (directory/"receipts.json").write_text(json.dumps(receipts,ensure_ascii=False,indent=2),encoding="utf8")
    summary = {"expected": len(SOURCES), "captured": len(receipts), "failed": failures}
    (directory.parent/"collection.json").write_text(json.dumps(summary,indent=2),encoding="utf8")
    print(os.fspath(directory))
    if failures:
        raise SystemExit(f"Incomplete source batch ({len(receipts)}/{len(SOURCES)}). See collection.json.")

if __name__=="__main__": main()
