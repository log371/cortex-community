import json, os, sys, tempfile, unittest, re, subprocess, shutil, base64
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

APP=Path(__file__).resolve().parents[1]/'app'
sys.path.insert(0,str(APP))
import server, preferences, macbook, persona, knowledge, rag, localcore

class Core(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.old=server.DATA
        self.mask=os.umask(0o077)
        server.DATA=Path(self.tmp.name)/'vault'
        server.initialize()
    def tearDown(self):
        server.DATA=self.old
        os.umask(self.mask)
        self.tmp.cleanup()
    def note(self, ident='test-1', private=False):
        return dict(id=ident,title='Orchidée',body='Orchidée et photosynthèse',type='Connaissance',domain='Transversal',state='À examiner',source='Fixture synthétique',next='',created='2000-01-01',updated='2000-01-01',links=[],private=private)
    def put(self, notes):
        return server.write(0,{**server.blank(),'entries':notes})
    def preview(self, question, revision=0):
        def deny(*a,**kw): raise AssertionError('Aucun appel modèle attendu')
        return rag.run(dict(revision=revision,question=question,preview=True,scope='all'),rag.Cache(),server.connect,server.DATA,deny,server.LOCK)
    def test_empty_database(self):
        self.assertEqual(server.read(),dict(revision=0,data=server.blank()))
        server.initialize()
        self.assertEqual(server.read()['revision'],0)
        self.assertEqual(server.search_memory({'q':['orchidée']})['total'],0)
    def test_empty_resources(self):
        self.assertEqual(server.read_library(),server.blank())
        self.assertEqual(macbook.catalogue(),[])
        self.assertEqual(persona.seed(),[])
        self.assertEqual(knowledge.catalog(),[])
        self.assertEqual(preferences.defaults()['favorites'],{})
        self.assertEqual(preferences.defaults()['scope'],'all')
    def test_no_rag_sources_without_documents(self):
        self.assertEqual(self.preview('Orchidée')['sources'],[])
    def test_revision_persistence_and_conflict(self):
        self.assertEqual(self.put([self.note()]),1)
        self.assertIsNone(server.write(0,server.blank()))
        server.initialize()
        self.assertEqual(server.read()['data']['entries'][0]['id'],'test-1')
        with server.connect() as c:
            self.assertEqual(c.execute('SELECT revision FROM history').fetchone(),(0,))
    def test_document_import_and_deduplication(self):
        files=[dict(name='fixture.txt',content_base64=base64.b64encode('Orchidée : photosynthèse et lumière.'.encode()).decode())]
        preview=server.documents.preview(files,server.blank())
        self.assertFalse(preview['errors'])
        self.assertEqual(server.read()['revision'],0)
        req=dict(revision=0,documents=preview['documents'])
        result=server.import_documents(req)
        self.assertEqual((result['imported'],result['revision']),(1,1))
        result=server.import_documents({**req,'revision':1})
        self.assertEqual((result['skipped'],result['revision']),(1,1))
        self.assertTrue(self.preview('Orchidée',1)['sources'])
    def test_search(self):
        self.put([self.note()])
        self.assertEqual(server.search_memory({'q':['orchidée']})['total'],1)
    def test_rag_preview_excludes_private(self):
        self.put([self.note('public'),self.note('private',True)])
        sources=self.preview('Orchidée',1)['sources']
        self.assertTrue(sources)
        self.assertNotIn('"private"',json.dumps(sources))
    def test_vault_isolation(self):
        self.put([self.note()])
        server.DATA=Path(self.tmp.name)/'second'
        server.initialize()
        self.assertEqual(server.read()['data'],server.blank())
    def test_permissions_and_symlink(self):
        self.assertEqual(server.DATA.stat().st_mode & 0o777,0o700)
        self.assertEqual((server.DATA/'memory.sqlite3').stat().st_mode & 0o777,0o600)
        alias=Path(self.tmp.name)/'alias';alias.symlink_to(server.DATA)
        with self.assertRaises(PermissionError): server.protect_data(alias)
    def test_personal_path_refused(self):
        with self.assertRaises(PermissionError): server.protect_data(Path.home()/'.cortex-local')
    def test_gate_locked(self):
        with self.assertRaises(ValueError): server.endpoint('lmstudio')
    def test_http_auth(self):
        def req(headers):
            req=SimpleNamespace(headers=headers)
            req.allowed=lambda:server.Handler.allowed(req)
            return server.Handler.auth(req)
        host=server.HOST
        self.assertTrue(req({'Host':host,'X-Cortex-Token':server.TOKEN}))
        self.assertFalse(req({'Host':host,'X-Cortex-Token':'wrong'}))
        self.assertFalse(req({'Host':host,'Origin':'https://example.invalid','X-Cortex-Token':server.TOKEN}))
        self.assertFalse(req({'Host':'example.invalid','X-Cortex-Token':server.TOKEN}))
    def test_native_bootstrap_auth(self):
        self.assertFalse(localcore.launch_permitted('/',{},server.TOKEN))
        self.assertTrue(localcore.launch_permitted('/',{'X-Cortex-Launch':server.TOKEN},server.TOKEN))
    def test_no_embedded_personal_markers(self):
        markers=re.compile(r'/Users/|/home/[^/]+/|BEGIN (?:RSA |OPENSSH )?PRIVATE KEY|github_pat_[A-Za-z0-9_]{30,}',re.I)
        for p in APP.rglob('*'):
            if p.suffix in ('.py','.js','.html','.json','.jsonl') and 'vendor' not in p.parts:
                self.assertIsNone(markers.search(p.read_text()),p.name)
    @unittest.skipUnless(shutil.which('node'),'Node absent (contrôle JS requis avant publication)')
    def test_javascript_syntax(self):
        for p in APP.rglob('*.js'):
            subprocess.run(['node','--check',str(p)],check=True,capture_output=True)
        html=(APP/'index.html').read_text()
        for s in re.findall(r'<script[^>]*>(.*?)</script>',html,re.S):
            if s.strip(): subprocess.run(['node','--check','-'],input=s,text=True,check=True,capture_output=True)
    @unittest.skipUnless(shutil.which('node'),'Node absent')
    def test_boot_no_implicit_write(self):
        html=(APP/'index.html').read_text()
        boot=re.search(r'async function boot\(\) \{.*?(?=      let locateId)',html,re.S).group()
        js=boot+'''
const assert=require('node:assert/strict');
let db,revision,libraryData,libraryMessage,blocked,saveCalls=0;
let memory={revision:0,data:null};
async function api(path,body){assert.equal(body,undefined);return path==='memory'?memory:{data:{entries:[]}}}
function status(){} function render(){} function save(){saveCalls++}
(async()=>{await boot();assert.deepEqual(db,{version:1,entries:[],focus:[],profile:[]});assert.equal(saveCalls,0);memory={revision:3,data:{entries:[{id:'fixture'}]}};await boot();assert.deepEqual(db,memory.data);assert.equal(revision,3);assert.equal(saveCalls,0);assert.ok(!blocked)})().catch(e=>{console.error(e);process.exit(1)});
'''
        subprocess.run(['node','-e',js],check=True,capture_output=True)
if __name__=='__main__': unittest.main()
