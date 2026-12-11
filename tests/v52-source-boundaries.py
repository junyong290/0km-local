"""Exercise the same validated sheet reader and timezone conversion used by the import."""
import argparse, hashlib, importlib.util, json, sys
from datetime import date, timezone
from pathlib import Path
import openpyxl

root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root/"data"))
spec=importlib.util.spec_from_file_location("reviewed",root/"data/build-reviewed-routes.py")
review=importlib.util.module_from_spec(spec); spec.loader.exec_module(review)
p=argparse.ArgumentParser();p.add_argument("workbook",type=Path);args=p.parse_args()
source=openpyxl.load_workbook(args.workbook,read_only=True,data_only=True)
rows=list(source["DEC26(01~17DEC)"].values)
date_checked=date(2026,12,3)
def minutes(depart,arrive):
    return (arrive.astimezone(timezone.utc)-depart.astimezone(timezone.utc)).total_seconds()/60
accepted=rows[3]
assert review.reviewed_operating_row(accepted,"JFK")
code=list(accepted); code[2]="OZ9999"
assert not review.reviewed_operating_row(code,"JFK")
cancelled=list(accepted); cancelled[18]="03DEC CNXL"
assert not review.reviewed_operating_row(cancelled,"JFK")
stopped=list(accepted); stopped[13]="-"
assert not review.reviewed_operating_row(stopped,"JFK")
assert not review.reviewed_operating_row(rows[2],"JFK")
outbound=minutes(review.local_time(rows[3][5],date_checked,"Asia/Seoul"),review.local_time(rows[3][8],date_checked,"America/New_York"))
inbound=minutes(review.local_time(rows[2][5],date_checked,"America/New_York"),review.local_time(rows[2][8],date_checked,"Asia/Seoul"))
assert outbound==860 and inbound==945
winter=review.local_time("1200",date(2026,12,3),"Europe/Paris")
summer=review.local_time("1200",date(2026,7,3),"Europe/Paris")
assert winter.utcoffset().total_seconds()==3600 and summer.utcoffset().total_seconds()==7200
assert review.local_time("2350-1",date_checked,"Pacific/Honolulu").date()==date(2026,12,2)
assert review.local_time("0100+1",date_checked,"Asia/Manila").date()==date(2026,12,4)
print(json.dumps(dict(sheet=source.sheetnames[1],sha256=hashlib.sha256(args.workbook.read_bytes()).hexdigest(),exactThreeDigitOperatingFlight=True,
    fourDigitMarketingCodeRejected=True,markedCancellationRejected=True,missingWeeklyDayRejected=True,reverseDepartureRejected=True,
    actualICNtoJFKMinutes=outbound,actualJFKtoICNMinutes=inbound,parisWinterOffsetHours=1,parisSummerOffsetHours=2,
    syntheticMinusOneDate="2026-12-02",clarkPlusOneDate="2026-12-04"),indent=2))
