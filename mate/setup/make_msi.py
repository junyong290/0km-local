"""Build a per-user MSI from dotnet publish and a frozen PDF editor using WiX 4."""
from pathlib import Path
import argparse
import hashlib
import subprocess
import uuid
import xml.etree.ElementTree as ET

NS = "http://wixtoolset.org/schemas/v4/wxs"
ET.register_namespace("", NS)
def node(parent, tag, **attrs):
    return ET.SubElement(parent, "{"+NS+"}"+tag, attrs)

def build(app, pdf, output, wix):
    root = ET.Element("{"+NS+"}Wix")
    pkg = node(root,"Package",Name="0km MATE",Manufacturer="0km Studio",Version="4.3.2",Language="1033",Scope="perUser",
               UpgradeCode="D6D003C1-D386-481A-9078-FC018E67F3EE",InstallerVersion="500")
    node(pkg,"MajorUpgrade",Schedule="afterInstallExecute",DowngradeErrorMessage="A newer version of 0km MATE is already installed.")
    node(pkg,"MediaTemplate",EmbedCab="yes",CompressionLevel="high")
    local=node(pkg,"StandardDirectory",Id="LocalAppDataFolder")
    programs=node(local,"Directory",Id="ProgramsDir",Name="Programs")
    install=node(programs,"Directory",Id="INSTALLFOLDER",Name="0km MATE")
    menu=node(pkg,"StandardDirectory",Id="ProgramMenuFolder")
    feature=node(pkg,"Feature",Id="Main",Title="0km MATE",Level="1")
    dirs={"":install}
    def ident(prefix, path):
        return prefix+hashlib.sha256(path.encode()).hexdigest()[:24]
    def directory(path):
        if path not in dirs:
            parent,_,name=path.rpartition("/")
            dirs[path]=node(directory(parent),"Directory",Id=ident("D",path),Name=name)
        return dirs[path]
    paths=[(p,p.relative_to(app).as_posix()) for p in app.rglob("*") if p.is_file() and p.suffix!=".pdb"]
    for p in pdf.rglob("*"):
        rel=p.relative_to(pdf)
        if p.is_file() and "layout" not in rel.parts and "mupdf-devel" not in rel.parts:
            paths.append((p,"pdf/"+rel.as_posix()))
    # Do not turn an old output or runtime data folder into a release.
    for _, rel in paths:
        if (not rel.startswith(("licenses/", "pdf/")) and rel not in ("0kmMate.exe", "example.pdf")) or any(
            word in rel.lower() for word in (".env", "preferences.bin", "document-profile", "google.json",
                                              "jobs.json", "deliveries.json", "client_secret", "trial.bin", ".sqlite")):
            raise ValueError("Unexpected release input: " + rel)
    for p,rel in sorted(paths,key=lambda x:x[1]):
        parent=directory(rel.rpartition("/")[0])
        cid=ident("C",rel)
        comp=node(parent,"Component",Id=cid,Guid=str(uuid.uuid5(uuid.NAMESPACE_URL,"0km-mate/v3/"+rel)))
        fid="MateExe" if rel=="0kmMate.exe" else ident("F",rel)
        node(comp,"File",Id=fid,Source=str(p.resolve()),Name=p.name,KeyPath="yes")
        node(feature,"ComponentRef",Id=cid)
    reg=node(install,"Component",Id="Registration",Guid="D38952C3-4B78-4FB3-BB96-9F1F026F013F")
    key="Software\\Classes\\0kmmate"
    for sub,name,value in [(key,None,"URL:0km MATE"),(key,"URL Protocol",""),(key+"\\shell\\open\\command",None,'"['+'#MateExe]" "0kmmate://open"')]:
        attrs=dict(Root="HKCU",Key=sub,Type="string",Value=value)
        if name:attrs["Name"]=name
        node(reg,"RegistryValue",**attrs)
    node(reg,"RegistryValue",Root="HKCU",Key="Software\\0kmStudio\\0kmMate",Name="Version",Type="string",Value="4.3.2",KeyPath="yes")
    node(reg,"Shortcut",Id="LaunchMate",Directory=menu.get("Id"),Name="0km MATE",Target="[#MateExe]",WorkingDirectory="INSTALLFOLDER")
    node(pkg,"StandardDirectory",Id="StartupFolder")
    node(reg,"RemoveFile",Id="RemoveStartupLink",Directory="StartupFolder",Name="0km MATE.lnk",On="uninstall")
    node(feature,"ComponentRef",Id="Registration")
    output.parent.mkdir(parents=True,exist_ok=True)
    wxs=output.parent/"Mate.wxs"
    ET.ElementTree(root).write(wxs,encoding="utf-8",xml_declaration=True)
    subprocess.run([str(wix),"build",str(wxs),"-arch","x64","-pdbtype","none","-o",str(output)],check=True)

if __name__=="__main__":
    p=argparse.ArgumentParser()
    for item in ("app","pdf","output","wix"):p.add_argument(item,type=Path)
    a=p.parse_args()
    build(a.app,a.pdf,a.output,a.wix)

