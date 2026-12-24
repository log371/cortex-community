// Optional profile data lives in the current request controls only.
// A new page, question or send discards every tick. No model call from inspect().
window.Hub=(()=>{
  const profile=()=>db.profile||[];
  const checks=()=>Array.from(document.querySelectorAll('#profilePick [data-share]'));
  function picker(){
    const items=profile();
    return `<details id="profilePick">
      <summary>Contexte personnel <span id="profileCount">Aucune fiche jointe</span></summary>
      <div class="pickBody">
      <p>${items.length?'Coche jusqu’à 5 fiches pour le prochain envoi. La sélection est ensuite effacée.':'Relis les suggestions et enregistre ton choix dans Mon profil pour l’utiliser ici.'}</p>
      ${items.length?`<div class="pickList">${items.map(c=>`<label>
        <input type="checkbox" data-share value="${esc(c.id)}">
        <span><b>${esc(c.label)}</b>${esc(c.text)}</span></label>`).join('')}</div>`:''}
      <div class="pickActions"><button data-act="page" data-id="Mon profil">Gérer mon profil ${icon('fleche')}</button>
      ${items.length?'<button id="unshare">Tout décocher</button>':''}</div>
      <div role="status" id="pickStatus"></div>
      </div>
    </details>`;
  }
  const ids=()=>checks().filter(x=>x.checked).map(x=>x.value);
  function refresh(check){
    if(!$('profileCount'))return;
    const picked=ids();
    const length=profile().filter(c=>picked.includes(c.id)).reduce((n,c)=>n+[...c.text].length+[...c.label].length,0);
    if(check&&(picked.length>5||length>2400)){
      check.checked=false;
      refresh();
      $('pickStatus').textContent='Limite atteinte · 5 fiches et 2 400 caractères au total.';
      return;
    }
    $('profileCount').textContent=picked.length?picked.length+' / 5 · '+V2.n(length)+' car.':'Aucune fiche jointe';
    $('profileCount').classList.toggle('shared',!!picked.length);
    $('pickStatus').textContent='';
  }
  function reset(){
    for(const x of checks())x.checked=false;
    refresh();
  }
  function mount(){
    for(const check of checks())check.onchange=()=>refresh(check);
    if($('unshare'))$('unshare').onclick=reset;
    refresh();
  }
  async function inspect(params){
    const button=$('inspect');
    if(!button||(!params.selected.length&&params.scope!=='direct'))return;
    const service=V2.providers[params.engine],port=V2.config.ports[params.engine];
    const missing=!params.model;
    button.disabled=true;
    try{
      const data=await api('rag/context',{...params,model:params.model||'à-choisir'});
      if(!button.isConnected||revision!==params.revision)return;
      const dialog=document.createElement('dialog');
      dialog.id='inspector';dialog.setAttribute('aria-labelledby','inspectTitle');
      dialog.innerHTML=`<div class="inspectBar"><div>
        <div class="overline">Aperçu local · aucun appel au moteur</div><h2 id="inspectTitle">Avant l’envoi</h2></div>
        <button autofocus>Fermer</button></div>
        <div class="inspectContent"><p>${params.engine==='embedded'?'CORTEX · canal privé':esc(service)+' · 127.0.0.1:'+port+esc(data.route)}<br>
        ${missing?'Choisis un modèle avant de générer.':esc(params.model)} · ${params.selected.length} extrait(s) · ${params.profileIds.length} fiche(s) personnelle(s)</p>
        <div class="inspectBudget ${data.fit?'':'over'}"><b>≈ ${V2.n(data.estimated)} en entrée + ${V2.n(data.output)} en sortie</b>
        <span>${V2.n(data.context)} tokens de contexte configurés</span></div>
        <p>${data.fit?'Estimation à vérifier selon le modèle.':'Le budget est dépassé. Réduis le format ou les extraits avant de générer.'} La clé de session reste masquée.</p>
        <h3>Consignes système</h3><pre id="inspectSystem"></pre>
        <h3>Question et données</h3><pre id="inspectInput"></pre>
        <h3>Paramètres du moteur</h3><pre id="inspectOptions"></pre></div>`;
      dialog.querySelector('#inspectSystem').textContent=data.messages[0].content;
      dialog.querySelector('#inspectInput').textContent=JSON.stringify(JSON.parse(data.messages[1].content),null,2);
      dialog.querySelector('#inspectOptions').textContent=JSON.stringify(data.parameters,null,2);
      dialog.querySelector('button').onclick=()=>dialog.close();
      dialog.onclose=()=>dialog.remove();
      document.body.append(dialog);dialog.showModal();
    }catch(e){if(button.isConnected)alert(e.message)}
    finally{if(button.isConnected)button.disabled=!document.querySelector('[data-use]:checked')&&!!document.querySelector('[data-use]')}
  }
  function help(engine){
    const port=V2.config.ports[engine];
    const modes={
      lmstudio:['LM Studio sur Mac','Charge un modèle puis démarre le serveur dans Developer. Garde ce choix pour les modèles MLX de LM Studio.'],
      omlx:['oMLX sur Apple Silicon','Choisis un modèle ou un alias de conversation. Vérifie le cache et le mode hors ligne du serveur.',`omlx serve --host 127.0.0.1 --port ${port} --model-dir "$HOME/.omlx/models"`],
      mlx:['MLX LM sur Apple Silicon','Le modèle est celui chargé au lancement de mlx_lm.server. Pour le changer, relance ce serveur.',`HF_HUB_OFFLINE=1 mlx_lm.server --model "/chemin/modele" --host 127.0.0.1 --port ${port}`],
      ollama:['Ollama','Utilise un modèle installé. Désactive les fonctions cloud dans Ollama et redémarre le service.',`OLLAMA_NO_CLOUD=1 OLLAMA_HOST=127.0.0.1:${port} ollama serve`],
      llamacpp:['llama.cpp · GGUF','Utilise un serveur récent avec un fichier GGUF local et un alias de conversation.',`llama-server -m "/chemin/modele.gguf" --host 127.0.0.1 --port ${port} --alias qwen-local --offline`],
      openai:['Serveur compatible OpenAI','Vérifie que le serveur fonctionne hors ligne. Routes requises pour la détection et la génération en flux.','GET /v1/models\nPOST /v1/chat/completions']
    };
    const [label,body,code]=modes[engine];
    $('help').innerHTML=`<strong>${label}</strong><p>${body}</p>
    ${code?`<details><summary>${engine==='openai'?'Routes locales':'Exemple de lancement'}</summary><code>${esc(code)}</code></details>`:''}
    ${desktop&&['omlx','lmstudio'].includes(engine)?`<button id="launchStudio">Ouvrir ${V2.providers[engine]} ${icon('fleche')}</button>`:''}`;
    if($('launchStudio'))$('launchStudio').onclick=()=>desktop.postMessage({mode:engine==='omlx'?'omlx':'studio'});
  }
  return {mount,picker,ids,reset,inspect,help};
})();
