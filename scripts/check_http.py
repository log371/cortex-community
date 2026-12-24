"""Exercise a real loopback listener on a disposable vault."""
import base64, http.client, json, os, sys, tempfile, threading
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'app'))
import server
os.umask(0o077)
with tempfile.TemporaryDirectory() as tmp, server.ThreadingHTTPServer(('127.0.0.1',0),server.BrowserHandler) as httpd:
    server.DATA=Path(tmp)/'test'
    server.initialize()
    server.HOST='127.0.0.1:'+str(httpd.server_port)
    httpd.password=server.secrets.token_urlsafe(18)
    auth='Basic '+base64.b64encode(('cortex:'+httpd.password).encode()).decode()
    thread=threading.Thread(target=httpd.serve_forever,daemon=True)
    thread.start()
    try:
        for path,headers,expected in [('/',{},401),('/',{'Authorization':auth},200),('/api/memory',{},403),('/api/memory',{'X-Cortex-Token':server.TOKEN},200)]:
            conn=http.client.HTTPConnection('127.0.0.1',httpd.server_port,timeout=5)
            conn.request('GET',path,headers=headers)
            response=conn.getresponse()
            data=response.read()
            conn.close()
            if response.status!=expected: raise RuntimeError('HTTP '+str(response.status))
            if expected==200 and path=='/api/memory' and json.loads(data)['data']!=server.blank(): raise RuntimeError('Unexpected contents')
        print('OK · HTTP local et coffre temporaire')
    finally:
        httpd.shutdown()
        thread.join(5)
