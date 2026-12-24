// Native-only control. File paths and download URLs are never provided by the renderer.
const LocalEngine=(()=>{
  let sources={},state={available:false,installed:[],stage:'idle'},timer=null,item='q9',context=8192,notify=()=>{},seq=0;
  const models={
    q9:['Qwen3.5 9B','5,68 Go','Q4_K_M · Unsloth','Vérifie la mémoire disponible. Commence avec 8 192 tokens.'],
    q4b:['Qwen3.5 4B','2,74 Go','Q4_K_M · Unsloth','Format plus léger pour garder plusieurs applications ouvertes.'],
    tiny:['Qwen3 0.6B','639 Mo','Q8_0 · Qwen','Modèle de test. Vérifie le chargement avec une question courte. Sa précision est limitée.']
  };
  const names={idle:'Sur ce Mac',download:'Téléchargement',checking:'Vérification',loading:'Chargement',ready:'Prêt',stopping:'Arrêt',error:'À vérifier'};
  const busy=()=>['download','checking','loading','stopping'].includes(state.stage);
  function html(){
    if(!state.available)return '';
    return `<button type="button" id="localSwitch"><span>${icon('Réglages')} CORTEX · GGUF</span><small></small></button>`;
  }
  async function load(){
    if(!desktop)return;
    try{[state,sources]=await Promise.all([api('embedded'),api('embedded/catalog')])}catch{return}
    if(state.stage==='ready')context=state.context;
    if(state.installed.length)item=state.installed[0];
  }
  function draw(){
    const toggle=$('localSwitch'),box=$('localDesk');
    if(!toggle||!box)return;
    const stage=state.stage;
    toggle.querySelector('small').textContent=names[stage]||'';
    toggle.title=state.name||'Lancer un modèle sans serveur à configurer';
    toggle.classList.toggle('running',stage==='ready');
    if(box.hidden)return;
    if(busy()||stage==='ready'){
      const percent=stage==='download'&&state.size?Math.min(100,Math.round(state.progress*100/state.size)):0;
      box.innerHTML=`<div class="ggufCard">
        <div class="ggufInfo">${stage==='ready'?'Modèle chargé':names[stage]}</div>
        <b>${esc(state.name)}</b>
        ${stage==='download'?`<progress value="${percent}" max="100"></progress><p>${percent} % · ${V2.n(state.progress/1e9)} / ${V2.n(state.size/1e9)} Go</p>`:''}
        ${stage==='checking'?'<p>Contrôle du fichier local…</p>':''}
        ${stage==='loading'?`<p>${state.large?'Modèle volumineux. Surveille la pression mémoire dans Moniteur d’activité.':'Préparation du modèle sur ce Mac…'}</p>`:''}
        ${stage==='ready'?`<p>${V2.n(state.size/1e9)} Go · ${V2.n(state.context)} tokens · ${V2.n(state.seconds)} s au chargement</p><p>Canal privé sur ce Mac. Aucune écoute réseau du modèle.</p>`:''}
        </div><button id="unload" ${stage==='stopping'?'disabled':''}>${stage==='ready'?'Décharger le modèle':'Annuler'}</button>
        <p>${stage==='ready'?'Décharge ce modèle avant d’en choisir un autre.':'Garde CORTEX ouvert pendant cette étape.'}</p>`;
      $('unload').onclick=async()=>{
        $('unload').disabled=true;
        try{await api('embedded/stop',{});await poll(true)}catch(e){alert(e.message);draw()}
      };
      return;
    }
    const installed=state.installed.includes(item),selected=models[item];
    box.innerHTML=`${state.message?`<p class="rag-warning">${esc(state.message)}</p>`:''}
    <div class="ggufHead"><label for="ggufName">Modèle de conversation</label><span>${selected[1]}</span></div>
    <select id="ggufName">${Object.entries(models).map(([k,v])=>`<option value="${k}" ${item===k?'selected':''}>${v[0]}${state.installed.includes(k)?' · installé':''}</option>`).join('')}</select>
    <div class="ggufSub">${selected[2]} · ${installed?'fichier local':'Hugging Face'}</div>
    <p>${selected[3]}</p>
    <div class="ggufHead"><label for="ggufCtx">Contexte au lancement</label>
    <select id="ggufCtx">${[4096,8192,16384,32768,65536].map(n=>`<option value="${n}" ${n===context?'selected':''}>${V2.n(n)}</option>`).join('')}</select></div>
    <button class="primary" id="ggufRun">${installed?'Démarrer sur ce Mac':'Télécharger et démarrer'} ${icon('fleche')}</button>
    <button id="ggufFile">Choisir un fichier .gguf…</button>
    <details ${state.message?'open':''}><summary>Qwen4 et téléchargement manuel</summary>
    <p>Pour télécharger ce modèle avec ton navigateur, copie le lien et conserve le nom ${esc(sources[item].file)}. Sélectionne ensuite le fichier avec le bouton ci-dessus.</p>
    <button id="copyGGUF">Copier le lien Hugging Face</button>
    <p>SHA-256 · ${esc(sources[item].digest)}</p><p>Choisis un GGUF local de confiance. Pour une série complète, ouvre la partie 00001. Le Qwen4 35B-A3B en UD-Q4_K_M dépasse 35 Go sur disque. Si la mémoire est limitée, commence par un modèle plus petit.</p>
    <p>Pour un modèle déjà configuré dans Splash via oMLX, choisis oMLX ci-dessus. Les fichiers MLX ne sont pas des GGUF.</p>
    <p>Les téléchargements demandent une confirmation et sont contrôlés par SHA-256. Dossier local dans ~/Library/Application Support/CORTEX Community/Modeles.</p></details>`;
    $('copyGGUF').onclick=e=>{
      desktop.postMessage({mode:'copy',text:sources[item].url});e.currentTarget.textContent='Lien copié';
    };
    $('ggufName').onchange=e=>{item=e.target.value;draw()};
    $('ggufCtx').onchange=e=>{context=Number(e.target.value);notify()};
    const command=action=>desktop.postMessage({mode:'model',action,item,context});
    $('ggufRun').onclick=()=>command(installed?'open':'install');
    $('ggufFile').onclick=()=>command('file');
  }
  async function poll(force=false){
    clearTimeout(timer);
    const ticket=++seq;
    try{
      const data=await api('embedded');
      if(ticket!==seq)return;
      const changed=data.stage!==state.stage||data.progress!==state.progress||data.id!==state.id;
      state=data;
      if(changed||force){draw();notify();if(force||!busy())V2.syncGate()}
    }catch{if($('localDesk')&&!$('localDesk').hidden)$('localDesk').textContent='Connexion au moteur interrompue.'}
    if(ticket===seq&&$('localSwitch'))timer=setTimeout(poll,busy()?650:3300);
  }
  function started(){
    if(!state.available)return;
    V2.syncGate();
    setTimeout(()=>poll(true),100);
  }
  function mount(onChange){
    notify=onChange;
    if(!state.available)return;
    draw();
    poll();
  }
  return {html,draw,mount,load,started,get available(){return state.available},get ready(){return state.stage==='ready'},
    get name(){return state.stage==='ready'?state.name:''},get context(){return busy()||state.stage==='ready'?state.context:context}};
})();


