/* Profile is stored alongside, never inside, the notes. Reviewing a suggestion
   does not commit it. The model context picker is a separate, one-shot action. */
const Profile=(()=>{
  const names={chat:'Nos échanges',base:'Carte initiale',manual:'Saisie personnelle'};
  const cards=()=>db.profile||[];
  const count=n=>n+' fiche'+(n>1?'s':'');
  let result='';
  function page(){
    return `<section class="persona" id="persona">
      <div class="page-head"><div><h1>Mon profil</h1>
        <p>Choisis les repères qui aideront le modèle à adapter ses réponses.</p></div>
        <div class="personaActions"><button id="personaArchive" ${cards().length>=30?'disabled':''}>Importer mes échanges</button>
        <button id="personaNew" class="primary" ${cards().length>=30?'disabled':''}>${icon('plus')} Nouvelle fiche</button></div></div>
      ${PersonalArchive.panel()}
      <section class="personaIntro">
        <div class="personaBadge" aria-hidden="true"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2 4 5v6c0 5 4 9 8 11 4-2 8-6 8-11V5zM8.5 12l2.5 2.5 5-5"/></svg></div>
        <div><h2>Tu décides à chaque question</h2><p>Les fiches enregistrées restent dans ton coffre. Dans le RAG, tu peux en choisir jusqu’à 5 pour une réponse, dans la limite de 2 400 caractères.</p></div>
        <button data-act="page" data-id="Assistant IA">Ouvrir l’assistant ${icon('fleche')}</button>
      </section>
      <div class="personaTabs">
        <button id="personaStored" aria-pressed="false">Mes fiches <span>${cards().length} / 30</span></button>
        <button id="personaIdeas" aria-pressed="false">Suggestions</button>
        <button id="personaClear" class="personaDanger" ${db.profile?.length===0?'hidden':''}>${cards().length?'Effacer le profil':'Masquer les suggestions'}</button>
      </div>
      <div id="personaMessage" role="status" aria-live="polite">${esc(result)}</div>
      <p class="personaBlurb" id="personaBlurb"></p>
      <div id="personaList"></div>
      <div class="personaSave" hidden id="personaBar">
        <button id="personaAll">Tout sélectionner</button><span id="personaPick" aria-live="polite"></span>
        <button class="primary" id="personaApply" disabled>Ajouter au profil</button>
      </div>
      <details class="personaDetails"><summary>Origine des suggestions et confidentialité</summary>
        <p>Les propositions résument les demandes formulées pour CORTEX et les idées de la carte initiale. Elles sont fournies avec cette version. Il n’y a aucune synchronisation avec ChatGPT.</p>
        <p>Le profil est séparé de la recherche dans les notes. Le coffre SQLite et les exports JSON le conservent en clair. Utilise une copie .cortex pour chiffrer ta sauvegarde. Une suppression concerne le profil actif. Les anciennes révisions et les copies existent encore.</p>
      </details>
      <dialog id="personaEditor" aria-labelledby="personaTitle"><form id="personaForm" autocomplete="off">
        <div class="overline" id="personaSource"></div><h2 id="personaTitle"></h2>
        <label for="personaLabel">Libellé <span id="personaLabelN"></span></label>
        <input id="personaLabel" required placeholder="Ex. Conditions de travail" />
        <label for="personaText">Contexte <span id="personaTextN"></span></label>
        <textarea id="personaText" required rows="6" placeholder="Indique ce qui peut aider le modèle à préciser sa réponse."></textarea>
        <p id="personaHelp">Évite les secrets et les informations sur des tiers. Cette fiche ne sera jamais jointe automatiquement.</p>
        <div class="personaButtons"><button id="personaCancel" type="button">Annuler</button>
        <button class="primary" id="personaSubmit" type="submit">Enregistrer la fiche</button></div>
      </form></dialog>
    </section>`;
  }
  function mount(){
    const root=$('persona');if(!root)return;
    const field=s=>root.querySelector('#persona'+s);
    const msg=text=>{field('Message').textContent=text};
    const initial=!Object.hasOwn(db,'profile');
    const chosen=new Set();
    let proposals=null, ideas=initial, active=[], editing=null, saving=false;
    const remaining=30-cards().length;
    result='';
    async function commit(next,notice){
      if(saving||importCommitting||!root.isConnected)return;
      if(blocked){msg('Sauvegarde bloquée. Vérifie le coffre local.');return}
      const original=db.profile;
      try{next=Vault.validateProfile(next)}catch(e){msg(e.message);return}
      saving=importCommitting=true;
      const nav=document.querySelector('aside');
      nav.inert=root.inert=true;
      try {
        db.profile=next;
        window.Hub?.reset?.();
        await save();
        if(blocked){
          if(original===undefined)delete db.profile;else db.profile=original;
          msg('Profil non enregistré. Vérifie le coffre local.');return;
        }
        if(root.isConnected){result=notice;render();window.scrollTo(0,0)}
      }finally{nav.inert=root.inert=false;saving=importCommitting=false}
    }
    function sync(){
      const n=chosen.size;
      for(const check of root.querySelectorAll('[data-persona-pick]')){
        check.checked=chosen.has(check.value);
        check.disabled=!check.checked&&n>=remaining;
      }
      field('Apply').disabled=!n;
      field('Apply').textContent=n?'Ajouter '+count(n):'Ajouter au profil';
      field('Pick').textContent=n?'Sélection · '+n+' / '+active.length:'Aucune fiche sélectionnée';
      field('All').textContent=n===active.length?'Tout désélectionner':'Tout sélectionner';
      field('All').disabled=active.length>remaining;
    }
    function draw(){
      if(!root.isConnected)return;
      field('Stored').setAttribute('aria-pressed',String(!ideas));
      field('Ideas').setAttribute('aria-pressed',String(ideas));
      field('Bar').hidden=true;
      const box=field('List');
      if(ideas&&!proposals){
        field('Blurb').textContent='Lecture des suggestions locales…';box.replaceChildren();return;
      }
      active=ideas?proposals.filter(x=>!cards().some(y=>y.id===x.id)):cards();
      field('Blurb').textContent=ideas?
        'Vérifie ces propositions issues de nos échanges et de la carte initiale. Coche celles à conserver ou personnalise une fiche avant de l’ajouter.':
        'Ces fiches sont enregistrées dans la mémoire locale. Modifier le profil réinitialise la sélection personnelle du RAG.';
      if(!remaining)field('Blurb').textContent='Le profil contient déjà 30 fiches. Supprime une fiche pour en ajouter une autre.';
      if(!active.length){
        box.innerHTML=`<div class="personaEmpty"><h2>${ideas?'Toutes les suggestions ont été ajoutées':'Ton profil est vide'}</h2><button id="personaEmptySwitch">${ideas?'Voir mes fiches':'Voir les suggestions'}</button></div>`;
        field('EmptySwitch').onclick=()=>switchTo(!ideas);return;
      }
      box.innerHTML=active.map((c,i)=>`<article class="personaCard">
       <div class="personaHead"><span class="personaOrigin ${c.origin}">${names[c.origin]}</span>
       ${ideas?`<input type="checkbox" data-persona-pick value="${esc(c.id)}" aria-label="Retenir ${esc(c.label)}">`:''}</div>
       <h3>${esc(c.label)}</h3><p>${esc(c.text)}</p>
       <div class="personaFoot"><button data-persona-edit="${i}" ${ideas&&!remaining?'disabled':''}>${ideas?'Personnaliser':'Modifier'}</button>
       ${ideas?'':`<button data-persona-delete="${i}" class="personaDanger">Supprimer</button>`}</div>
      </article>`).join('');
      for(const b of box.querySelectorAll('[data-persona-edit]'))b.onclick=()=>editor(active[b.dataset.personaEdit]);
      for(const b of box.querySelectorAll('[data-persona-delete]'))b.onclick=()=>{
        const c=active[b.dataset.personaDelete];
        if(confirm('Supprimer « '+c.label+' » du profil actif ? Les anciennes révisions restent dans l’historique local.'))
          commit(cards().filter(x=>x.id!==c.id),'Fiche supprimée.');
      };
      if(ideas&&remaining){
        field('Bar').hidden=false;
        for(const x of box.querySelectorAll('[data-persona-pick]'))x.onchange=()=>{
          if(x.checked)chosen.add(x.value);else chosen.delete(x.value); sync();
        };
        sync();
      }
    }
    async function switchTo(tab){
      ideas=tab;draw();
      if(ideas&&!proposals){
        try {
          proposals=Vault.validateProfile((await api('profile/suggestions')).items);
          if(ideas)draw();
        }catch{
          if(root.isConnected&&ideas)field('Blurb').textContent='Suggestions indisponibles. Clique sur Suggestions pour réessayer.';
        }
      }
    }
    function lengths(){
      const a=field('Label').value,b=field('Text').value;
      const n=[...a].length,m=[...b].length;
      field('LabelN').textContent=n+' / 70';field('TextN').textContent=m+' / 900';
      field('Submit').disabled=!a.trim()||!b.trim()||n>70||m>900;
    }
    function editor(c=null){
      editing=c;
      field('Title').textContent=!c?'Nouvelle fiche':ideas?'Personnaliser cette suggestion':'Modifier la fiche';
      field('Source').textContent=names[c?.origin||'manual'];
      field('Label').value=c?.label||'';field('Text').value=c?.text||'';
      lengths();field('Editor').showModal();field('Label').focus();
    }
    PersonalArchive.mount(({label,text})=>{
      editor();
      field('Title').textContent='Relire avant d’ajouter';
      field('Label').value=label;
      field('Text').value=text;
      lengths();
      field('Text').focus();
    });
    field('Form').oninput=lengths;
    field('Form').onsubmit=e=>{
      e.preventDefault();lengths();if(field('Submit').disabled)return;
      const label=field('Label').value.trim(),text=field('Text').value.trim();
      const changed=!editing||editing.label!==label||editing.text!==text;
      const card={label,text,id:editing?.id||crypto.randomUUID(),origin:changed?'manual':editing.origin};
      field('Editor').close();
      if(!ideas&&editing&&!changed)return;
      const next=!ideas&&editing?cards().map(c=>c.id===card.id?card:c):[...cards(),card];
      commit(next,'Fiche enregistrée sur ce Mac.');
    };
    field('Cancel').onclick=()=>field('Editor').close();
    field('New').onclick=()=>editor();
    field('Stored').onclick=()=>switchTo(false);
    field('Ideas').onclick=()=>switchTo(true);
    field('All').onclick=()=>{
      if(chosen.size===active.length)chosen.clear();else active.forEach(c=>chosen.add(c.id));sync();
    };
    field('Apply').onclick=()=>{
      if(!ideas||!chosen.size)return;
      const picked=active.filter(c=>chosen.has(c.id));
      commit([...cards(),...picked],picked.length===1?'Fiche ajoutée au profil.':count(picked.length)+' ajoutées au profil.');
    };
    field('Clear').onclick=()=>{
      if(cards().length&&!confirm('Effacer les fiches du profil actif ? Les notes restent intactes. Les anciennes révisions et sauvegardes peuvent encore contenir le profil.'))return;
      commit([],cards().length?'Profil effacé.':'Suggestions masquées.');
    };
    switchTo(ideas);
  }
  return {page,mount};
})();


