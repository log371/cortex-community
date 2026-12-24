"""One source for the in-app pack and the independent Markdown/JSONL archive."""
from datetime import date
import hashlib
import json
from pathlib import Path
import zipfile

ROOT=Path(__file__).resolve().parent
CHAPTERS=json.loads((ROOT/'collection.json').read_text(encoding='utf-8'))
PREFIX='atlas-v1-'

def key(chapter,number):
    return PREFIX+chapter['id']+'-%02d'%number

def catalog():
    return [dict(id=c['id'],title=c['title'],project=c['project'],refs=c['refs'],
                 cards=[dict(id=key(c,n),title=t,body=b,next=a) for n,(t,b,a) in enumerate(c['cards'],1)]) for c in CHAPTERS]

def selected(ids,entries):
    if (type(ids) is not list or not ids or len(ids)>len(CHAPTERS)
            or any(type(i) is not str for i in ids) or len(set(ids))!=len(ids)
            or set(ids)-{c['id'] for c in CHAPTERS}):
        raise ValueError('Choisis au moins un chapitre du pack.')
    targets={e['id'] for e in entries if e['type'] in ('Projet','Vision','Hypothèse','Connaissance','Observation')
             and e['state']!='Archivé' and not e.get('private')}
    today=date.today().isoformat()
    additions=[]
    for c in CHAPTERS:
        if c['id'] not in ids:continue
        source='Pack CORTEX · '+c['title']+' · Synthèse IA à examiner\nRepères du chapitre\n'+'\n'.join(' · '.join(r) for r in c['refs'])
        for n,(t,b,a) in enumerate(c['cards'],1):
            links=([c['project']] if c['project'] in targets else [])
            if n>1:links.append(key(c,n-1))
            additions.append(dict(id=key(c,n),title=t,body=b,next=a,source=source,domain=c['domain'],
                                  links=links,type='Connaissance',state='À examiner',created=today,updated=today))
    return additions

def archive():
    base=ROOT.parent.parent/'CORTEX-Connaissances-FR-v1.zip'
    entries={}
    index=[]
    for c in catalog():
        pages=[]
        for item in c['cards']:
            pages.append('## '+item['title']+'\n\n'+item['body']+'\n\nÀ essayer · '+item['next'])
            index.append(dict(id=item['id'],title=item['title'],text=item['title']+'\n\n'+item['body']+'\n\n'+item['next'],
                              chapter=c['title'],project=c['project'],references=c['refs'],status='Synthèse IA à examiner'))
        pages.append('## Repères du chapitre\n\n'+'\n'.join('- '+t+' · '+u for t,u in c['refs']))
        entries['Chapitres/'+c['id'][1:]+' - '+c['title']+'.md']='# '+c['title']+'\n\nPack CORTEX · Synthèses IA à examiner\n\n'+'\n\n'.join(pages)+'\n'
    entries['Pour un autre RAG/cortex-fr-v1.jsonl']=''.join(json.dumps(i,ensure_ascii=False)+'\n' for i in index)
    entries["LIRE-MOI.txt"]="CORTEX Community — corpus facultatif, à importer volontairement.\n"
    entries['SHA256SUMS.txt']=''.join(hashlib.sha256(v.encode()).hexdigest()+'  '+k+'\n' for k,v in entries.items())
    with zipfile.ZipFile(base,'w',zipfile.ZIP_DEFLATED) as z:
        for name,value in entries.items():z.writestr('CORTEX Connaissances/'+name,value)
    with zipfile.ZipFile(base) as z:assert z.testzip() is None
    print(base,len(index),sum(len(i['text'].split()) for i in index),'mots')

if __name__=='__main__':archive()