// The standalone ZIP and the built-in chapters share the same source.
const Collection=(()=>{
  let chapters=null,selected=null,notice='',sample='';
  function draw(){
    const node=$('packShelf');
    if(!node||!chapters)return;
    const known=new Set(db.entries.map(e=>e.id));
    const remaining=c=>c.cards.filter(card=>!known.has(card.id)).length;
    const count=chapters.flatMap(c=>c.cards).length;
    const active=chapters.filter(c=>selected.has(c.id)&&remaining(c));
    const total=active.reduce((a,c)=>a+remaining(c),0);
    const present=count-chapters.reduce((a,c)=>a+remaining(c),0);
    const canAsk=db.entries.filter(e=>e.id.startsWith('atlas-v1-')&&!e.private&&e.state!=='Archivé');
    node.innerHTML=`<section class="card pack">
      <div class="packHead"><div><div class="overline">Collection 01 · Hors ligne</div><h2>IA locale, autonomie et méthodes</h2></div>
        <span>${present} / ${count} fiches</span></div>
      <p>Choisis les chapitres à relier à tes projets. Ces synthèses IA sont ajoutées à la mémoire avec le statut « À examiner ». Tes notes existantes sont conservées.</p>
      <div class="packGrid">${chapters.map((c,i)=>`<div class="packRow"><label>
        <input type="checkbox" data-chapter="${c.id}" ${selected.has(c.id)&&remaining(c)?'checked':''} ${remaining(c)?'':'disabled'}>
        <span>${esc(c.title)}</span></label>
        <button data-sample="${c.id}" aria-expanded="${sample===c.id}" aria-label="Lire le chapitre ${i+1}">${remaining(c)?'Lire · '+remaining(c):'Ajouté'} ${sample===c.id?'−':'+'}</button></div>`).join('')}</div>
      <div id="packRead"></div>
      <div class="packActions">${present<count?`<button class="primary" id="attach" ${!total||blocked?'disabled':''}>Ajouter ${total} fiche${total===1?'':'s'}</button>
      <button id="allChapters">${total===count-present?'Tout désélectionner':'Tout sélectionner'}</button>`:''}
      ${canAsk.length?'<button id="usePack" class="primary">Interroger le pack →</button>':''}
      <small role="status">${esc(notice)}</small></div></section>`;
    const preview=chapters.find(c=>c.id===sample);
    if(preview){
      $('packRead').innerHTML=`<div class="packArticle"><h3>${esc(preview.title)}</h3>${preview.cards.map((e,i)=>
        `<details ${i===0?'open':''}><summary>${esc(e.title)}</summary><p>${esc(e.body)}</p><p><strong>À essayer</strong> · ${esc(e.next)}</p></details>`).join('')}
        <small>Repères du chapitre</small>${preview.refs.map(r=>`<p>${esc(r.join(' · '))}</p>`).join('')}</div>`;
    }
    for(const input of node.querySelectorAll('[data-chapter]'))input.onchange=()=>{
      if(input.checked)selected.add(input.dataset.chapter);else selected.delete(input.dataset.chapter);
      draw();node.querySelector(`[data-chapter="${input.dataset.chapter}"]`)?.focus({preventScroll:true});
    };
    for(const b of node.querySelectorAll('[data-sample]'))b.onclick=()=>{
      sample=sample===b.dataset.sample?'':b.dataset.sample;draw();
      if(sample)$('packRead').scrollIntoView({block:'nearest'});
    };
    if($('allChapters'))$('allChapters').onclick=()=>{
      selected=new Set(total===count-present?[]:chapters.map(c=>c.id));draw()
    };
    if($('usePack'))$('usePack').onclick=()=>Rag.usePack(canAsk[0].title);
    if($('attach'))$('attach').onclick=async()=>{
      if(!total||importCommitting||blocked||!confirm(`Ajouter ${total} fiche(s) du pack à la mémoire et à la carte ? Les fiches déjà présentes restent intactes.`))return;
      importCommitting=true;$('main').inert=true;document.querySelector('aside').inert=true;
      try{
        await queue;
        if(blocked)throw Error('Sauvegarde bloquée.');
        const r=await api('collection/attach',{revision,chapters:active.map(c=>c.id)});
        db=r.data;revision=r.revision;
        notice=r.imported+' fiche(s) ajoutée(s).';
        status('Mémoire locale · révision '+revision);sample='';
      }catch(e){if(e.status===409)blocked=true;notice=e.message;status(notice)}
      finally{importCommitting=false;$('main').inert=false;document.querySelector('aside').inert=false;render()}
    };
  }
  async function mount(){
    try{
      chapters=chapters||await api('collection');
      selected=selected||new Set(chapters.map(c=>c.id));draw();
    }catch{if($('packShelf'))$('packShelf').textContent='Pack indisponible. Tu peux toujours importer tes documents.'}
  }
  return {mount};
})();
