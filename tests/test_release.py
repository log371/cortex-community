import base64, io, json, sys, unittest
from types import SimpleNamespace
from pathlib import Path
root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root/'app'))
import server, companion

class Release(unittest.TestCase):
    def http(self, password=None):
        headers='Host: '+server.HOST+'\r\n'
        if password is not None:
            headers+='Authorization: Basic '+base64.b64encode(('cortex:'+password).encode()).decode()+'\r\n'
        request=io.BytesIO(('GET /?rag=1 HTTP/1.1\r\n'+headers+'\r\n').encode())
        response=io.BytesIO()
        class Connection:
            def makefile(self,*args):return request
            def sendall(self,data):response.write(data)
        server.BrowserHandler(Connection(),('127.0.0.1',1234),SimpleNamespace(password='fixture'))
        return response.getvalue()
    def test_browser_rejects_missing_and_wrong_password(self):
        for value in (None,'invalid'):
            response=self.http(value)
            self.assertIn(b'401 Unauthorized',response)
            self.assertNotIn(server.TOKEN.encode(),response)
    def test_browser_authorized(self):
        response=self.http('fixture')
        self.assertIn(b'200 OK',response)
        self.assertIn(server.TOKEN.encode(),response)
    def test_assets(self):
        names=(root/'scripts/assets.txt').read_text().splitlines()
        self.assertEqual(names,sorted(str(f.relative_to(root/'app')) for f in (root/'app').rglob('*') if f.is_file() and '__pycache__' not in f.parts))
        for name in names:
            self.assertNotRegex(name,r'(?i)(sqlite|\.env|\.pem|\.key|reglages-v2|\.zip)')
    def test_mobile_isolation(self):
        entries=[dict(id=k,title=k,body=k,source='',next='',created='',updated='',type='Projet',domain='Transversal',private=k=='secret',state='Archivé' if k=='old' else 'En cours',links=['secret','old']) for k in ('visible','secret','old')]
        app=SimpleNamespace(read=lambda:dict(revision=1,data=dict(entries=entries,focus=['secret','old','visible'])))
        for op in ('home','search','detail'):
            data=json.dumps(companion.memory(app,op,{'id':'visible'}))
            self.assertIn('visible',data)
            self.assertNotIn('secret',data)
            self.assertNotIn('old',data)
        with self.assertRaises(companion.Refused): companion.memory(app,'detail',{'id':'secret'})
