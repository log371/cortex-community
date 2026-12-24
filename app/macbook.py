"""Read-only, versioned reference corpus. Kept separate from the user's SQLite notes."""
import json
from pathlib import Path
from functools import lru_cache

MLX="https://github.com/ml-explore/mlx-lm/blob/main/mlx_lm/SERVER.md"
MLXC="https://github.com/ml-explore/mlx-lm/blob/main/mlx_lm/server.py"
LMS="https://lmstudio.ai/docs/developer/openai-compat"
LOCAL="CORTEX 2 · Implémentation et méthodes proposées"
SECTIONS=[]

@lru_cache(maxsize=1)
def catalogue():
    result=[]
    for line in Path(__file__).with_name('carnet.jsonl').read_text(encoding="utf-8").splitlines():
        obj=json.loads(line)
        m=obj["metadata"]
        result.append(dict(code=m["section"],title=m["titre"],body=obj["text"].split("\n\n",1)[1],
                           chapter=m["chapitre"],next=m["exercice"],kind=m["statut"],refs=m["references"]))
    for letter,chapter,cards in SECTIONS:
        for i,(title,body,action,link) in enumerate(cards,1):
            ref={"titre":LOCAL} if link==LOCAL else {"titre":"MLX LM" if "github" in link else "LM Studio","url":link}
            result.append(dict(code=f"{letter}{i:02}",title=title,body=body,chapter=chapter,next=action,kind="Guide pratique",refs=[ref]))
    for doc in (item for name in ("external.json","engines_book.json")
                for item in json.loads(Path(__file__).with_name(name).read_text(encoding="utf-8"))):
        result.append(dict(doc,code="S"+doc["code"][1:],kind="Synthèse documentaire",refs=[dict(url=doc["url"],titre=doc["publisher"])]))
    result.extend(json.loads(Path(__file__).with_name("manuals.json").read_text(encoding="utf-8")))
    return result

def records():
    for item in catalogue():
        yield dict(id="@carnet/"+item["code"],code=item["code"],title=item["title"],body=item["body"],type="Connaissance",
                   domain=item["chapter"],state=item["kind"],next=item["next"],source=(item["publisher"]+" · "+item["fetched"]+" · "+item["url"]) if "url" in item else "Carnet "+item["code"]+" · Synthèse IA à vérifier",links=[item["project"]] if item.get("project") else [])


