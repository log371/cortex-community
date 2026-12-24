async function communityWelcome(){
  const data=await api('settings').catch(()=>null);
  if(!data || data.configured)return;
  const dialog=document.createElement('dialog');
  dialog.id='communityStart';
  dialog.setAttribute('aria-labelledby','startTitle');
  dialog.innerHTML=`<style>
  #communityStart{box-sizing:border-box;width:min(510px,94vw);background:#101d26;color:#ecf6fa;border:1px solid #39545c;border-radius:22px;padding:32px;box-shadow:0 24px 90px #0007;text-align:left}
  #communityStart::backdrop{background:#071016bc;backdrop-filter:blur(8px)}
  #communityStart h1{color:inherit;font-size:28px;line-height:1.18;letter-spacing:-.8px;margin:12px 0}
  #communityStart small{color:#88dcc6;font-weight:650;letter-spacing:2px}
  #communityStart p{color:#baccd4;line-height:1.5;font-size:14px;margin:10px 0 18px}
  #communityStart label{display:block;color:inherit;font-size:14px;margin-top:18px}
  #communityStart select,#communityStart button{background:#1c303b;color:inherit;width:100%;border:1px solid #45606b;border-radius:10px;margin:7px 0 0;padding:11px;min-height:42px}
  #communityStart button.primary{background:#8de0c7;color:#09271f;font-weight:650}
  #communityStart [hidden]{display:none}
  #communityStart output{display:block;color:#bfd5df;margin:12px 0;font-size:13px}
  </style><small>CORTEX COMMUNITY</small><h1 id="startTitle">Ta mémoire locale</h1>
  <p>Crée tes notes, importe des documents et retrouve-les sur cet appareil. Tu peux ajouter un moteur IA à tout moment dans Réglages.</p>
  <div id="machine"></div><label>Mode de démarrage<select id="provider"><option value="">Notes et recherche sans IA</option></select></label>
  <button id="probe" hidden></button><output role="status" aria-live="polite"></output>
  <button class="primary" id="begin">Ouvrir mon espace</button>`;
  document.body.append(dialog);
  const q=s=>dialog.querySelector(s), select=q('select'), probe=q('#probe'), out=q('output'), begin=q('#begin');
  const cfg=data.settings;
  q('#machine').textContent=[data.hardware.chip,data.hardware.ram?data.hardware.ram+' Go de mémoire':''].filter(Boolean).join(' · ')||'Stockage local';
  for(const [key,label] of Object.entries(V2.providers))select.add(new Option(label,key));
  if(LocalEngine.available)select.add(new Option('Fichier GGUF sur ce Mac','embedded'));
  function busy(value){select.disabled=probe.disabled=begin.disabled=value;}
  function update(){
    const port=cfg.ports[select.value];
    probe.hidden=!port;
    probe.textContent='Tester le service sur 127.0.0.1:'+port;
    out.textContent=port?'Test facultatif. Seule la liste des modèles sera demandée.':select.value?'Choisis ton fichier dans Assistant IA après ouverture.':'Aucun moteur ne sera contacté.';
  }
  select.onchange=update;
  probe.onclick=async()=>{
    const engine=select.value;
    busy(true);out.textContent='Vérification en cours…';
    try{
      await api('access',{engine,port:cfg.ports[engine],minutes:5,allow:true});
      const r=await api('models',{engine});
      out.textContent=r.models.length?'Service détecté · '+r.models.slice(0,3).join(', '):'Service détecté. Aucun modèle annoncé.';
    }catch{out.textContent='Service indisponible ou protégé. Vérifie le port et la clé dans Réglages.'}
    finally{try{await api('access',{engine:''})}catch{out.textContent='Fermeture de l’accès non confirmée. Quitte puis relance CORTEX.'}if(V2.syncGate)await V2.syncGate();busy(false)}
  };
  begin.onclick=async()=>{
    busy(true);
    try{
      await api('settings',{...cfg,engine:select.value||cfg.engine,scope:'all'});
      await Rag.load();dialog.close();dialog.remove();render();
    }catch{out.textContent='Enregistrement impossible. Vérifie les droits du dossier de données.';busy(false)}
  };
  dialog.oncancel=e=>{if(begin.disabled)e.preventDefault()};
  update();dialog.showModal();
}