// The archive stays in the renderer. Only the single, reviewed draft can
// enter a revision. Attachments, assistant replies and hidden messages are ignored.
const PersonalArchive=(()=>{
  function extract(value,json){
    if(!json)return value.split(/\r?\n[ \t]*\r?\n/g,100001).map(s=>({title:'Extrait personnel',text:s.trim()})).filter(x=>x.text);
    const data=JSON.parse(value);
    const chats=Array.isArray(data)?data:Array.isArray(data?.conversations)?data.conversations:[data];
    const rows=[];
    for(const chat of chats){
      if(!chat?.mapping||typeof chat.mapping!=='object')continue;
      const title=typeof chat.title==='string'&&chat.title.trim()?chat.title.trim():'Échange ChatGPT';
      for(const node of Object.values(chat.mapping)){
        const m=node?.message;
        if(m?.author?.role!=='user'||m.metadata?.is_visually_hidden_from_conversation||!Array.isArray(m.content?.parts))continue;
        if(!['text','multimodal_text'].includes(m.content.content_type))continue;
        const text=m.content.parts.filter(x=>typeof x==='string').join('\n').trim();
        if(text)rows.push({title,text,time:Number(m.create_time)||0});
      }
    }
    return rows.sort((a,b)=>b.time-a.time);
  }
  function panel(){
    return `<dialog id="archivePicker" aria-labelledby="archiveHeading">
      <div class="archiveHead"><div><div class="overline">LECTURE LOCALE</div><h2 id="archiveHeading">Retrouver mes mots</h2></div>
        <button id="archiveClose">Fermer</button></div>
      <p>Choisis un fichier <b>conversations.json</b> extrait de ton export ChatGPT ou un document TXT ou Markdown. Limite de 32 Mio par fichier. Les archives ZIP restent fermées.</p>
      <p>Dans un export ChatGPT, seuls tes messages texte sont proposés. Chaque extrait reste dans cette fenêtre jusqu’à sa fermeture. Seule la fiche que tu relis puis enregistres rejoint ton profil.</p>
      <input id="archiveFile" aria-label="Fichier personnel local" type="file" accept=".json,.md,.txt,.markdown">
      <input id="archiveSearch" aria-label="Filtrer les extraits" type="search" autocomplete="off" placeholder="Rechercher par sujet ou par expression…" spellcheck="false" hidden>
      <div id="archiveState" role="status"></div><div id="archiveRows"></div>
      <div class="archiveFoot" hidden><button id="archivePrev">Précédents</button><button id="archiveNext">Suivants</button></div>
    </dialog>`;
  }
  function mount(onDraft){
    const dialog=$('archivePicker'),file=$('archiveFile'),query=$('archiveSearch'),
      list=$('archiveRows'),footer=dialog.querySelector('.archiveFoot'),state=$('archiveState');
    let all=[],hits=[],offset=0,seq=0;
    const batch=12;
    const lower=s=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
    function reset(){
      all=[];hits=[];offset=0;seq++;
      list.replaceChildren();query.value=file.value=state.textContent='';footer.hidden=query.hidden=true;
    }
    function display(){
      const slice=hits.slice(offset,offset+batch);
      state.textContent=hits.length?`${offset+1}–${offset+slice.length} sur ${V2.n(hits.length)} extraits · Choisis un passage à reformuler.`:'Aucun extrait trouvé.';
      list.replaceChildren();list.scrollTop=0;footer.hidden=hits.length<=batch;
      $('archivePrev').disabled=!offset;$('archiveNext').disabled=offset+batch>=hits.length;
      for(const hit of slice){
        const b=document.createElement('button'),title=document.createElement('b'),body=document.createElement('span');
        title.textContent=hit.title.slice(0,120);
        body.textContent=hit.text.slice(0,245)+(hit.text.length>245?'…':'');
        b.append(title,body);
        b.onclick=()=>{
          if(hit.text.length>100000){state.textContent='Extrait trop long. Recopie la partie utile dans une nouvelle fiche.';return}
          const draft={label:[...hit.title.slice(0,150)].slice(0,70).join(''),text:hit.text};
          dialog.close();reset();onDraft(draft);
        };
        list.append(b);
      }
    }
    $('personaArchive').onclick=()=>{reset();dialog.showModal()};
    $('archiveClose').onclick=()=>dialog.close();dialog.onclose=reset;
    $('archivePrev').onclick=()=>{offset=Math.max(0,offset-batch);display()};
    $('archiveNext').onclick=()=>{offset+=batch;display()};
    query.oninput=()=>{
      const q=lower(query.value.trim());
      hits=q?all.filter(x=>lower(x.title).includes(q)||lower(x.text).includes(q)):all;
      offset=0;display();
    };
    file.onchange=async()=>{
      const f=file.files[0];reset();if(!f)return;
      const job=seq;
      if(f.size>32*1024*1024||!/\.(?:json|txt|md|markdown)$/i.test(f.name)){
        state.textContent='Choisis un fichier JSON, TXT ou Markdown de 32 Mio maximum.';return;
      }
      state.textContent='Lecture dans la fenêtre…';
      try{
        const raw=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer());
        if(!dialog.isConnected||job!==seq)return;
        if(raw.includes('\0'))throw Error();
        all=extract(raw,/\.json$/i.test(f.name));
        if(all.length>=100000){all=[];state.textContent='Trop de passages. Utilise une sélection plus courte.';return}
        if(!all.length){state.textContent='Aucun message texte compatible. Essaie une sélection en TXT.';return}
        query.hidden=false;query.oninput();query.focus();
      }catch{if(job===seq)state.textContent='Format non reconnu. Utilise conversations.json décompressé, ou une copie texte en UTF-8.'}
    };
  }
  return {panel,mount};
})();

