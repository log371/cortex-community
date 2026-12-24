// Read-only source catalogue and a session-only RAG workspace.
const Rag=(()=>{
  const providers={...V2.providers,embedded:'CORTEX'};
  let baseline=null,previous=null;
  const formats={custom:['Profil','4 096'],short:['Synthèse','1 024'],deep:['Analyse','4 096'],report:['Dossier','8 192'],long:['Rapport long','16 384']};
  const scopes={collection:'Tous les corpus',pack:'Pack CORTEX',external:'Synthèses externes',manuals:'Manuels techniques',all:'Mémoire seule',carnet:'Carnet uniquement',documents:'Documents importés',verified:'Vérifié par source', 'no-ai':'Notes hors propositions IA'};
  let engine='lmstudio',format='custom',limit=8,loaded=false;
  const models=Object.fromEntries(Object.keys(providers).map(k=>[k,k==='mlx'?'default_model':'']));
  const inventories={};
  let question='',anchorId='',scope='all',message='',controller=null,busy=false,result=null,chosen=new Set(),requestId=0;
  let cards=[],bookId='',bookSearch='',bookGroup='',detectSeq=0;
  let docs='base';
  const examples=[['Documents','Résume les documents que je viens d’importer.'],['Recherche','Quels passages étayent cette réponse ?']];
  function apply(cfg,before){
    if(!before||before.engine!==cfg.engine)engine=cfg.engine==='embedded'&&!LocalEngine.available?'lmstudio':cfg.engine;
    if(!before||before.limit!==cfg.limit)limit=cfg.limit;
    if(!before||before.ceiling!==cfg.ceiling)format='custom';
    formats.custom[1]=V2.n(cfg.ceiling);
    if(!anchorId&&(!before||before.scope!==cfg.scope))scope=cfg.scope;
    for(const k of Object.keys(V2.providers)){
      const moved=!before||before.ports[k]!==cfg.ports[k];
      if(moved)delete inventories[k];
      if(k!=='mlx'&&(moved||before.favorites[k]!==cfg.favorites[k]))models[k]=cfg.favorites[k]||'';
    }
    if(!before||before.limit!==cfg.limit||before.scope!==cfg.scope||before.multi!==cfg.multi)clear();
    loaded=true;
  }
  const options=(set,v)=>Object.entries(set).map(([k,t])=>`<option value="${esc(k)}" ${v===k?'selected':''}>${esc(t)}</option>`).join('');
  const live=()=>$('ragPanel');
  const sourceCard=k=>cards.find(e=>e.code===k);
  const clip=(s,n)=>s.length>n?s.slice(0,n)+'…':s;
  function clear(){
    requestId++;controller?.abort();controller=null;busy=false;message='';result=null;chosen.clear();baseline=previous=null;Hub.reset();
  }
  function anchor(id){
    clear();anchorId=id;scope=id.startsWith('@carnet/T')?'manuals':id.startsWith('@carnet/S')?'external':id.startsWith('@carnet/')?'carnet':id?'collection':V2.config.scope;question='';
  }
  async function load(){
    try{const [prefs,book]=await Promise.all([V2.load(),api('carnet'),LocalEngine.load()]);cards=book.items;
      if(LocalEngine.available&&!V2.configured){prefs.engine='embedded';format='short';prefs.limit=4}
      apply(prefs);}
    catch{loaded=false}
  }
  const category=c=>c?.technical?'manuals':c?.url?'docs':'base';
  const visible=()=>cards.filter(c=>category(c)===docs);
  function book(){
    const total=cards.filter(c=>c.url).length;
    return `<section class="book"><div class="page-head"><div><h1>Carnet de connaissances</h1>
    <p>${cards.length} ressources en local · Exercices, références et provenance</p></div>
    ${button('Retour à l’assistant','page','Assistant IA')}</div>
    <div class="bookTabs"><button data-tab="base" aria-pressed="${docs==='base'}">Carnet · ${cards.length-total}</button><button data-tab="docs" aria-pressed="${docs==='docs'}">Synthèses externes · ${cards.filter(c=>category(c)==='docs').length}</button><button data-tab="manuals" aria-pressed="${docs==='manuals'}">Manuels · ${cards.filter(c=>c.technical).length}</button>
    <button data-act="page" data-id="Importer">Importer un document</button></div>
    ${docs!=='base'?'<p class="docNotice">Documents consultables hors ligne. Pour récupérer d’autres documents, utilise le collecteur séparé puis importe les fichiers Markdown. Aucune actualisation automatique.</p>':''}
    <div class="bookLayout"><div><input id="bookFind" type="search" aria-label="Recherche dans le carnet" placeholder="Chercher une fiche…" value="${esc(bookSearch)}">
    <select id="bookGroup" aria-label="Chapitre">${options({'':'Tous les chapitres',...Object.fromEntries(visible().map(c=>[c.chapter,c.chapter]))},bookGroup)}</select>
    <div id="bookList"></div></div><div id="bookRead"></div></div></section>`;
  }
  function openBook(){
    for(const b of document.querySelectorAll('[data-tab]'))b.onclick=()=>{docs=b.dataset.tab;bookId=bookSearch=bookGroup='';render()};
    const filter=()=>{
      const norm=s=>s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'');
      const list=visible().filter(e=>(!bookGroup||e.chapter===bookGroup)&&norm([e.title,e.body,e.chapter,e.code].join(' ')).includes(norm(bookSearch.trim())));
      const c=list.find(e=>e.code===bookId)||list[0];
      bookId=c?.code||'';
      $('bookList').innerHTML=list.map(e=>`<button data-card="${e.code}" class="${bookId===e.code?'current':''}"><b>${e.code}</b>${esc(e.title)}</button>`).join('')||'Aucune fiche';
      $('bookRead').innerHTML=c?`<article class="card"><div class="overline">${c.code} · ${esc(c.chapter)}</div><h2>${esc(c.title)}</h2>
      <span class="tag">${esc(c.kind)}</span> <small>${c.technical?'Texte en anglais · exemples à vérifier':'Synthèse IA à vérifier'}</small>
      ${c.technical?`<div class="toolbar"><button class="primary" data-act="asknote" data-id="@carnet/${c.code}">Interroger ce manuel</button></div>`:''}
      <p class="prose ${c.technical?'technical':''}">${esc(c.body)}</p><div class="exercise"><b>À essayer</b><p>${esc(c.next)}</p></div>
      ${c.refs.map(ref=>`<p class="urlNote">${esc([ref.auteur,ref.titre].filter(Boolean).join(' · '))}<br>${esc(ref.url||'')}</p>`).join('')}
      ${c.url?`<details><summary>Relevé du ${esc(c.fetched)} · Empreinte du document</summary><p class="urlNote">SHA-256 · ${esc(c.sha256)}</p></details>`:''}
      <div class="toolbar"><button class="primary" data-act="asknote" data-id="@carnet/${c.code}">Interroger cette fiche</button>
      ${c.url?`<button id="adopt">${entry('doc-v2-'+c.code)?'Voir sur la carte':'Ajouter à la carte'}</button>`:''}
      ${list[list.indexOf(c)+1]?`<button id="bookNext">Fiche suivante →</button>`:''}</div></article>`:'';
      for(const b of $('bookList').querySelectorAll('button'))b.onclick=()=>{bookId=b.dataset.card;filter();window.scrollTo(0,0)};
      if($('adopt'))$('adopt').onclick=async()=>{
        const id='doc-v2-'+c.code;
        if(!entry(id)){
          if(blocked){alert('Sauvegarde bloquée.');return}
          const target=entry(c.project);
          const title=target?.state!=='Archivé'?target?.title:'';
          if(!confirm('Ajouter une copie à examiner'+(title?' et la relier à « '+title+' »':'')+' ?'))return;
          $('adopt').disabled=true;
          db.entries.push({id,title:c.title,body:c.body,source:`${c.technical?'Manuel technique':'Synthèse documentaire'} · ${c.publisher} · ${c.fetched} · ${c.url}\nSHA-256 · ${c.sha256}`,
            next:c.next,state:'À examiner',type:'Connaissance',created:date(),updated:date(),domain:target?.domain||'Transversal',links:title?[target.id]:[]});
          await save();if(blocked)return;
        }
        if(entry(id)?.state==='Archivé')edit(id);else act('locate',id);
      };
      if($('bookNext'))$('bookNext').onclick=()=>{bookId=list[list.indexOf(c)+1].code;filter();$('bookList').querySelector('.current')?.scrollIntoView({block:'nearest'});window.scrollTo(0,0)};
    };
    $('bookFind').oninput=e=>{bookSearch=e.target.value;filter()};
    $('bookGroup').onchange=e=>{bookGroup=e.target.value;filter()};
    filter();$('bookList').querySelector('.current')?.scrollIntoView({block:'nearest'});
  }
  function page(active){
    if(!loaded)return '<p>Profil local indisponible. Vérifie les fichiers de l’application et relance CORTEX.</p>';
    let pinned=anchorId.startsWith('@carnet/')?sourceCard(anchorId.slice(8)):active.find(e=>e.id===anchorId);
    if(anchorId&&(!pinned||pinned.private)){anchor('');pinned=null}
    if(result&&result.revision!==revision)clear();
    return `<section class="rag" id="ragPanel">
      <div class="station">${V2.status()}</div>
      <div class="page-head"><div><h1>Interroger la mémoire</h1>
      <p>${active.filter(e=>!e.private).length} notes disponibles <span>·</span> ${cards.filter(c=>!c.url).length} fiches <span>·</span> ${cards.filter(c=>category(c)==='docs').length} synthèses externes <span>·</span> ${cards.filter(c=>c.technical).length} manuels</p></div>
      <div class="rag-actions"><button data-act="page" data-id="Importer">Pack de connaissances</button><button id="ragReset">${icon('plus')} Nouvelle question</button></div></div>
      <div class="rag-grid"><div class="card rag-compose">
      ${pinned?`<div class="rag-focus"><b>${esc(pinned.title)}</b><button id="ragUnpin">Retirer</button></div>`:''}
      <label class="overline" for="ragQuestion">Question</label>
      <textarea maxlength="8000" spellcheck="false" rows="4" id="ragQuestion" placeholder="Pose une question, compare deux sources ou demande une analyse détaillée…">${esc(question)}</textarea>
      <div class="formatHead"><label>${esc(V2.styles[V2.config.style])} · Sortie</label><small id="budget"></small></div>
      <div class="formatBar">${Object.entries(formats).map(([k,v])=>`<button data-fmt="${k}">${v[0]}</button>`).join('')}</div>
      <div class="ragopts"><div><label for="ragScope">Rechercher dans</label><select id="ragScope">${options({...scopes,direct:'Question libre · sans sources'},scope)}</select></div>
      <div><label for="ragCount">Extraits maximum</label><select id="ragCount">${options(Object.fromEntries([4,8,12,16].map(k=>[k,k+' extraits'])),String(limit))}</select></div></div>
      ${Hub.picker()}
      <div class="rag-actions run"><button class="primary" id="ragAsk">Voir les sources ${icon('fleche')}</button><button id="ragPreview" hidden>Actualiser les sources</button>
      <button id="stop" hidden>Arrêter</button><small>⌘ + Entrée</small></div><div role="status" id="ragStatus"></div>
      </div>
      <div class="card rag-settings"><div class="overline">Moteur local</div>
      <div class="providers">${LocalEngine.html()}${Object.entries(V2.providers).map(([k,v])=>`<button data-engine="${k}">${v}</button>`).join('')}</div>
      <div id="localDesk" hidden></div><div id="remoteDesk"><div class="endpoint" id="endpoint"></div>
      <div class="modelTop"><label for="ragModel">Modèle de conversation</label>
      <button id="rememberModel" type="button" hidden>Par défaut</button></div>
      <div class="detect"><input id="ragModel" list="models" maxlength="300" autocomplete="off" placeholder="Identifiant du modèle" value="${esc(models[engine])}">
      <button id="ragDetect">Détecter</button></div><datalist id="models"></datalist>
      <div id="ragEngineInfo" role="status"></div>
      <div id="modelMeta"></div>
      ${V2.keyField()}
      <div class="engineHelp"  id="help"></div></div>
      <button class="tweak" data-act="page" data-id="Réglages">${icon('Réglages')} Temp. ${V2.n(V2.config.temperature)} · Top P ${V2.n(V2.config.topP)} <span>Régler →</span></button></div></div>
      <div id="compareHint" hidden></div><div id="ragOutput"></div>
      ${pinned&&!pinned.code?'<details id="ragSuggestions" class="card"><summary>Liens possibles sur la carte</summary><div id="ragLinks"></div></details>':''}
      <div id="starters">${pinned?`<div class="section-head"><h2>À propos de cette ${pinned.code?'fiche':'note'}</h2></div>
        <div class="rag-actions"><button class="rag-example">Que faut-il retenir et que reste-t-il à vérifier ?</button>${!pinned.code?'<button class="rag-example">Quelles notes sont liées à celle-ci ?</button>':''}</div>`:`<div class="section-head"><h2>Tes sujets de travail</h2><button id="viewDocs">Parcourir les sources →</button></div>
      <div class="prompts">${examples.map(([name,q],i)=>`<button class="rag-example" data-q="${esc(q)}"><span>${['01','02','03','04'][i]}<b>${name}</b>${icon('fleche')}</span>${q}</button>`).join('')}</div>`}</div>
    </section>`;
  }
  function modelView(){
    const selected=models[engine],info=inventories[engine]?.details?.[selected];
    const meta=[];
    if(info?.kind)meta.push(info.kind);
    if(info?.context)meta.push('Contexte annoncé · '+V2.n(info.context));
    if(info?.context&&info.context<V2.config.context)meta.push('Abaisse le contexte dans Réglages.');
    const remembered=selected&&V2.config.favorites[engine]===selected;
    const favorite=$('rememberModel');
    favorite.hidden=engine==='mlx'||!selected;
    favorite.textContent=remembered?'Retirer le favori':'Mémoriser';
    favorite.title=remembered?'Retirer ce modèle des réglages':'Utiliser ce modèle par défaut pour '+providers[engine];
    $('modelMeta').textContent=meta.join(' · ');
    if($('modelList'))$('modelList').value=selected;
  }
  function listModels(){
    const data=inventories[engine];
    const target=$('ragEngineInfo');
    $('models').innerHTML='';target.textContent='';
    if(!data){modelView();return}
    const names=data.models;
    $('models').innerHTML=opt(names,'');
    target.innerHTML=names.length?`<select aria-label="Modèles détectés" id="modelList"><option value="">${names.length} modèle(s) · Choisir…</option>${opt(names,'')}</select>`:'Connecté · Inventaire vide. Vérifie le chargement.';
    if($('modelList'))$('modelList').onchange=e=>{if(e.target.value){$('ragModel').value=e.target.value;$('ragModel').oninput()}};
    if(data.elapsedMs!=null)target.insertAdjacentHTML('beforeend',`<small>Inventaire · ${names.length} modèle(s) · ${V2.n(data.elapsedMs)} ms</small>`);
    modelView();
  }
  function contextLabel(){
    const node=$('currentContext');
    if(!node)return;
    const cfg=V2.config;
    const size=engine==='embedded'?Math.min(LocalEngine.context,cfg.context):cfg.context;
    node.textContent=V2.n(size)+' tokens';
    node.title=size<LocalEngine.context&&engine==='embedded'?'Plafond choisi dans Réglages':'Budget de contexte';
  }
  function engineView(){
    contextLabel();
    for(const b of live().querySelectorAll('[data-engine]'))b.setAttribute('aria-pressed',String(b.dataset.engine===engine));
    const own=engine==='embedded';
    $('localSwitch')?.setAttribute('aria-pressed',String(own));
    $('localDesk').hidden=!own;$('remoteDesk').hidden=own;
    if(own){
      live().querySelector('.sessionKey').value='';
      models.embedded=LocalEngine.name;LocalEngine.draw();return;
    }
    $('endpoint').textContent='127.0.0.1:'+V2.config.ports[engine]+'  ·  '+(engine==='ollama'?'API Ollama':'Compatible OpenAI');
    $('ragModel').readOnly=engine==='mlx';
    $('ragDetect').hidden=engine==='mlx';
    $('ragModel').value=models[engine];
    live().querySelector('.sessionKey').value='';
    live().querySelector('.authLocal').open=false;
    listModels();Hub.help(engine);
  }
  function optionsForRequest(){
    return {revision,question,anchor:anchorId,scope,format,limit,multiple:V2.config.multi};
  }
  function context(){
    return {...optionsForRequest(),model:models[engine],engine,selected:[...chosen],profileIds:Hub.ids()};
  }
  function update(){
    if(!live())return;
    if(result&&result.revision!==revision){clear();message='La mémoire a changé. Relance la recherche.'}
    $('budget').textContent='Jusqu’à '+formats[format][1]+' tokens';
    for(const b of live().querySelectorAll('[data-fmt]'))b.setAttribute('aria-pressed',String(b.dataset.fmt===format));
    for(const el of live().querySelectorAll('.rag-grid input,.rag-grid select,.rag-grid button,.rag-grid textarea'))el.disabled=busy;
    $('ragAsk').innerHTML=(result?.direct||result?.sources?.length)?'Générer '+icon('fleche'):(scope==='direct'?'Préparer la question ':'Voir les sources ')+icon('fleche');
    $('ragCount').disabled=busy||scope==='direct';
    $('ragPreview').hidden=!result?.sources?.length;
    if(result?.answer&&!busy)$('ragAsk').innerHTML='Régénérer '+icon('fleche');
    $('ragScope').disabled=busy||!!anchorId;
    $('stop').disabled=false;$('stop').hidden=!busy;
    $('ragStatus').textContent=message;
    $('ragStatus').classList.toggle('rag-busy',busy);
    $('starters').hidden=!!result||busy;
    show();
  }
  function markdown(text,sources){
    return esc(text).replace(/^#{1,5} (.+)$/gm,'<h3>$1</h3>').replace(/\*\*([^*\n]+)\*\*/g,'<b>$1</b>').replace(/\[([1-9]\d?)\]/g,(raw,n)=>sources[n-1]?`<button data-cite="${n}" class="rag-cite">${raw}</button>`:raw);
  }
  function transcript(){
    return '# '+question+'\n\n'+(providers[result.engine]||'')+' · '+(result.model||'')+(result.personal?' · Contexte personnel utilisé':'')+' · Réponse IA non vérifiée\n\n'+(result.warning?result.warning+'\n\n':'')+result.answer+(result.direct?'\n\nQuestion libre sans sources.':'\n\n## Passages transmis\n\n')+result.sources.map((s,i)=>`[${i+1}] ${s.title} · ${s.state} · ${s.source||s.origin}\n\n${s.excerpt}${s.next?'\n\nAction · '+s.next:''}`).join('\n\n');
  }
  function label(r){
    return esc([providers[r.engine]||'',r.model,r.personal?'Profil · '+r.personal+' fiche(s)':''].filter(Boolean).join(' · '));
  }
  function metrics(r){
    return [r.answer.trim().split(/\s+/).length+' mots',r.elapsedMs?'total '+V2.n(r.elapsedMs/1000)+' s':'',r.first?'premier texte '+V2.n(r.first/1000)+' s':''].filter(Boolean).join(' · ');
  }
  function show(){
    const out=$('ragOutput');if(!out)return;
    const hint=$('compareHint');hint.hidden=!baseline;
    const dual=baseline&&result!==baseline&&!!result?.answer&&!busy;
    if(baseline){
      hint.innerHTML=`<div><b>${dual?'Comparaison A / B':'Référence A · '+label(baseline)}</b>
      <span>${dual?(baseline.signature===result.signature?'Mêmes passages, fiches et paramètres demandés.':'Mêmes passages. Les fiches ou paramètres diffèrent.'):'Choisis un autre modèle puis relance la génération. Recoche les éventuelles fiches de profil.'}</span></div>
      <button id="unpinAnswer" ${busy?'disabled':''}>Quitter la comparaison</button>`;
      $('unpinAnswer').onclick=()=>{baseline=null;show()};
    }else hint.replaceChildren();
    if(!result){out.innerHTML='';return}
    const {sources,answer,model,warning,retrievalMs}=result;
    const final=!!answer;
    out.innerHTML=`${warning?`<p class="rag-warning" role="alert">${esc(warning)}</p>`:''}
      ${final||busy?`<div class="${dual?'compareGrid':'singleAnswer'}">
      ${dual?`<div class="card rag-answer"><div class="overline">A · ${label(baseline)}</div>
        ${baseline.warning?`<p class="rag-warning">${esc(baseline.warning)}</p>`:''}
        <div class="baselineText">${markdown(baseline.answer,sources)}</div><small>${metrics(baseline)}</small></div>`:''}
      <div class="card rag-answer"><div class="overline">${dual?'B · ':''}${label(result)} · Réponse IA non vérifiée</div>
      <div id="writing">${markdown(answer||'',sources)}</div>
      ${final&&!busy?`<small>${metrics(result)}</small>
        ${result.personal?'<p class="personalAlert">Cette réponse peut reprendre ton profil. Vérifie le texte avant toute copie. La note sera exclue du RAG par défaut.</p>':''}
        <div class="rag-actions">${!baseline?'<button id="pinAnswer">Comparer les modèles</button>':''}<button id="ragKeep">Préparer une note liée</button><button id="copy">Copier</button><button id="exportAnswer">Exporter en Markdown</button></div>`:''}</div></div>`:''}
      <div class="section-head"><h2 id="sourceCount">${sources.length} extrait(s)</h2>
      <div class="contextTools"><span class="muted">Recherche · ${Number(retrievalMs).toLocaleString('fr-FR')} ms</span>
      ${(result.direct||sources.length)&&!busy?'<button id="inspect">Vérifier le prochain envoi</button>':''}</div></div>
      ${!result.direct&&!sources.length?noticeEmpty():''}
      <div class="rag-sources">${sources.map((s,i)=>`<article id="ragSource${i+1}" class="card" tabindex="-1">
        <div class="overline">${!final&&!busy?`<input type="checkbox" data-use="${i}" aria-label="Inclure le passage ${i+1}" ${chosen.has(s.uid)?'checked':''}>`:''}
        [${i+1}] · ${esc(s.code||s.origin)}${s.anchored?' · Point de départ':s.related?' · Note liée':''}</div>
        <h3>${esc(s.title)}</h3><div><span class="tag">${esc(s.domain)}</span><span class="tag">${esc(s.state)}</span></div>
        <p class="rag-text">${esc(s.excerpt)}</p><details><summary>Lire le passage et sa provenance</summary>
        <p>${esc(s.excerpt)}</p>${s.next?`<p>Action proposée · ${esc(s.next)}</p>`:''}
        <small>${esc(s.source||'Origine non précisée')} · Caractères ${s.start+1} à ${s.start+Array.from(s.excerpt).length}</small></details>
        <div class="rag-actions">${s.code?`<button data-book="${s.code}">Lire la fiche ${s.code}</button>`:button('Ouvrir la note','edit',s.id)+noteLink(entry(s.id))}</div></article>`).join('')}</div>`;
    const count=()=>{
      if(result.direct){$('sourceCount').textContent='Question libre · sans extraits';return}
      $('sourceCount').textContent=final||busy?sources.length+' extraits du contexte':chosen.size+' / '+sources.length+' extraits sélectionnés';
      if($('inspect'))$('inspect').disabled=!chosen.size;
      if(!final&&!busy&&sources.length){$('ragAsk').disabled=!chosen.size;$('ragAsk').innerHTML='Générer · '+chosen.size+' '+icon('fleche')}};

    count();
    if($('inspect'))$('inspect').onclick=()=>Hub.inspect(context());
    if($('pinAnswer'))$('pinAnswer').onclick=()=>{
      baseline=result;show();$('ragPanel').scrollIntoView({block:'start'});$('ragModel').focus({preventScroll:true});
    };
    for(const b of out.querySelectorAll('[data-use]'))b.onchange=()=>{const id=sources[b.dataset.use].uid;b.checked?chosen.add(id):chosen.delete(id);count()};
    for(const b of out.querySelectorAll('[data-book]'))b.onclick=()=>{bookId=b.dataset.book;docs=category(sourceCard(bookId));bookGroup=bookSearch='';act('page','Carnet');window.scrollTo(0,0)};
    for(const b of out.querySelectorAll('[data-cite]'))b.onclick=()=>{
      const s=$('ragSource'+b.dataset.cite);s.querySelector('details').open=true;s.focus();s.scrollIntoView({block:'center'});
    };
    if($('ragKeep')){
      $('copy').onclick=async()=>{
        try{if(desktop)desktop.postMessage({mode:'copy',text:transcript()});else await navigator.clipboard.writeText(transcript());$('copy').textContent='Copié'}catch{$('copy').textContent='Copie indisponible'}
      };
      $('exportAnswer').onclick=()=>download('CORTEX-'+date()+'.md',transcript(),'text/markdown');
      $('ragKeep').onclick=()=>{
        let body=transcript();
        if(body.length>100000){alert('Ce dossier dépasse la taille d’une note. Exporte-le en Markdown.');return}
        edit(null,'Hypothèse',body);$('fTitle').value=question.trim().slice(0,160);
        $('fSource').value='RAG · '+providers[result.engine]+' · '+model+' · '+date();
        if(result.personal)$('fPrivate').checked=true;
        for(const o of $('fLinks').options)o.selected=sources.some(s=>!s.code&&s.id===o.value);
      };
    }
  }
  function noticeEmpty(){return '<p class="card">Aucun extrait pertinent. Modifie la question ou le périmètre. Rien n’a été envoyé au moteur.</p>'}
  async function detect(){
    if(engine==='mlx'){$('ragEngineInfo').textContent='Alias fixe du serveur MLX LM · default_model';return}
    const seq=++detectSeq,target=$('ragEngineInfo'),provider=engine;
    if(!target)return;
    $('ragDetect').disabled=true;
    try{
      if(!await V2.permit(provider)||!target.isConnected||seq!==detectSeq)return;
      target.textContent='Recherche locale…';
      const data=await api('models',{engine:provider});
      if(!target.isConnected||seq!==detectSeq)return;
      data.models=data.models.filter(s=>!/cloud|embed|rerank/i.test(s));
      const first=data.models.find(n=>/qwen[-_. ]?4/i.test(n))||data.models.find(n=>/qwen/i.test(n))||data.models[0];
      if(!models[engine]&&first){models[engine]=first;$('ragModel').value=first}
      inventories[engine]=data;
      listModels();
    }catch(e){if(target.isConnected&&seq===detectSeq){
      delete inventories[provider];listModels();target.textContent=e.message+' Port '+V2.config.ports[provider]+'.';
    }}
    finally{if(target.isConnected&&seq===detectSeq)$('ragDetect').disabled=busy}
  }
  async function ask(preview){
    if(busy)return;
    if(!question.trim()){message='Saisis une question.';update();$('ragQuestion').focus();return}
    if(result&&result.revision!==revision)clear();
    previous=result;detectSeq++;
    const id=++requestId;
    preview=preview||!result;
    busy=true;message=preview?'Recherche des passages…':'Préparation de la requête…';update();
    controller=new AbortController();
    try{
      await queue;if(id!==requestId)return;
      if(blocked)throw Error('Sauvegarde bloquée. Vérifie le coffre local.');
      const params=optionsForRequest();
      if(!result||preview){
        const found=await api('rag',{...params,preview:true});
        if(id!==requestId)return;
        baseline=null;result=found;chosen=new Set(found.sources.map(s=>s.uid));
      }
      message='';
      if(preview||(!result.direct&&!result.sources.length)){message=result.direct?'Question libre. Aucun passage de ta mémoire ne sera transmis.':result.sources.length?'Vérifie les passages ci-dessous avant de générer.':'';return;}
      if(!chosen.size&&!result.direct)throw Error('Sélectionne un passage pour générer la réponse.');
      if(!live())return;
      if(!await V2.permit(engine)){message='Envoi annulé.';return}
      if(id!==requestId)return;
      if(!models[engine]){
        await detect();if(id!==requestId)return;
        if(!models[engine])throw Error('Choisis un modèle de conversation. Les extraits sont déjà disponibles.');
      }
      const selected=result.sources.filter(s=>chosen.has(s.uid));
      if(!live()||revision!==result.revision)throw Error('Relance la recherche pour actualiser les passages.');
      const prior=result,paramsToSend=context();
      const cfg=V2.config;
      const metadata={engine,personal:paramsToSend.profileIds.length,
        signature:JSON.stringify([paramsToSend.profileIds,format,cfg.temperature,cfg.topP,cfg.style,cfg.ceiling,cfg.context])};
      Hub.reset();
      message='Génération locale · '+providers[engine]+'…';
      result={...result,...metadata,sources:selected,model:models[engine],answer:'',warning:'',first:0,elapsedMs:0};update();
      $('ragOutput')?.scrollIntoView({block:'nearest'});
      const started=performance.now();let first=0;
      const res=await fetch('/api/rag/stream',{method:'POST',headers:{'X-Cortex-Token':TOKEN,'Content-Type':'application/json'},signal:controller.signal,
        body:JSON.stringify(paramsToSend)});
      if(!res.ok)throw Error((await res.json()).error||'Erreur locale.');
      const reader=res.body.getReader(),decoder=new TextDecoder();
      let tail='',complete=false,last=0;
      while(true){
        const {value,done}=await reader.read();
        if(id!==requestId)return;
        tail+=decoder.decode(value,{stream:!done});
        const lines=tail.split('\n');tail=lines.pop();
        for(const line of lines){
          if(!line)continue;
          const part=JSON.parse(line);
          if(part.error)throw Error(part.error);
          if(part.delta){
            if(!first)first=Math.round(performance.now()-started);
            result.answer+=part.delta;
            if(performance.now()-last>85){if($('writing'))$('writing').textContent=result.answer;last=performance.now()}
          }
          if(part.result){
            complete=true;
            if(part.result.answer)result={...part.result,...metadata,first};
            else if(result.answer)result.warning='Réponse partielle. '+(part.result.warning||'');
            else {result=prior;message=part.result.warning||'Pas de réponse. Vérifie le moteur.';}
          }
        }
        if(done)break;
      }
      if(!complete)throw Error('Le flux s’est interrompu avant la fin.');
      if(result!==prior)message='';
    }catch(e){if(id===requestId){
      message=e.message;
      if(result?.answer&&result!==previous)result.warning='Réponse incomplète.';
      else result=previous;
    }}
    finally{if(id===requestId){previous=null;busy=false;controller=null;update()}}
  }

  function suggest(){
    const root=$('ragLinks'), source=entry(anchorId);
    if(!root || !source)return;
    const picks=Suggestions.rank(db.entries,anchorId)
      .filter(x=>!Suggestions.hidden.has(Suggestions.key(anchorId,x.e.id))).slice(0,3);
    root.innerHTML=picks.map(({e,words},i)=>`<div class="rag-suggestion"><div>${esc(e.title)}
      <small>Termes communs · ${esc(words.join(', '))}</small></div>
      <div class="rag-actions"><button data-link="${i}">Relier</button><button data-hide="${i}">Écarter</button></div></div>`).join('') || '<p>Aucun autre rapprochement à proposer.</p>';
    for(const b of root.querySelectorAll('[data-hide]'))b.onclick=()=>{
      Suggestions.hidden.add(Suggestions.key(anchorId,picks[b.dataset.hide].e.id));suggest();
    };
    for(const b of root.querySelectorAll('[data-link]'))b.onclick=async()=>{
      const target=picks[b.dataset.link].e;
      if(busy){message="Attends la fin de la recherche pour modifier la carte.";show();return;}
      if(blocked || source.links.includes(target.id) || target.links.includes(source.id))return;
      source.links.push(target.id);source.updated=date();
      await save();
      if(root.isConnected){suggest();show();}
    };
  }
  function mount(){
    if(!live())return;
    V2.refresh();Hub.mount();
    LocalEngine.mount(()=>{models.embedded=LocalEngine.name;contextLabel();V2.refresh()});
    if($('localSwitch'))$('localSwitch').onclick=()=>{
      if(engine==='embedded')return;
      engine='embedded';detectSeq++;message='';engineView();update();
    };
    if($('viewDocs'))$('viewDocs').onclick=()=>{docs='docs';bookSearch=bookGroup=bookId='';act('page','Carnet')};
    const input=$('ragQuestion');
    input.oninput=()=>{question=input.value;clear();update()};
    input.onkeydown=e=>{if((e.metaKey||e.ctrlKey)&&e.key==='Enter'){e.preventDefault();ask(false)}};
    $('ragModel').oninput=e=>{models[engine]=$('ragModel').value.trim();modelView()};
    $('ragDetect').onclick=detect;
    $('rememberModel').onclick=async e=>{
      const button=e.currentTarget,provider=engine,model=models[engine];
      const remove=model===V2.config.favorites[engine];
      if(!remove&&!confirm('Utiliser « '+model+' » par défaut avec '+providers[engine]+' ? Son identifiant sera enregistré en clair dans les réglages sur ce Mac.'))return;
      button.disabled=true;
      try{
        await V2.remember(provider,remove?'':model);
        if(button.isConnected)modelView();
      }catch(err){alert(err.message)}
      finally{if(button.isConnected)button.disabled=busy}
    };
    $('ragAsk').onclick=()=>ask(false);
    $('ragPreview').onclick=()=>ask(true);
    $('ragReset').onclick=()=>{anchor('');render();$('ragQuestion').focus()};
    if($('ragUnpin'))$('ragUnpin').onclick=()=>{clear();anchorId='';scope=V2.config.scope;render()};
    $('ragScope').onchange=e=>{scope=e.target.value;clear();update()};
    $('ragCount').onchange=e=>{limit=Number(e.target.value);clear();update()};
    for(const b of live().querySelectorAll('[data-fmt]'))b.onclick=()=>{format=b.dataset.fmt;update()};
    for(const b of live().querySelectorAll('[data-engine]'))b.onclick=()=>{
      if(b.dataset.engine===engine)return;
      engine=b.dataset.engine;detectSeq++;message='';
      engineView();update();
    };
    for(const b of live().querySelectorAll('.rag-example'))b.onclick=()=>{if(!busy){input.value=b.dataset.q||b.textContent;input.oninput();input.focus()}};
    $('stop').onclick=()=>{
      requestId++;controller?.abort();controller=null;busy=false;
      message='Génération arrêtée.';
      if(result?.answer&&result!==previous)result.warning='Réponse partielle.';
      else result=previous;
      previous=null;update();
    };
    if($('ragSuggestions'))$('ragSuggestions').ontoggle=suggest;
    engineView();update();
  }
  function usePack(title){
    clear();anchorId='';scope='pack';limit=4;format='short';
    question='À partir de la fiche « '+title+' », propose une action concrète et cite ta source.';
    act('page','Assistant IA');
  }
  return {page,usePack,mount,anchor,load,book,openBook,scopes,apply,running:()=>busy};
})();
