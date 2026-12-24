// Keys are submitted to the per-session gate and are never settings.
const V2=(()=>{
  let gateKnown=false;
  let configured=false,cfg,defaults,hw={},authorized='',expires=0,port=0,hasKey=false;
  const providers={lmstudio:'LM Studio',omlx:'oMLX',mlx:'MLX LM',ollama:'Ollama',llamacpp:'llama.cpp',openai:'API locale'};
  const styles={evidence:'Analyse sourcée',decision:'Aide à la décision',lab:'Protocole expérimental',opposition:'Contre-analyse'};
  const n=x=>Number(x).toLocaleString('fr-FR',{maximumFractionDigits:2});
  const chip=()=>hw.chip||'Matériel local';
  function gate(data){gateKnown=true;authorized=data.engine;port=data.port;hasKey=data.authenticated;expires=Date.now()+1000*data.seconds;refresh()}
  function current(){return Date.now()<expires?authorized:''}
  function refresh(){
    const info=document.getElementById('localInfo'), active=current();
    if(info){
      info.classList.toggle('allowed',!!active);
      info.textContent='Coffre local · '+(active?(active==='embedded'?'GGUF':providers[active])+' autorisé':gateKnown?'IA verrouillée':'État IA inconnu');
    }
    const node=document.getElementById('accessState');
    if(!node)return;
    const id=current();
    node.classList.toggle('on',!!id);
    node.textContent=id?(id==='embedded'?'CORTEX':providers[id])+(hasKey?' · clé active':' autorisé')+' · '+Math.ceil((expires-Date.now())/60000)+' min  ×':'Moteurs verrouillés';
    node.title=id?'Bloquer les nouveaux appels':'Un moteur sera proposé uniquement sur demande';
    node.onclick=async()=>{
      if(!current()){alert('Le carnet, la recherche et la carte fonctionnent sans appel à un modèle. Utilise Détecter ou Générer pour autoriser un serveur local pour la durée choisie dans Réglages.');return}
      await lock()
    };
  }
  setInterval(refresh,5000);
  async function lock(){
    try{
      gate(await api('access',{engine:''}));
      for(const field of document.querySelectorAll('.sessionKey'))field.value='';
      document.getElementById('gateToast')?.remove();
      const t=document.createElement('div');t.id='gateToast';t.setAttribute('role','status');
      t.textContent='Moteurs verrouillés · Nouveaux appels bloqués';
      (document.querySelector('dialog[open]')||document.body).append(t);setTimeout(()=>t.remove(),3000);
    }catch(e){alert(e.message)}
  }
  async function syncGate(){
    try{gate((await api('settings')).gate)}catch{authorized='';gateKnown=false;refresh()}
  }
  async function permit(engine){
    if(engine==='embedded'){
      if(!LocalEngine.ready)throw Error('Démarre un modèle dans CORTEX · GGUF avant de générer.');
      if(current()===engine)return true;
      if(!confirm(`Autoriser ${LocalEngine.name} pendant ${cfg.minutes} min sur ce Mac ?\n\nLe moteur intégré recevra la question, les passages sélectionnés et les fiches de profil cochées par un canal privé. Cette autorisation remplace la précédente.`))return false;
      gate(await api('access',{engine,allow:true,model:LocalEngine.name,minutes:cfg.minutes}));
      return true;
    }
    if(!providers[engine])return false;
    const field=document.querySelector('.sessionKey');
    const key=field?.value.trim()||'';
    const target=cfg.ports[engine];
    if(current()===engine&&target===port&&!key)return true;
    if(!confirm(`Autoriser ${providers[engine]} sur 127.0.0.1:${target} pendant ${cfg.minutes} min ?\n\n${key?'La clé de session sera transmise à ce serveur. ':''}La détection lit son inventaire. La génération lui transmet la question, les passages et les fiches de profil cochées. Vérifie son mode hors ligne. Un serveur tiers peut enregistrer ou relayer ces données. Cette autorisation remplace la précédente.`))return false;
    if(field)field.value='';
    gate(await api('access',{engine,port:target,key,minutes:cfg.minutes,allow:true}));
    return true;
  }
  const engineOptions=()=>Object.entries(providers).map(([k,name])=>`<option value="${k}" ${cfg.engine===k?'selected':''}>${name} · ${cfg.ports[k]}</option>`).join('');
  const keyField=()=>`<details class="authLocal"><summary>Clé de session · facultative</summary>
    <input type="password" maxlength="2048" placeholder="Jeton Bearer du serveur local" class="sessionKey" aria-label="Clé du serveur local" autocomplete="off" spellcheck="false">
    <small>Utilisée à la prochaine autorisation, puis oubliée au verrouillage ou à l’expiration.</small></details>`;
  function connections(){
    return `<section class="card connections"><div class="overline">03 · CONNEXIONS LOCALES</div>
    <div class="connectionHead"><div><h2>Serveurs et modèles favoris</h2>
    <p>Uniquement sur 127.0.0.1. Indique un modèle installé pour le retrouver au démarrage. Laisse vide pour le choisir à la demande.</p></div>
    ${select('minutes','Autorisation',{5:'5 minutes',15:'15 minutes',30:'30 minutes',60:'1 heure'})}</div>
    <div class="connectionList">${Object.entries(providers).map(([k,name])=>`<div><strong>${name}</strong>
      <label>Port<input type="number" name="port-${k}" min="1024" max="65535" value="${cfg.ports[k]}" required></label>
      <label>Modèle par défaut<input name="fav-${k}" autocomplete="off" maxlength="300" spellcheck="false" placeholder="Identifiant facultatif" ${k==='mlx'?'readonly':''} value="${k==='mlx'?'default_model':esc(cfg.favorites[k]||'')}"></label></div>`).join('')}</div>
    <p>Le profil API locale utilise le protocole OpenAI sur /v1. Les identifiants de modèles sont enregistrés en clair. Saisis les clés uniquement dans l’atelier.</p></section>`;
  }
  async function load(){
    const data=await api('settings');
    configured=data.configured;cfg=data.settings;defaults=data.defaults;hw=data.hardware;gate(data.gate);
    return cfg;
  }
  async function remember(engine,model){
    const favorites={...cfg.favorites};
    if(model)favorites[engine]=model;else delete favorites[engine];
    cfg=await api('settings',{...cfg,favorites});
  }
  function status(){
    return `<button type="button" class="chipStatus" data-act="page" data-id="Réglages">${icon('Réglages')} ${esc(chip())}${cfg.ram?' · '+cfg.ram+' Go simulés':hw.ram?' · '+hw.ram+' Go':''} <span id="currentContext">${n(cfg.context)} tokens</span></button><button type="button" id="accessState">Moteurs verrouillés</button>`;
  }
  const opts=(data,key)=>Object.entries(data).map(([v,t])=>`<option value="${esc(v)}" ${String(cfg[key])===v?'selected':''}>${esc(t)}</option>`).join('');
  const select=(key,label,data)=>`<label>${label}<select name="${key}">${opts(data,key)}</select></label>`;
  function num(key,label,min,max,step=1){
    return `<label>${label}<input required type="number" step="${step}" min="${min}" max="${max}" value="${cfg[key]}" name="${key}"></label>`;
  }
  function panel(){
    if(!cfg)return '<p>Réglages indisponibles. Ferme et rouvre CORTEX.</p>';
    return `<section class="tune"><div class="page-head"><div><div class="overline">CORTEX 2 · PROFIL LOCAL</div><h1>Réglages</h1>
    <p>${esc(chip())} · ${hw.ram?n(hw.ram)+' Go détectés':'Mémoire non détectée'} · Réglages conservés sur ce Mac</p></div>
    <button id="accessState"></button></div>
    <form id="tuner"><section class="card presetCard"><div><h2>Point de départ</h2><p>Modifie la proposition avant de l’enregistrer.</p></div>
    <div class="presets"><button type="button" data-preset="fast">Rapide<small>4 extraits · 1 024 tokens</small></button>
    <button type="button" data-preset="daily">Équilibré<small>8 extraits · 4 096 tokens</small></button>
    <button type="button" data-preset="long">Dossier<small>12 extraits · 8 192 tokens</small></button></div></section>
    <div class="tuneGrid"><section class="card"><div class="overline">01 · INFÉRENCE</div><h2>Réponse et recherche</h2>
    <div class="fields">
    ${select('engine','Moteur au démarrage',LocalEngine.available?{embedded:'CORTEX · GGUF',...providers}:providers)}
    ${select('style','Consigne',styles)}
    ${num('temperature','Température',0,1.5,.01)}
    ${num('topP','Top P',.05,1,.01)}
    ${num('context','Contexte chargé · tokens',2048,262144)}
    ${num('ceiling','Sortie du profil · tokens',128,32768)}
    ${select('scope','Corpus par défaut',Rag.scopes)}
    ${select('limit','Maximum d’extraits',{4:'4 passages',8:'8 passages',12:'12 passages',16:'16 passages'})}</div>
    <label class="inline"><input name="multi" type="checkbox" ${cfg.multi?'checked':''}> Jusqu’à trois passages par document</label>
    <p>Avec CORTEX · GGUF, le plus petit des deux contextes est retenu entre ce réglage et le contexte au lancement. Pour un serveur, indique le contexte déjà chargé. CORTEX estime l’entrée à un token pour trois caractères et réserve la sortie. Le découpage réel dépend du modèle.</p></section>
    <section class="card"><div class="overline">02 · APPLE SILICON</div><h2>Budget de mémoire unifiée</h2>
    <div class="fields">
    ${num('ram','RAM simulée · Go',0,1024)}
    ${num('reserve','Système et apps · Gio',2,256)}
    ${num('weights','Poids chargés · Gio',0,1000,.01)}
    ${num('kv','Cache KV · Kio/token',0,8192,.01)}</div>
    <div id="gauge"></div>
    <p>RAM à 0 pour la détection. Renseigne la taille réelle des poids et le cache par token. En attention complète, compte 2 × couches × têtes KV × dimension par tête × octets par valeur, puis divise par 1 024 pour obtenir des Kio.</p>
    <p>Estimation pour une seule séquence, hors allocations temporaires. Vérifie la pression mémoire et le swap dans Moniteur d’activité.</p></section></div>
    ${connections()}<div class="footerT"><button type="submit" class="primary">Enregistrer le profil</button><button type="button" id="factory">Valeurs initiales</button><button type="button" data-act="page" data-id="Assistant IA">Retour à l’assistant</button><span id="tuneMsg" role="status"></span></div>
    </form></section>`;
  }
  function mount(){
    refresh();
    const form=$('tuner');if(!form)return;
    const field=k=>form.elements.namedItem(k);
    const values=()=>{
      const data={ports:{},favorites:{}};
      for(const k of Object.keys(cfg))if(field(k))
        data[k]=k==='multi'?field(k).checked:typeof cfg[k]==='number'?Number(field(k).value):field(k).value;
      for(const k of Object.keys(providers)){
        data.ports[k]=Number(field('port-'+k).value);
        const model=field('fav-'+k).value.trim();
        if(k!=='mlx'&&model)data.favorites[k]=model;
      }
      return data;
    };
    function preview(){
      const a=values(),total=a.ram||hw.ram,cache=a.kv*a.context/(1024**2),used=a.reserve+a.weights+cache;
      const complete=total>0&&a.weights>0&&a.kv>0&&isFinite(used);
      $('gauge').innerHTML=complete?`<div class="metric ${used>total?'warn':''}">${n(total-used)} Gio <small>de marge estimée</small></div>
        <div class="meter">${[a.reserve,a.weights,cache].map(x=>`<i style="width:${100*Math.max(0,x)/Math.max(total,used)}%"></i>`).join('')}</div>
        <div class="key">Système ${n(a.reserve)} · Poids ${n(a.weights)} · KV ${n(cache)} Gio</div>`:'<strong>Calcul en attente</strong><p>Renseigne la RAM si nécessaire, les poids et le cache KV.</p>';
      $('tuneMsg').textContent='';
    }
    const fill=data=>{for(const [k,v] of Object.entries(data)){
      if(k==='multi')field(k).checked=v;
      else if(k==='ports')for(const e of Object.keys(providers))field('port-'+e).value=v[e];
      else if(k==='favorites'){for(const e of Object.keys(providers))if(e!=='mlx')field('fav-'+e).value=v[e]||''}
      else field(k).value=v;
    }preview()};
    const presets={fast:[8192,1024,4,.1],daily:[16384,4096,8,.15],long:[32768,8192,12,.2]};
    form.querySelectorAll('[data-preset]').forEach(b=>b.onclick=()=>{
      const [context,ceiling,limit,temperature]=presets[b.dataset.preset];
      fill({context,ceiling,limit,temperature});
    });
    $('factory').onclick=()=>fill(defaults);
    form.oninput=preview;
    form.onsubmit=async e=>{
      e.preventDefault();
      if(Rag.running()){$('tuneMsg').textContent='Attends la fin de la réponse.';return}
      try{
        const data=values();
        if(Object.values(data).some(v=>typeof v==='number'&&!Number.isFinite(v)))throw Error('Valeur manquante.');
        const before=cfg;cfg=await api('settings',data);Rag.apply(cfg,before);if(authorized&&((cfg.ports[authorized]||0)!==port||before.minutes!==cfg.minutes))gate({engine:'',seconds:0});
        $('tuneMsg').textContent='Profil enregistré sur ce Mac.';
      }catch(e){$('tuneMsg').textContent=e.message}
    };
    preview();
  }
  return {syncGate,get configured(){return configured},providers,remember,lock,engineOptions,keyField,load,refresh,permit,panel,mount,status,n,styles,get config(){return cfg}};
})();

