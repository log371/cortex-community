// Évaluation à la demande sur la mémoire active, sans requête réseau.
const Suggestions = (() => {
  const hidden = new Set();
  const ignore = new Set(('alors ainsi avec apres autre autres avant avoir aussi cette ceux chez comme comment contre dans deux donc doit dont elle elles entre etre faire faut leurs meme mais moins notre nous pour plus peut peuvent pourrait parfois permet permettrait plutot sans sont sous tout tous toute toutes tres vers votre vous cela chaque quelques plusieurs quand surtout selon reste toujours pourtant assez mieux aussi aucun aucune parce exemple encore choisir propose proposer possible seule seul celui quoi sera serait face celle afin lors aussi souvent bien voir rend risque risques utile utiles utiliser definir comparer verifier observer conserve conserver noter comprendre premier premiere seulement question trouver savoir simple cortex note notes document documents').split(' '));
  const fold = w=>w.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'');
  const key = (a,b)=>JSON.stringify([a,b].sort());
  function words(text) {
    const terms=new Map();
    for(const word of text.match(/[\p{L}\d]+/gu)||[]) {
      let token=fold(word);
      if ((token.length < 4 && !['rag','ram','ssd','api','mlx','cpu','gpu','pdf','midi'].includes(token)) || ignore.has(token) || /^\d+$/.test(token)) continue;
      if(token.length>5 && token.endsWith('s'))token=token.slice(0,-1);
      if(!ignore.has(token))terms.set(token,word.toLocaleLowerCase('fr'));
    }
    return terms;
  }
  function rank(entries, id) {
    const active=entries.filter(n=>n.state!=='Archivé');
    const source=active.find(e=>e.id===id);
    if(!source)return [];
    const adj=new Map(active.map(e=>[e.id,new Set()]));
    for(const e of active)for(const link of e.links)if(adj.has(link)){
      adj.get(e.id).add(link); adj.get(link).add(e.id);
    }
    const adjacent=adj.get(id);
    const tokens=e=>words(e.title+' '+e.body+' '+e.next);
    const base=tokens(source), title=words(source.title), frequency=new Map();
    const pairs=[];
    for(const e of active) {
      if(e===source)continue;
      const terms=tokens(e), shared=[];
      for(const token of terms.keys())if(base.has(token)){
        frequency.set(token,(frequency.get(token)||0)+1);
        shared.push(token);
      }
      if(adjacent.has(e.id)||shared.length<2)continue;
      const common=[...adj.get(e.id)].filter(x=>adjacent.has(x));
      pairs.push({e,shared,common,size:terms.size});
    }
    const results=[];
    for(const {e,shared,common,size} of pairs){
      const otherTitle=words(e.title);
      const scored=shared.filter(t=>frequency.get(t)<=Math.max(3,active.length*.18)).map(t=>{
        const weight=Math.log((active.length+1)/(frequency.get(t)+1));
        return {word:base.get(t),points:weight*(1+.6*title.has(t)+.6*otherTitle.has(t))};
      }).sort((a,b)=>b.points-a.points);
      if(scored.length<2)continue;
      const score=scored.slice(0,8).reduce((s,w)=>s+w.points,0)/Math.sqrt(Math.max(28,size))*(1+.13*Math.min(3,common.length));
      results.push({e,score,common,words:scored.slice(0,5).map(x=>x.word)});
    }
    return results.sort((a,b)=>b.score-a.score);
  }
  return {rank,hidden,key};
})();

