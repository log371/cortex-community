// Visible only in the Mac shell. Desktop remains on its original authenticated loopback port.
const Mobile=(()=>{
  let timer=0,serial=0,busy=false,previous='',state=null;
  const control=(action,params={})=>api('mobile',{action,...params});
  const page=()=>`<section id="phonePanel"><div class="page-head"><div><h1>Mobile</h1>
    <p>Relie un iPhone ou un téléphone Android à ce Mac.</p></div><div id="phoneState"></div></div>
    <div id="phoneDesk"></div><div id="phoneNotice" role="status"></div><div id="phoneInbox"></div></section>`;
  function qr(grid){
    let d='';
    grid.forEach((s,y)=>[...s].forEach((v,x)=>{if(v==='1')d+='M'+(x+4)+' '+(y+4)+'h1v1h-1z'}));
    return `<svg class="phoneQR" role="img" aria-label="Adresse locale à scanner" viewBox="0 0 ${grid.length+8} ${grid.length+8}" shape-rendering="crispEdges"><path d="${d}" fill="#07121c"/></svg>`;
  }
  async function run(fn){
    if(busy)return;
    const rev=serial;
    busy=true;clearTimeout(timer);
    $('phoneNotice').textContent='';
    $('phoneDesk').inert=true;$('phoneInbox').inert=true;
    try{await fn()}
    catch(e){if($('phoneNotice'))$('phoneNotice').textContent=e.message}
    finally{
      busy=false;
      if($('phonePanel')){
        $('phoneDesk').inert=false;$('phoneInbox').inert=false;
        if(rev===serial)await refresh();else mount();
      }
    }
  }
  function controls(s){
    if(!s.open)return `<div class="card phoneOptions"><div class="overline">01 · Réseau privé</div><h2>Partager sur mon Wi-Fi</h2>
      <p>Le partage utilise HTTPS sur le réseau choisi. Sur ton téléphone, il faudra installer le certificat public de ce Mac une première fois.</p>
      <div class="phoneFields"><label>Adresse du Mac<select id="phoneAddress">${s.addresses.map(n=>`<option value="${esc(n.address)}">${esc(n.address)} · ${esc(n.name)}</option>`).join('')}</select></label>
      <label>Durée<select id="phoneTime"><option value="15">15 minutes</option><option value="30">30 minutes</option><option selected value="60">1 heure</option><option value="120">2 heures</option></select></label></div>
      ${!s.addresses.length?'<p class="phoneWarn">Aucune adresse Wi-Fi ou Ethernet privée détectée. Vérifie le réseau du Mac puis actualise.</p>':''}
      <label class="phoneAI"><input type="checkbox" id="phoneAI" ${LocalEngine.ready?'':'disabled'}> Autoriser aussi les réponses du modèle intégré</label>
      <p>${LocalEngine.ready?esc(LocalEngine.name)+' · soumis au verrouillage et au délai d’autorisation du moteur.':'Pour générer depuis le téléphone, démarre un GGUF dans Assistant IA avant d’ouvrir le partage.'}</p>
      <div class="toolbar"><button class="primary" id="phoneStart" ${s.addresses.length?'':'disabled'}>Activer le partage ${icon('fleche')}</button><button id="phoneRefresh">Actualiser</button></div></div>
      <div class="card"><div class="overline">02 · Accès depuis le téléphone</div><h2>Ce que tu partages</h2>
      <p>Une fois le jumelage validé, un seul téléphone peut lire les notes actives, les liens et les passages du carnet. Il peut aussi t’envoyer des captures à classer ici.</p>
      <p>Les notes privées, les archives, le profil, les réglages et les clés restent inaccessibles. Le téléphone ne peut ni modifier ni supprimer une note du Mac.</p>
      <p>Le partage s’arrête à l’échéance ou à la fermeture de CORTEX. Garde le Mac éveillé sur un réseau de confiance.</p></div>`;
    return `<div class="card">
      <div class="overline">01 · Première utilisation</div><h2>Installer le certificat du Mac</h2>
      <p>Exporte le certificat public et transfère-le directement sur ton téléphone par AirDrop ou USB. CORTEX a créé une autorité dédiée à cette adresse et supprimé sa clé de signature.</p>
      <button id="phoneCert">Exporter CORTEX-Mobile.cer</button>
      <details class="phoneGuide"><summary>Instructions iPhone et Android</summary><p><b>iPhone</b> · Ouvre le fichier et installe le profil dans Réglages → Général → VPN et gestion de l’appareil. Dans Général → Informations → Réglages des certificats, active la confiance pour cette autorité CORTEX.</p>
      <p><b>Android</b> · Dans les paramètres de sécurité, recherche « Installer un certificat » puis « Certificat CA ». Choisis le fichier transféré. Les menus varient selon le constructeur.</p>
      <p>Une autorité approuvée modifie la confiance HTTPS du téléphone. Utilise uniquement ton propre fichier, vérifie son origine et retire l’autorité quand tu ne l’utilises plus. Si une alerte persiste, arrête la connexion.</p></details>
      <small>Empreinte SHA-256 du certificat public</small><code>${esc(s.fp)}</code></div>
      <div class="card phonePair">
      <div class="overline">02 · Même Wi-Fi</div><h2>${s.connected?'Téléphone jumelé':'Scanner depuis le téléphone'}</h2>
      ${s.connected?`<p>Appareil connecté · ${esc(s.phone)}</p><p>${s.model?'Modèle autorisé · '+esc(s.model):'Lecture, recherche et captures. IA verrouillée.'}</p>
        <button id="phoneRevoke">Révoquer ce téléphone</button>`:`<div class="phoneScan">${qr(s.qr)}<div><p>Ouvre ce lien dans Safari ou Chrome et ajoute la page à l’écran d’accueil. Lance ensuite l’icône pour afficher ton code.</p>
        <code>${esc(s.url)}</code></div></div>
        <p id="pairWaiting"></p>
        <form id="pairForm"><label for="pairCode">Code affiché sur ton téléphone</label><div class="phoneFields"><input id="pairCode" inputmode="numeric" maxlength="7" placeholder="000 000" autocomplete="off" required><button type="submit" class="primary">Jumeler</button></div></form>`}
        <div class="toolbar"><button id="phoneStop">Arrêter le partage</button><small id="phoneLeft"></small></div>
        <small>Garde ce Mac éveillé et CORTEX ouvert.</small>
      </div>`;
  }
  function bind(s){
    if(!s.open){
      $('phoneRefresh').onclick=()=>mount();
      $('phoneStart').onclick=()=>run(async()=>{
        const ai=$('phoneAI').checked;
        if(ai&&!await V2.permit('embedded'))return;
        $('phoneNotice').textContent='Préparation du partage HTTPS…';
        await control('open',{address:$('phoneAddress').value,minutes:Number($('phoneTime').value),ai});
        if($('phoneNotice'))$('phoneNotice').textContent='';
      });
      return;
    }
    $('phoneCert').onclick=()=>run(async()=>{
      const cert=await control('certificate');
      desktop.postMessage({mode:'mobileCert',name:'CORTEX-Mobile.cer',text:cert.der});
    });
    if($('pairForm'))$('pairForm').onsubmit=e=>{
      e.preventDefault();
      const code=$('pairCode').value.replace(/\s+/g,'');
      if(!/^[0-9]{6}$/.test(code)){$('phoneNotice').textContent='Saisis les six chiffres affichés sur ton téléphone.';return}
      run(()=>control('approve',{code}));
    };
    if($('phoneRevoke'))$('phoneRevoke').onclick=()=>run(()=>control('revoke'));
    $('phoneStop').onclick=()=>run(()=>control('stop'));
  }


  let lightTimer;
  function light(s){
    clearTimeout(lightTimer);
    const nav=document.querySelector('#nav [data-id="Mobile"]');
    if(!nav)return;
    document.body.classList.toggle('mobileSharing',s.open);
    nav.title=s.open?'Partage actif · '+Math.ceil(s.seconds/60)+' min restantes':'Connexion au téléphone';
    if(s.open)lightTimer=setTimeout(async()=>{
      if($('phonePanel'))return;
      try{light(await control('check'))}catch{document.body.classList.remove('mobileSharing')}
    },5000);
  }
  function draw(s){
    light(s);
    const changed=!state||s.open!==state.open||s.connected!==state.connected||s.model!==state.model||s.address!==state.address;
    state=s;
    if(changed){
      $('phoneState').innerHTML=`<span class="tag">${s.connected?'Téléphone connecté':s.open?'Partage actif':'Partage désactivé'}</span>`;
      $('phoneDesk').innerHTML=controls(s);bind(s);
    }
    if(s.error&&!$('phoneNotice').textContent)$('phoneNotice').textContent=s.error;
    if($('phoneLeft'))$('phoneLeft').textContent=Math.ceil(s.seconds/60)+' min restantes';
    if($('pairWaiting'))$('pairWaiting').textContent=s.pending?'Demande reçue · saisis le code de ton propre appareil.':'En attente d’un téléphone…';
    const stamp=JSON.stringify(s.inbox.map(v=>v.id));
    if(stamp===previous)return;
    previous=stamp;
    $('phoneInbox').innerHTML=`<div class="section-head"><h2>Captures du téléphone · ${s.inbox.length}</h2></div>
      ${s.inbox.length?'<p class="muted">Les captures en attente restent sur ce Mac, en dehors de la mémoire, du RAG et des sauvegardes. Une capture classée devient une observation à examiner.</p>':'<p class="muted">Les idées envoyées depuis le téléphone arriveront ici.</p>'}
      ${s.inbox.map(item=>`<details class="card captureItem"><summary>${esc(item.title)}</summary><small>Reçue le ${esc(item.stamp)} UTC</small>
        <p>${esc(item.body)}</p>
        <div class="toolbar"><button class="primary" data-keep="private" data-key="${item.id}">Classer en privé</button>
        <button data-keep="public" data-key="${item.id}">Ajouter à la mémoire partagée</button>
        <button data-keep="discard" data-key="${item.id}">Supprimer</button></div></details>`).join('')}`;
    for(const b of $('phoneInbox').querySelectorAll('[data-keep]'))b.onclick=()=>{
      const mode=b.dataset.keep,id=b.dataset.key;
      if(mode==='discard'&&!confirm('Supprimer définitivement cette capture en attente ?'))return;
      run(async()=>{
        if(mode==='discard')return control('discard',{id});
        if(importCommitting||blocked)throw Error('Sauvegarde bloquée ou en cours.');
        importCommitting=true;
        try{
          await queue;
          if(blocked)throw Error('Sauvegarde bloquée.');
          const r=await control('keep',{revision,id,private:mode==='private'});
          db=r.data;revision=r.revision;
          status('Mémoire locale · révision '+revision);
          $('phoneNotice').textContent=mode==='private'?'Capture classée en privé.':'Capture ajoutée à la mémoire.';
        }finally{importCommitting=false}
      });
    };
  }
  async function refresh(){
    clearTimeout(timer);
    const id=++serial;
    if(!$('phonePanel')||busy)return;
    try{
      const data=await control('status');
      if(id===serial&&$('phonePanel')&&!busy)draw(data);
    }catch(e){if($('phonePanel'))$('phoneNotice').textContent=e.message}
    if(id===serial&&$('phonePanel')&&state?.open)timer=setTimeout(refresh,2700);
  }
  async function mount(){
    clearTimeout(timer);serial++;state=null;previous='';
    await LocalEngine.load();await refresh();
  }
  return {page,mount};
})();

