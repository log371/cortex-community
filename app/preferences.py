"""Local hardware hints and strictly typed settings. API keys live only in the temporary access gate."""
import ctypes
import functools
import json
import math
import os
import re
import sys
import tempfile
import threading
import time

@functools.lru_cache(maxsize=1)
def hardware():
    info = {"chip": "", "ram": 0}
    if sys.platform == "darwin":
        try:
            sysctl = ctypes.CDLL(None).sysctlbyname
            for key, name, size in (("ram",b"hw.memsize",8),("chip",b"machdep.cpu.brand_string",128)):
                buf=ctypes.create_string_buffer(size)
                length=ctypes.c_size_t(size)
                if sysctl(name,buf,ctypes.byref(length),None,0)==0:
                    info[key]=int.from_bytes(buf.raw,'little')//2**30 if key=='ram' else buf.value.decode('utf-8','replace')
        except (OSError,AttributeError,ValueError):
            pass
    if sys.platform.startswith("linux"):
        import platform
        info["chip"]=platform.machine()
        try: info["ram"]=round(os.sysconf("SC_PHYS_PAGES")*os.sysconf("SC_PAGE_SIZE")/2**30)
        except (ValueError,OSError): pass
    return info

PORTS={"lmstudio":1234,"omlx":8000,"mlx":8080,"ollama":11434,"llamacpp":9931,"openai":8081}

def model_id(engine,model):
    if not isinstance(model,str) or not model.strip() or len(model)>300 or re.search(r'cloud|://|[\x00-\x1f\x7f]',model,re.I):
        raise ValueError("Sélectionne un modèle local.")
    if engine=='embedded' and not model.lower().endswith('.gguf'):
        raise ValueError('Sélectionne un fichier GGUF.')
    if engine=='mlx' and model!='default_model':
        raise ValueError("MLX LM utilise exclusivement le modèle lancé sous l’alias default_model.")
    return model.strip()

def check_port(port):
    if type(port) is not int or not 1024<=port<=65535:
        raise ValueError("Choisis un port local entre 1 024 et 65 535.")
    return port

def defaults():
    big=hardware()['ram']>=48
    return dict(engine="lmstudio",ports=dict(PORTS),favorites={},minutes=30,temperature=0.15,topP=0.9,context=32768 if big else 16384,
                ceiling=8192 if big else 4096,limit=8,style="evidence",multi=True,
                ram=0,weights=0,kv=0,reserve=10 if big else 8,scope="all")

CHOICES=dict(engine=(*PORTS,'embedded'),minutes=(5,15,30,60),limit=(4,8,12,16),
             style=('evidence','decision','lab','opposition'),
             scope=('pack','collection','all','carnet','external','manuals','documents','verified','no-ai'))
RANGES=dict(temperature=(0,1.5),topP=(.05,1),context=(2048,262144),ceiling=(128,32768),
            ram=(0,1024),reserve=(2,256),weights=(0,1000),kv=(0,8192))
def checked(values):
    out=defaults()
    if not isinstance(values,dict) or not values.keys()<=out.keys():
        raise ValueError("Réglages inconnus.")
    for key,v in values.items():
        lo,hi=RANGES.get(key,(0,0))
        if key in ("ports","favorites"):
            if not isinstance(v,dict) or not v.keys()<=PORTS.keys():
                raise ValueError("Profil de connexion inconnu.")
            for engine,val in v.items():
                out[key][engine]=check_port(val) if key=="ports" else model_id(engine,val)
            continue
        if key in CHOICES:
            valid=type(v) is type(out[key]) and v in CHOICES[key]
        elif key in RANGES:
            valid=type(v) in ((int,float) if key in ('temperature','topP','weights','kv') else (int,)) and lo<=v<=hi and math.isfinite(v)
        else:
            valid=type(v) is bool
        if not valid:
            raise ValueError("Réglage invalide · "+key)
        out[key]=v
    if out["context"]-out["ceiling"]<1024:
        raise ValueError("Réserve au moins 1 024 tokens pour les consignes et les extraits.")
    return out

def load(folder):
    try:
        return checked(json.loads((folder/'reglages-v2.json').read_text(encoding="utf-8")))
    except (OSError,ValueError):
        return defaults()

def save(folder,values):
    cfg=checked(values)
    with tempfile.NamedTemporaryFile(dir=folder,mode="w",delete=False) as f:
        json.dump(cfg,f)
    os.replace(f.name,folder/'reglages-v2.json')
    return cfg

class Gate:
    """One local endpoint per session. A change of port requires new consent."""
    def __init__(self):
        self.lock=threading.Lock()
        self._reset()
    def _reset(self):
        if getattr(self,"_purge",None) is not None:
            self._purge.cancel()
        self._purge=None
        self.until=0
        self.wall_until=0
        self.engine=''
        self.port=0
        self._key=''
    def set(self,engine,port=None,key='',minutes=30):
        if engine=='':
            with self.lock:self._reset()
            return
        if engine not in CHOICES['engine'] or type(minutes) is not int or minutes not in CHOICES['minutes']:
            raise ValueError("Moteur ou durée inconnus.")
        if engine=='embedded':
            if port is not None or key:raise ValueError('Le moteur intégré utilise un canal privé.')
            value=0
        else:value=PORTS[engine] if port is None else check_port(port)
        if not isinstance(key,str) or not re.fullmatch(r'[!-~]{0,2048}',key):
            raise ValueError("Clé locale invalide.")
        with self.lock:
            self._reset()
            self.engine=engine
            self.port=value
            self._key=key
            self.until=time.monotonic()+minutes*60
            self.wall_until=time.time()+minutes*60
            if key:
                # A session key should not be retained until the next API call.
                self._purge=threading.Timer(minutes*60,self._expire)
                self._purge.daemon=True
                self._purge.start()
    def _expire(self):
        with self.lock:
            if self._purge is threading.current_thread():
                self._reset()
    def _left(self):
        remaining=max(0,int(min(self.until-time.monotonic(),self.wall_until-time.time())))
        if not remaining:self._reset()
        return remaining
    def status(self):
        with self.lock:
            left=self._left()
            return dict(engine=self.engine,port=self.port,seconds=left,authenticated=bool(self._key))
    def require(self,engine,model=None):
        if engine not in CHOICES['engine']:
            raise ValueError("Moteur inconnu.")
        if model is not None:model_id(engine,model)
        with self.lock:
            if not self._left() or self.engine!=engine:
                raise ValueError("Moteur verrouillé. Autorise ce profil depuis l’atelier RAG.")
            return self.port,({'Authorization':'Bearer '+self._key} if self._key else {})
