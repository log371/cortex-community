"""Read local OpenAI-compatible SSE or Ollama NDJSON and expose only visible text."""
import json
import re
from urllib.request import Request

def packets(response, ollama):
    size=0
    for raw in response:
        size+=len(raw)
        if size>24*1024*1024 or len(raw)>1024*1024:
            raise ValueError('Flux trop long')
        line=raw.decode('utf-8').strip()
        if not line or line.startswith((':','event:','id:','retry:')):
            continue
        if line.startswith('data:'):
            line=line[5:].strip()
        if line=='[DONE]':
            yield '', 'stop'
            return
        data=json.loads(line)
        if not isinstance(data,dict) or data.get('error'):
            raise ValueError('Moteur indisponible')
        if ollama:
            value=data.get('message',{}).get('content')
            reason=data.get('done_reason') or ('stop' if data.get('done') else '')
        else:
            if not data.get('choices'):continue
            choice=data['choices'][0]
            value=(choice.get('delta') or choice.get('message') or {}).get('content')
            reason=choice.get('finish_reason') or ('stop' if 'message' in choice else '')
        yield value if isinstance(value,str) else '',reason
        if reason:return

def consume(response,ollama,emit):
    visible=[]
    buf=''
    hidden=False
    reason='interrupted'
    total=0
    for part,finish in packets(response,ollama):
        total+=len(part)
        if total>180000:raise ValueError('Flux trop long')
        buf+=part
        while buf:
            delim='</think>' if hidden else '<think>'
            i=buf.lower().find(delim)
            if i>=0:
                piece,buf=buf[:i],buf[i+len(delim):]
            else:
                tail=0
                for n in range(1,len(delim)):
                    if buf.lower().endswith(delim[:n]):tail=n
                piece,buf=buf[:len(buf)-tail],buf[len(buf)-tail:]
            if not hidden and piece:
                emit(piece)
                visible.append(piece)
            if i<0:break
            hidden=not hidden
        if finish:
            reason=finish
            break
    if buf and not hidden:
        emit(buf);visible.append(buf)
    return ''.join(visible),reason

def call(opener, base, path, body, emit, headers=None):
    req=Request(base+path,data=json.dumps(body).encode(),headers={**(headers or {}),'Content-Type':'application/json','Accept':'text/event-stream, application/x-ndjson, application/json'})
    with opener.open(req,timeout=600) as response:
        return consume(response,path=='/api/chat',emit)

