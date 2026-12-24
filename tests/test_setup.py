import io, json, sys, unittest, tempfile, os
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'app'))
import server, localcore

class Setup(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.old=server.DATA
        self.mask=os.umask(0o077)
        server.DATA=Path(self.temp.name)/'empty'
        server.initialize()
    def tearDown(self):
        server.GATE.set('')
        server.DATA=self.old
        os.umask(self.mask)
        self.temp.cleanup()
    def request(self,path,body=None,auth=True):
        raw=json.dumps(body).encode() if body is not None else b''
        headers=['Host: '+server.HOST,'Content-Type: application/json','Content-Length: '+str(len(raw))]
        if auth: headers+=['X-Cortex-Launch: '+server.TOKEN,'X-Cortex-Token: '+server.TOKEN]
        buf=io.BytesIO((('POST' if raw else 'GET')+' '+path+' HTTP/1.1\r\n'+'\r\n'.join(headers)+'\r\n\r\n').encode()+raw)
        out=io.BytesIO()
        class Connection:
            def makefile(self,*args):return buf
            def sendall(self,data):out.write(data)
        localcore.PrivateHandler(Connection(),('127.0.0.1',1234),None)
        hdr,data=out.getvalue().split(b'\r\n\r\n',1)
        return int(hdr.split()[1]),json.loads(data) if b'application/json' in hdr else data
    def test_first_launch_and_resources(self):
        import re
        self.assertEqual(self.request('/',auth=False)[0],403)
        status,body=self.request('/')
        self.assertEqual(status,200)
        self.assertIn(server.TOKEN.encode(),body)
        self.assertIn(b'communityWelcome()',body)
        assets=re.findall(r'(?:src|href)="(/[^"]+)"',body.decode())
        self.assertIn('/welcome.js',assets)
        for url in assets:self.assertEqual(self.request(url)[0],200,url)
    def test_save_and_restart(self):
        cfg=self.request('/api/settings')[1]
        self.assertFalse(cfg['configured'])
        self.assertEqual(self.request('/api/settings',{**cfg['settings'],'engine':'ollama'})[0],200)
        server.initialize()
        updated=self.request('/api/settings')[1]
        self.assertTrue(updated['configured'])
        self.assertEqual(updated['settings']['engine'],'ollama')
        self.assertEqual(server.read()['data'],server.blank())
    def test_local_discovery_and_revoke(self):
        self.assertEqual(self.request('/api/access',dict(engine='ollama'))[0],400)
        self.assertEqual(self.request('/api/access',dict(engine='ollama',allow=True,minutes=5))[0],200)
        class Response(io.BytesIO):pass
        with patch.object(server.OPENER,'open',return_value=Response(b'{"models":[{"name":"test-model"}]}')) as op:
            code,r=self.request('/api/models',dict(engine='ollama'))
            self.assertEqual(code,200)
            self.assertEqual(r['models'],['test-model'])
            self.assertEqual(op.call_args.args[0].full_url,'http://127.0.0.1:11434/api/tags')
        self.assertEqual(self.request('/api/access',dict(engine=''))[0],200)
        self.assertEqual(self.request('/api/models',dict(engine='ollama'))[0],400)
    def test_no_token(self):
        self.assertEqual(self.request('/api/settings',auth=False)[0],403)
        self.assertEqual(self.request('/api/settings',{},False)[0],403)
    @unittest.skipUnless(__import__('shutil').which('node'),'Node absent')
    def test_wizard(self):
        import subprocess
        subprocess.run(['node',str(Path(__file__).with_name('welcome.cjs'))],check=True)
    @unittest.skipUnless(__import__('shutil').which('node'),'Node absent')
    def test_community_navigation_demo_and_status(self):
        import subprocess
        subprocess.run(['node',str(Path(__file__).with_name('community.cjs'))],check=True)
