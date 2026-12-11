"""Sample the two validated listening PIDs without starting another PowerShell VM."""
import ctypes as c
from ctypes import wintypes as w
import sys,json
kernel=c.WinDLL('kernel32',use_last_error=True)
psapi=c.WinDLL('psapi',use_last_error=True)
class Memory(c.Structure):
    _fields_=[('length',w.DWORD),('load',w.DWORD)]+[(name,c.c_ulonglong) for name in ['totalPhys','availPhys','totalPage','availPage','totalVirtual','availVirtual','availExtended']]
class Counters(c.Structure):
    _fields_=[('size',w.DWORD),('faults',w.DWORD)]+[(name,c.c_size_t) for name in ['peakWorking','working','peakPaged','paged','peakNonPaged','nonPaged','pageUse','peakPageUse','private']]
kernel.OpenProcess.argtypes=(w.DWORD,w.BOOL,w.DWORD);kernel.OpenProcess.restype=w.HANDLE
kernel.CloseHandle.argtypes=(w.HANDLE,)
psapi.GetProcessMemoryInfo.argtypes=(w.HANDLE,c.POINTER(Counters),w.DWORD)
kernel.GetProcessTimes.argtypes=(w.HANDLE,)+(c.POINTER(w.FILETIME),)*4
mem=Memory();mem.length=c.sizeof(mem)
if not kernel.GlobalMemoryStatusEx(c.byref(mem)):raise c.WinError(c.get_last_error())
out=[]
for label,pid in zip(['java','mysqld'],map(int,sys.argv[1:])):
    h=kernel.OpenProcess(0x0410,False,pid)
    if not h:raise c.WinError(c.get_last_error())
    try:
        cnt=Counters();cnt.size=c.sizeof(cnt)
        if not psapi.GetProcessMemoryInfo(h,c.byref(cnt),cnt.size):raise c.WinError(c.get_last_error())
        ts=[w.FILETIME() for _ in range(4)]
        if not kernel.GetProcessTimes(h,*[c.byref(t) for t in ts]):raise c.WinError(c.get_last_error())
        elapsed=sum((t.dwHighDateTime<<32)+t.dwLowDateTime for t in ts[2:])/10_000_000
        out.append(dict(Id=pid,ProcessName=label,WorkingSet64=cnt.working,PrivateMemorySize64=cnt.private,CPU=elapsed))
    finally:kernel.CloseHandle(h)
print(json.dumps(dict(freeMiB=round(mem.availPhys/1048576),commitHeadroomMiB=round(mem.availPage/1048576),physicalMemoryLoadPct=mem.load,processes=out)))
