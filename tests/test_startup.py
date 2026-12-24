import os, subprocess, sys, tempfile, unittest
from pathlib import Path
APP=Path(__file__).resolve().parents[1]/'app'
class Startup(unittest.TestCase):
    def launch(self,broken):
        with tempfile.TemporaryDirectory() as temp:
            vault=Path(temp)/'vault'
            if broken:vault.write_text('fixture')
            script="""
import runpy,sys,threading
sys.path.insert(0,sys.argv[1])
import server
class Local:
    server_port=12345
    def __init__(self,*args): self.stop=threading.Event()
    def __enter__(self):return self
    def __exit__(self,*args):pass
    def serve_forever(self,**kw): self.stop.wait(2)
    def shutdown(self):self.stop.set()
server.ThreadingHTTPServer=Local
sys.argv=[sys.argv[1]+'/worker.py','--private']
runpy.run_path(sys.argv[0],run_name='__main__')
"""
            return subprocess.run([sys.executable,'-IBS','-c',script,str(APP)],env={**os.environ,'HOME':temp,'CORTEX_COMMUNITY_DATA':str(vault)},capture_output=True,input='',text=True,timeout=8)
    def test_progress_and_ready(self):
        result=self.launch(False)
        self.assertEqual(result.returncode,0)
        lines=result.stdout.splitlines()
        self.assertEqual(lines[:4],['STAGE IMPORT','STAGE ASSETS','STAGE VAULT','STAGE BIND'])
        self.assertTrue(lines[4].startswith('READY 12345 '))
    def test_vault_failure(self):
        result=self.launch(True)
        self.assertEqual(result.returncode,1)
        self.assertTrue(result.stdout.splitlines()[-1].startswith('FAIL VAULT FileExistsError'))
