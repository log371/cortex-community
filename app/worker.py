"""CORTEX private child process. The only secret is returned through a Finder-owned pipe."""
import sys
import os

stage = "PY"
def launch(check):
    global stage
    from pathlib import Path
    import threading
    import tempfile
    import json
    os.umask(0o077)
    stage = "IMPORT"
    if not check: print("STAGE IMPORT",flush=True)
    sys.path.insert(0,str(Path(__file__).resolve().parent))
    import localcore
    import server
    server.NATIVE=True
    server.MODEL.active=True
    if check:
        sandbox=tempfile.TemporaryDirectory(prefix="cortex-check-")
        server.DATA=Path(sandbox.name)
    stage="ASSETS"
    if not check: print("STAGE ASSETS",flush=True)
    files=("phone.css","phone.js","mobile/mobile.js","mobile/mobile.css","mobile/index.html","mobile/app.webmanifest","mobile/sw.js","local.js","local.css","collection.json","hub.js","hub.css","profile.js","profile.css","bridge.js","bridge.css","graph.js","suggestions.js",
           "edition.css","graph.css","vault.css","studio.css","v2.css","engines_book.json","index.html","rag.js","v2.js","vault.js","edition.js","cartographie-x20.json","manuals.json","external.json","vendor/d3.v7.min.js")
    if not all((server.ROOT/name).is_file() and (server.ROOT/name).stat().st_size for name in files):
        raise FileNotFoundError()
    stage="VAULT"
    if not check: print("STAGE VAULT",flush=True)
    server.initialize()
    if check:
        stage="CATALOG"
        if server.macbook.catalogue() or server.persona.seed() or server.read_library()['entries'] or server.read()['data']!=server.blank():
            raise ValueError()
    stage="BIND"
    if not check: print("STAGE BIND",flush=True)
    with server.ThreadingHTTPServer(("127.0.0.1",0),localcore.PrivateHandler) as httpd:
        server.HOST=f"127.0.0.1:{httpd.server_port}"
        if check:
            sandbox.cleanup()
            print("OK 2.2.3 · Python, SQLite, ressources et écoute locale",flush=True)
            return
        sys.addaudithook(localcore.network_guard)
        stage="SERVE"
        def watch():
            # Only the native file chooser and system confirmation can send launch commands.
            try:
                for raw in sys.stdin.buffer:
                    if len(raw)>16384:continue
                    try:
                        cmd=json.loads(raw)
                        if not isinstance(cmd,dict):continue
                        if server.MODEL.status()['stage'] not in ('idle','error'):continue
                        server.GATE.set('')
                        server.MODEL.launch(cmd)
                    except (ValueError,TypeError,KeyError,OSError):
                        server.MODEL.update('error',message='Commande locale refusée. Vérifie la sélection.')
            finally:
                server.PHONE.stop()
                server.MODEL.stop(wait=True)
                httpd.shutdown()
        threading.Thread(target=watch,daemon=True,name='app-lifetime').start()
        print('READY',httpd.server_port,server.TOKEN,flush=True)
        try:httpd.serve_forever(poll_interval=.2)
        finally:
            server.PHONE.stop()
            server.MODEL.stop(wait=True)

if __name__=="__main__":
    try:
        if sys.argv[1:]==["--check"]:
            launch(True)
        elif sys.argv[1:]==["--private"] and not sys.stdout.isatty() and not sys.stdin.isatty():
            launch(False)
        else:
            raise SystemExit(2)
    except Exception as exc:
        # Never include paths, vault contents, API tokens, prompts or raw exception messages.
        code=getattr(exc,'sqlite_errorcode',None) or getattr(exc,'errno',None) or 0
        print("FAIL",stage,type(exc).__name__,code,flush=True)
        raise SystemExit(1)

