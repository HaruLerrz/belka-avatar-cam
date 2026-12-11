"""Isolated PR5 startup benchmark. Never launch the installed profile.
Defaults hidden. Runtime/fixture must be generated in an owned fresh round; never pass an installed user profile.
No camera/output-start calls. Fresh profile means new Chromium state, not cold OS cache.
"""
import argparse, hashlib, json, os, queue, shutil, subprocess, threading, time
from pathlib import Path

from guards import beneath, sha, no_links, owned_round, owned_stage, validate_fixture

def run_one(exe, stage, scenario, ordinal, condition, logs, timeout, hidden):
    token=f"{scenario}-{ordinal}-{condition}"
    env={k:v for k,v in os.environ.items() if k not in ("ELECTRON_RUN_AS_NODE","BELKA_TEST_USER_DATA","BELKA_SMOKE")}
    env.update(BELKA_STARTUP_TRACE="1", BELKA_BENCH_SCENARIO=scenario, BELKA_BENCH_EXIT="1",
               BELKA_OBSERVER_MAIN=str(stage/"resources/app/dist/main.cjs"),
               BELKA_OBSERVER_MAIN_SHA256=sha(stage/"resources/app/dist/main.cjs"))
    if hidden: env["BELKA_SMOKE"]="1"
    started=time.perf_counter()
    process=subprocess.Popen([str(exe)],cwd=stage,env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,
                             text=True,encoding="utf-8",errors="replace",bufsize=1,creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
    messages=queue.Queue(maxsize=2048)
    def read(stream,kind):
        for line in iter(lambda:stream.readline(16385), ""): messages.put((kind,line.rstrip("\r\n"),time.perf_counter()-started))
    readers=[threading.Thread(target=read,args=(stream,kind),daemon=True)
             for stream,kind in ((process.stdout,"stdout"),(process.stderr,"stderr"))]
    for thread in readers: thread.start()
    events=[]; raw=[]; expired=False; raw_bytes=0; event_overflow=False
    try:
        while process.poll() is None or not messages.empty() or any(t.is_alive() for t in readers):
            if not expired and process.poll() is None and time.perf_counter()-started>timeout:
                expired=True
                # Exact subprocess PID owned by this run. No user process discovery/termination.
                subprocess.run(["taskkill","/PID",str(process.pid),"/T","/F"],capture_output=True,creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0),timeout=15)
            try:
                kind,line,received=messages.get(timeout=.1)
                if raw_bytes<200000:
                    raw.append({"stream":kind,"receivedMs":round(received*1000,3),"line":line[:16000]});raw_bytes+=len(line[:16000])
                for prefix in ("BELKA_BENCH ","BELKA_STARTUP "):
                    if line.startswith(prefix):
                        try: event=json.loads(line[len(prefix):])
                        except json.JSONDecodeError: continue
                        if not isinstance(event,dict):continue
                        if len(events)>=10000:event_overflow=True
                        else:events.append({"channel":prefix.strip(),"receivedMs":round(received*1000,3),**event})
            except queue.Empty: pass
    finally:
        if process.poll() is None:
            # Cleanup is limited to the Popen PID created immediately above.
            try:
                subprocess.run(["taskkill","/PID",str(process.pid),"/T","/F"],capture_output=True,creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0),timeout=15)
            finally:
                if process.poll() is None:process.kill()
                process.wait(timeout=15)
    elapsed=round((time.perf_counter()-started)*1000,3)
    result={"scenario":scenario,"trial":ordinal,"profileCondition":condition,"osPageCache":"NOT_CONTROLLED",
            "visibility":"hidden" if hidden else "visible","exitCode":process.wait(),"timeout":expired,"eventOverflow":event_overflow,"elapsedMs":elapsed,"events":events}
    (logs/(token+".raw.json")).write_text(json.dumps(raw,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    names={e.get("event") for e in events}
    required={"first-js","electron-ready","window-created","ui-interactive","probe-complete"}
    if not hidden: required.add("first-window-visible")
    if hidden and "first-window-visible" in names: raise ValueError("Hidden run unexpectedly displayed a window")
    if scenario=="complete": required|={"avatar-preview","start-output-enabled"}
    result["accepted"]=not expired and not event_overflow and result["exitCode"]==0 and required<=names
    result["missingEvents"]=sorted(required-names)
    (logs/(token+".json")).write_text(json.dumps(result,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    return result

def main():
    p=argparse.ArgumentParser(description=__doc__)
    for name in ("round","stage","dist","fixture","fixture_receipt"): p.add_argument("--"+name.replace("_","-"),required=True,type=Path)
    p.add_argument("--observer",type=Path,default=Path(__file__).resolve().parent/"observer-entry.cjs")
    p.add_argument("--renderer-probe",type=Path,default=Path(__file__).resolve().parent/"observer-renderer.js")
    visibility=p.add_mutually_exclusive_group()
    visibility.add_argument("--hidden",dest="hidden",action="store_true",help="Default: hidden; no physical/visible UI acceptance")
    visibility.add_argument("--visible",dest="hidden",action="store_false",help="Requires explicit user permission and --allow-visible-foreground")
    p.set_defaults(hidden=True)
    p.add_argument("--allow-visible-foreground",action="store_true",help="Only supply after the user explicitly authorized this visible test")
    p.add_argument("--label",required=True)
    p.add_argument("--trials",type=int,default=3)
    p.add_argument("--timeout",type=int,default=70)
    a=p.parse_args()
    if not all(p.is_absolute() for p in (a.round,a.stage,a.dist,a.fixture,a.fixture_receipt,a.observer,a.renderer_probe)):raise ValueError("Explicit absolute paths required")
    if os.name!="nt": raise ValueError("Windows-only launcher; no cross-platform GUI execution")
    if not a.label.isascii() or not a.label.replace("-","").isalnum() or len(a.label)>60 or not 1<=a.trials<=10 or not 10<=a.timeout<=180: raise ValueError("Invalid bounded run")
    if not a.hidden and not a.allow_visible_foreground: raise ValueError("Visible tests require explicit user permission and --allow-visible-foreground")
    r,_=owned_round(a.round);stage,_=owned_stage(r,a.stage)
    fixture=validate_fixture(r,a.fixture,a.fixture_receipt)
    for source,known in ((a.observer,"observer-entry.cjs"),(a.renderer_probe,"observer-renderer.js")):
        if sha(no_links(source))!=sha(Path(__file__).parent/known):raise ValueError("Only the tracked observer bytes or identical round copies are accepted")
    dist=no_links(a.dist)
    for folder,dirs,files in os.walk(dist,followlinks=False):
        for name in [*dirs,*files]:no_links(Path(folder)/name)
    if not (dist/"main.cjs").is_file() or not (dist/"renderer/renderer.js").is_file():raise ValueError("Explicit built dist required")
    if (stage/"data").exists(): raise ValueError("Preserve existing benchmark data; do not overwrite")
    logs=beneath(r,r/("runs-"+a.label))
    logs.mkdir()
    app=stage/"resources/app";dest=beneath(stage,app/"dist")
    if dest.exists():
        for f in dest.rglob("*"):
            if f.is_symlink() or getattr(f.lstat(),"st_file_attributes",0)&0x400: raise ValueError("Linked payload refused")
        shutil.rmtree(dest)
    shutil.copytree(a.dist,dest,ignore=shutil.ignore_patterns("*.benchmark-original"))
    shutil.copy2(a.observer,app/"observer-entry.cjs")
    renderer=dest/"renderer/renderer.js"
    with renderer.open("rb") as f: renderer_original=f.read()
    renderer.write_bytes(a.renderer_probe.read_bytes()+b"\n"+renderer_original)
    original_package=json.loads((app/"package.json").read_text(encoding="utf-8-sig"))
    original_package["main"]="observer-entry.cjs"
    (app/"package.json").write_text(json.dumps(original_package),encoding="utf-8")
    exe=stage/"Belka Avatar Cam.exe"
    summary={"schemaVersion":1,"label":a.label,"stageMarkerSha256":sha(stage/"BENCHMARK-OWNED.json"),"runtimeExeBytes":exe.stat().st_size,"runtimeExeSha256":sha(exe),
             "inputMainSha256":sha(a.dist/"main.cjs"),"inputRendererSha256":hashlib.sha256(renderer_original).hexdigest(),
             "observerSha256":sha(a.observer),"rendererProbeSha256":sha(a.renderer_probe),
             "firstJsDefinition":"First diagnostic JS statement before requiring product main; launcher-to-firstJs includes native/V8/bootstrap/observer overhead",
             "coldDefinition":"Fresh app profile; OS page cache/antivirus/reboot NOT_CONTROLLED",
             "visibility":"hidden" if a.hidden else "visible","syntheticSavedAtlas":True,"fixtureReceiptSha256":sha(a.fixture_receipt),"publicSourceSha256":fixture["source"]["sha256"],"visiblePermissionAsserted":bool(a.allow_visible_foreground),"noCameraOrOutputStart":True,"runs":[]}
    profiles=r/("profiles-"+a.label);profiles.mkdir()
    for scenario in ("empty","complete"):
        for ordinal in range(1,a.trials+1):
            data=stage/"data"
            if scenario=="complete": shutil.copytree(a.fixture,data)
            else: data.mkdir()
            for condition in ("fresh","warm"):
                result=run_one(exe,stage,scenario,ordinal,condition,logs,a.timeout,a.hidden)
                summary["runs"].append(result)
                (logs/"SUMMARY.json").write_text(json.dumps(summary,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
                milestones={e.get("event"):e.get("receivedMs") for e in result["events"] if e.get("channel")=="BELKA_BENCH"}
                print(json.dumps({"label":a.label,"scenario":scenario,"trial":ordinal,"condition":condition,
                                  "accepted":result["accepted"],"missing":result["missingEvents"],"milestonesMs":milestones}),flush=True)
            preserved=beneath(r,profiles/f"{scenario}-{ordinal}")
            if preserved.exists(): raise ValueError("Never overwrite prior profile")
            data.rename(preserved)
    if not all(x["accepted"] for x in summary["runs"]): raise SystemExit(2)
if __name__=="__main__": main()
