'use strict';
const $=s=>document.querySelector(s), view=$('#view'), sheet=$('#sheet'), dock=$('nav'), link=$('#connection');
const paths={
  home:'M3 10 12 3 21 10V20H15V14H9V20H3Z', search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l5 5',
  plus:'M12 5V19M5 12H19', close:'M6 6 18 18M6 18 18 6', right:'m9 6 6 6-6 6', arrow:'M4 12H20M14 6 20 12 14 18',
  ai:'M10 3 Q10 12 2 12 Q10 12 10 21 Q10 12 18 12 Q10 12 10 3Z M19 3V9M16 6H22',
  map:'M9 5a3 3 0 1 1 6 0 3 3 0 1 1-6 0 M2 18a3 3 0 1 1 6 0 3 3 0 1 1-6 0M16 18a3 3 0 1 1 6 0 3 3 0 1 1-6 0 M10.5 8 6.5 15M13.5 8 17.5 15M8 18H16',
  note:'M5 3H15L20 8V21H5ZM14 3V9H20 M9 13H16M9 17H14',star:'M12 2 15 8.5 22 9.5 17 14.5 18 21 12 18 6 21 7 14.5 2 9.5 9 8.5Z',
  lab:'M9 3H15M10 3V10L4 20Q4 21 5 21H19Q20 21 20 20L14 10V3M8 14H16',
  book:'M12 5Q6 2 2 4V19Q6 17 12 20 Q18 17 22 19V4Q18 2 12 5V20',
  phare:'M7 21H17M9 21 10 10H14L15 21M8 10H16M9 9V6L12 3 15 6V9 M3 6 6 7 M2 11 6 9 M21 6 18 7M22 11 18 9',
  shield:'M12 2 21 6V11Q21 18 12 22Q3 18 3 11V6Z M8 12 11 15 16 9',
  wifi:'M2 8Q12-1 22 8M5 12Q12 6 19 12M8 16Q12 12 16 16M12 20H12.1',
  folder:'M2 6Q2 4 4 4H9L12 7H20Q22 7 22 9V18Q22 20 20 20H4Q2 20 2 18Z',
  mac:'M4 5H20V17H4ZM2 20H22',ok:'m4 12 5 5L20 6',back:'M20 12H4M10 6 4 12 10 18',
  edit:'M16 4 20 8 9 19 4 20 5 15ZM14 6 18 10',refresh:'M20 8A9 9 0 1 0 20 16M20 3V8H15'
};
const icon=k=>`<svg class="ic" aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[k]}"/></svg>`;
const esc=v=>String(v??'').replace(/[<>"'&]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const button=(act,body,cls='',id='')=>`<button type="button" class="${cls}" data-act="${act}" data-id="${esc(id)}">${body}</button>`;
const fmt=(d,opts)=>new Intl.DateTimeFormat('fr-FR',opts).format(d);
const clean=()=>{sheet.close();sheet.replaceChildren()};
const modal=html=>{sheet.innerHTML=`<div class="grab"></div>${html}`;if(!sheet.open)sheet.showModal();sheet.scrollTop=0};
const head=(name,back=false)=>`<div class="sheetHead">${back?button('back',icon('back'),'round'):''}<strong>${esc(name)}</strong><button class="round" data-act="close" aria-label="Fermer">${icon('close')}</button></div>`;
let token=0,page='idle',access={},poll,searchTimer,searchSeq=0,msgTimer,query='',kind='all',home,selected='',stack=[],draft=null,rag={question:'',scope:'all'},drawerSeq=0,generation=0;
function toast(msg){
  const t=$('#toast');t.hidden=false;t.textContent=msg;clearTimeout(msgTimer);msgTimer=setTimeout(()=>t.hidden=true,4200);
}
async function request(op,p={}){
  const epoch=generation,control=new AbortController(),timeout=setTimeout(()=>control.abort(),op==='answer'?610000:11000);
  try{
    const r=await fetch('/m/'+op,{method:'POST',headers:{'X-Cortex-Mobile':'1','Content-Type':'application/json'},
      body:JSON.stringify(p),signal:control.signal,cache:'no-store',credentials:'same-origin',redirect:'error'});
    let data=await r.json();
    if(epoch!==generation)throw Error('Session terminée.');
    if(r.status===401)reset('Accès révoqué ou expiré.');
    if(!r.ok)throw Error(data.error||'Demande refusée.');
    return data;
  }catch(e){if(e instanceof TypeError||e.name==='AbortError')throw Error('Mac inaccessible. Vérifie le Wi-Fi et le partage.');throw e}
  finally{clearTimeout(timeout)}
}
function visible(pageName){
  page=pageName;token++;clearTimeout(searchTimer);$('#toast').hidden=true;
  dock.querySelectorAll('button').forEach(b=>b.setAttribute('aria-current',b.dataset.act===page?'page':'false'));
  window.scrollTo(0,0);
  return token;
}
function reset(reason=''){
  generation++;drawerSeq++;clean();visible('idle');clearTimeout(poll);
  home=undefined;access={};draft=null;stack=[];rag={question:'',scope:'all'};selected=query='';kind='all';
  $('#toast').hidden=true;dock.hidden=true;link.disabled=true;link.textContent='Non connecté';
  view.innerHTML=`<section class="pair"><div class="pairIcon">${icon('mac')}</div>
    <div class="eyebrow">Jumelage local</div><h1>Relier mon Mac</h1>
    <p>Dans CORTEX sur ton Mac, ouvre <b>Mobile</b> et garde le partage actif. Connecte ce téléphone au même Wi-Fi.</p>
    ${reason?`<p class="warn">${esc(reason)}</p>`:''}
    ${button('pair','Afficher mon code '+icon('arrow'),'primary wide')}
    <small>Ce téléphone aura accès à la mémoire active, hors notes privées, après ton accord sur le Mac.</small></section>`;
}
function pending(r){
  if(page!=='pending'){
    visible('pending');
    view.innerHTML=`<section class="pair"><div class="pairIcon">${icon('wifi')}</div><div class="eyebrow">Code de jumelage</div>
      <h1>Confirmer sur le Mac</h1><p>Saisis ces six chiffres dans l’onglet <b>Mobile</b> de CORTEX sur ton Mac.</p>
      <div class="pin">${esc(r.code.slice(0,3))} ${esc(r.code.slice(3))}</div><p id="countdown"></p>
      ${button('logout','Annuler le jumelage','ghost wide')}</section>`;
  }
  $('#countdown').textContent='Valide encore '+r.seconds+' s';
}
const pages=[['home','Accueil'],['search','Mémoire'],['plus','Capturer'],['ai','IA locale'],['map','Carte']];
dock.innerHTML=pages.map(([k,t])=>`<button data-act="${k==='plus'?'capture':k}" aria-label="${t}">${icon(k)}${k==='plus'?'':t}</button>`).join('');
async function sync(op='status'){
  clearTimeout(poll);
  const turn=++sync.seq;
  try{
    const r=await request(op);
    if(turn!==sync.seq)return;
    if(r.stage==='idle'){reset(op==='logout'?'Téléphone déconnecté.':page==='idle'?'':'Session terminée ou code expiré.');return}
    access=r;
    if(r.stage==='pending')pending(r);
    else{
      link.disabled=false;link.innerHTML='<i></i>Mac connecté '+icon('right');
      dock.hidden=false;
      if(['idle','pending'].includes(page))await dashboard();
      if($('#model'))$('#model').textContent=r.model||'Recherche seule';
      if($('#generate'))$('#generate').disabled=!r.model||!rag.chosen?.size||!!rag.busy;
      if($('#duration'))$('#duration').textContent=Math.ceil(r.seconds/60)+' min';
    }
    poll=setTimeout(()=>sync(),r.stage==='pending'?1800:8000);
  }catch(e){if(turn===sync.seq)reset(e.message)}
  finally{if(turn===sync.seq&&!document.hidden){$('#veil').hidden=true;document.body.classList.remove('away')}}
}
sync.seq=0;


function badge(e){
  const pair=null;
  const [k,c]=Array.isArray(pair)?pair:e.type==='Projet'?['folder','blue']:e.type==='Connaissance'?['book','mint']:e.type==='Hypothèse'?['lab','violet']:['note','blue'];
  return `<span class="badge ${c}">${icon(k)}</span>`;
}
const row=e=>button('note',`${badge(e)}<span class="rowLabel"><b>${esc(e.title)}</b><small>${esc(e.type)} · ${esc(e.domain)}</small></span>${icon('right')}`,'row',e.id);
function constellation(e){
  const coords=[[79,65],[32,36],[79,8],[110,38],[139,11],[156,68],[115,90],[178,114],[72,113],[28,102],[0,76],[179,34],[140,127],[40,11],[59,85],[103,116],[65,34],[114,9],[13,50],[130,61],[5,117],[166,4],[178,87],[101,73],[24,80],[58,127],[29,64],[91,89],[155,100]];
  const n=Math.min(coords.length,1+e.links.length);
  let lines='',dots='';
  for(let i=0;i<n;i++){
    const [x,y]=coords[i];
    if(i)lines+=`<path d="M79 65L${x} ${y}" opacity=".28"/>`;
    for(let j=1;j<i;j++){
      const [a,b]=coords[j];
      if(e.edges.some(([a,b])=>a===j-1&&b===i-1))lines+=`<path d="M${a} ${b}L${x} ${y}" opacity=".41"/>`;
    }
    const r=i===0?6:i%6===1?4:i%3===0?2.8:1.55;
    const c=i%6===1?'#baa4ff':i%7===5?'#ffcd90':'#80ead0';
    dots+=`<circle cx="${x}" cy="${y}" r="${r*2.7}" fill="${c}" opacity=".09"/><circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`;
  }
  return `<svg viewBox="-4 -5 190 139" aria-hidden="true"><g stroke="#78b8b2" stroke-width=".8">${lines}</g>${dots}</svg>`;
}
async function dashboard(){
  const rev=visible('home');
  const data=await request('home');
  if(rev!==token)return;
  home=data;
  const first=data.focus[0]||data.recent[0];
  const date=fmt(new Date(),{weekday:'long',day:'numeric',month:'long'});
  view.innerHTML=`<section class="intro"><span class="eyebrow">${esc(date)}</span><h1>Ma mémoire</h1>
    <p>${data.total} notes <span>·</span> ${data.projects} projets</p>
    <button class="sky" aria-label="Explorer la carte" data-act="map" id="sky"></button></section>
    ${button('find',icon('search')+'Rechercher dans ma mémoire','find')}
    ${data.focus.length?`<div class="heading"><h2>Mes priorités</h2>${button('projects','Projets '+icon('right'),'more')}</div>
    <div class="priorities">${data.focus.map(e=>button('note',`<span class="projTop">${badge(e)}${icon('arrow')}</span><b>${esc(e.title)}</b><small>${esc(e.domain)}</small>`,'proj',e.id)).join('')}</div>`:''}
    <div class="heading"><h2>Notes récentes</h2>${button('search','Tout voir '+icon('right'),'more')}</div>
    <div class="rows">${data.recent.map(row).join('')||'<p>Aucune note accessible pour le moment.</p>'}</div>`;
  if(first){
    const item=await request('note',{id:first.id});
    if(rev===token)$('#sky').innerHTML=constellation(item);
  }
}
function search(focus=false){
  visible('search');
  view.innerHTML=`<h1>Mémoire</h1>
    <div class="search">${icon('search')}<input id="query" type="search" aria-label="Chercher une note" placeholder="Titre, contenu, domaine…" value="${esc(query)}" maxlength="150" autocomplete="off"></div>
    <div class="tabs">${[['all','Tout'],['projects','Projets'],['pack','Pack'],['phone','Captures']].map(([k,t])=>button('kind',t,k===kind?'active':'',k)).join('')}</div>
    <div class="eyebrow" id="total" aria-live="polite"></div><div class="rows" id="results"></div><div id="more"></div>`;
  $('#query').oninput=e=>{query=e.target.value;searchSeq++;clearTimeout(searchTimer);searchTimer=setTimeout(()=>lookup().catch(e=>toast(e.message)),210)};
  if(focus)$('#query').focus();
  return lookup();
}
async function lookup(offset=0){
  const step=++searchSeq;
  const data=await request('search',{q:query,kind,offset});
  if(step!==searchSeq||page!=='search')return;
  $('#total').textContent=data.total+(data.total===1?' résultat':' résultats');
  if(!offset)$('#results').replaceChildren();
  $('#results').insertAdjacentHTML('beforeend',data.items.map(row).join('')||'<p>Essaie un autre terme ou modifie le filtre.</p>');
  $('#more').innerHTML=data.total>offset+20?button('more','Afficher la suite','ghost wide',String(offset+20)):'';
}
async function note(id,back=false){
  const seq=++drawerSeq;
  const e=await request('note',{id});
  if(seq!==drawerSeq||!home)return;
  if(!back)stack.push(e.id);
  modal(`${head(e.type,stack.length>1)}<article><div class="eyebrow">${esc(e.domain)} · ${esc(e.state)}</div>
    <h2>${esc(e.title)}</h2><p class="body">${esc(e.body)}</p>
    ${e.next?`<div class="next"><b>Prochaine action</b><p>${esc(e.next)}</p></div>`:''}
    <div class="duo">${button('askNote',icon('ai')+'Interroger','ghost',e.title)}${button('center',icon('map')+'Sur la carte','ghost',e.id)}</div>
    ${e.links.length?`<h3>${e.links.length} notes liées</h3>${e.links.map(row).join('')}`:''}</article>`);
}
async function graph(id){
  const seq=visible('map');
  const key=id||selected||home.focus[0]?.id||home.recent[0]?.id;
  view.innerHTML='<h1>Carte locale</h1><p>Choisis un point pour le placer au centre.</p>';
  if(!key){view.innerHTML+='<p>Aucune note à explorer.</p>';return}
  const e=await request('note',{id:key});
  if(seq!==token)return;
  selected=key;
  const nodes=e.links.slice(0,8),n=nodes.length;
  const positions=nodes.map((v,i)=>[165+113*Math.sin(i*Math.PI*2/n),143-106*Math.cos(i*Math.PI*2/n)]);
  const extra=e.edges.filter(([i,j])=>i<n&&j<n).map(([i,j])=>`<path stroke="#527379" opacity=".7" d="M${positions[i].join(' ')}L${positions[j].join(' ')}"/>`).join('');
  const short=t=>esc(t.length>14?t.slice(0,12)+'…':t);
  view.insertAdjacentHTML('beforeend',`<section class="graph"><svg viewBox="0 0 330 300">
    <g stroke="#395263">${extra}${positions.map(([x,y])=>`<path d="M165 143L${x} ${y}"/>`).join('')}</g>
    ${positions.map(([x,y],i)=>`<g role="button" tabindex="0" aria-label="${esc(nodes[i].title)}" data-act="center" data-id="${esc(nodes[i].id)}" transform="translate(${x} ${y})" class="node n${i%3}"><circle r="24" opacity=".12"/><circle r="14"/><text y="4">${i+1}</text><text class="nodeLabel" y="33">${short(nodes[i].title)}</text></g>`).join('')}
    <g role="button" tabindex="0" aria-label="Ouvrir la note" data-act="note" data-id="${esc(e.id)}" class="node" transform="translate(165 143)"><circle r="38" opacity=".14"/><circle r="25"/><text y="4">Lire</text></g>
    </svg>${button('note',esc(e.title)+' '+icon('right'),'graphTitle',e.id)}</section>
    <div class="heading"><h2>${e.links.length} connexions</h2></div>
    ${e.links.map((v,i)=>button('center',`<span class="index n${i%3}">${i+1}</span><b>${esc(v.title)}</b>${icon('right')}`,'row',v.id)).join('')}`);
}


function ai(){
  visible('ai');
  view.innerHTML=`<h1>IA locale</h1><div class="model">${icon('ai')}<b id="model">${esc(access.model||'Recherche seule')}</b></div>
    <textarea id="question" maxlength="1500" rows="4" placeholder="Pose une question à ta mémoire…" aria-label="Question" autocorrect="off" spellcheck="false">${esc(rag.question)}</textarea>
    <select id="scope" aria-label="Corpus">${[['all','Mémoire du Mac'],['collection','Mémoire et carnet'],['pack','Pack de connaissances']].map(([k,t])=>`<option value="${k}" ${rag.scope===k?'selected':''}>${t}</option>`).join('')}</select>
    ${button('preview',icon('search')+'Voir les sources','primary wide')}<div id="output"></div>`;
  const change=()=>{rag={question:$('#question').value,scope:$('#scope').value};output()};
  $('#question').oninput=change;$('#scope').onchange=change;output();
}
function output(){
  if(page!=='ai')return;
  const r=rag.result;
  for(const node of view.querySelectorAll('textarea,select,button[data-act="preview"]'))node.disabled=!!rag.busy;
  const panel=$('#output');
  if(!r){
    panel.innerHTML=rag.busy?'<p>Recherche sur le Mac…</p>':'<p>Vérifie les passages avant de les envoyer au modèle chargé sur ton Mac. Ton profil reste exclu.</p>';
    return;
  }
  if(!r.items.length){panel.innerHTML='<p>Aucun extrait pertinent. Essaie une autre formulation.</p>';return}
  panel.innerHTML=`${rag.answer?`<article class="answer"><h2>Réponse</h2><p class="body">${esc(rag.answer)}</p><small>Réponse générée · Vérifie les références</small></article>`:''}
    ${rag.warning?`<p class="warn">${esc(rag.warning)}</p>`:''}
    <div class="heading"><h2>Sources <span>· ${r.items.length}</span></h2></div>
    ${r.items.map((s,i)=>`<div class="source"><label><input type="checkbox" data-use="${i}" ${rag.chosen.has(s.uid)?'checked':''} ${rag.busy||rag.answer?'disabled':''}><b>[${i+1}] ${esc(s.title)}</b></label><details><summary>${esc(s.origin)} · ${esc(s.state)}</summary><p class="body">${esc(s.excerpt)}</p>${s.next?`<p>${esc(s.next)}</p>`:''}</details></div>`).join('')}
    ${rag.answer?'':`<button class="primary wide" id="generate" data-act="answer" ${!access.model||!rag.chosen.size||rag.busy?'disabled':''}>${icon('ai')}${rag.busy?'Le Mac rédige…':'Générer sur le Mac'}</button>
    ${!access.model?'<p>Pour générer, charge un GGUF sur le Mac et active l’IA dans le partage mobile. Les sources restent consultables.</p>':''}`}`;
  for(const el of panel.querySelectorAll('[data-use]'))el.onchange=()=>{
    const uid=r.items[Number(el.dataset.use)].uid;
    el.checked?rag.chosen.add(uid):rag.chosen.delete(uid);
    $('#generate').disabled=!access.model||!rag.chosen.size;
  };
}
async function run(op){
  if(rag.busy)return;
  if(!rag.question.trim()){toast('Écris une question.');return}
  const job=rag;
  job.busy=true;
  const params={question:job.question,scope:job.scope};
  if(op==='answer')Object.assign(params,{revision:job.result.revision,selected:[...job.chosen]});
  else{job.result=null;job.answer=job.warning=''}
  output();
  try{
    const r=await request(op,params);
    if(job!==rag)return;
    job.result=r;job.chosen=new Set(r.items.map(s=>s.uid));job.answer=r.answer;job.warning=r.warning;
  }finally{job.busy=false;output();if(page==='ai'&&job.answer)$('#output').scrollIntoView({block:'start'})}
}
function compose(){
  draft=draft||{uid:Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join(''),title:'',body:''};
  modal(`${head('Nouvelle capture')}<p>Le Mac la recevra dans <b>Mobile → Captures</b>. Tu pourras l’ajouter à ta mémoire depuis CORTEX.</p>
    <label for="title">Titre</label><input id="title" maxlength="140" placeholder="Une idée à retenir" value="${esc(draft.title)}" autocomplete="off" spellcheck="false">
    <label for="body">Note</label><textarea rows="7" id="body" maxlength="6000" placeholder="Décris ton idée…" autocomplete="off" spellcheck="false">${esc(draft.body)}</textarea>
    <p id="feedback" role="status"></p>${button('send','Envoyer au Mac '+icon('arrow'),'primary wide')}${button('discard','Effacer le brouillon','quiet wide')}`);
  $('#title').oninput=e=>draft.title=e.target.value;
  $('#body').oninput=e=>draft.body=e.target.value;
  $('#title').focus();
}
function info(){
  modal(`${head('Connexion au Mac')}
    <div class="model">${icon('wifi')} Wi-Fi local · <span id="duration">${Math.ceil(access.seconds/60)} min</span></div>
    <p>${esc(location.host)} · HTTPS</p>
    <p>Tu peux consulter les notes actives partagées et envoyer des captures. Les notes privées, les archives et le profil restent sur le Mac.</p>
    <h3>Sur l’écran d’accueil</h3>
    <p><b>iPhone</b> · Dans Safari, touche Partager puis Sur l’écran d’accueil.<br><b>Android</b> · Dans Chrome, ouvre le menu puis Ajouter à l’écran d’accueil.</p>
    <small>Ouvre ensuite l’icône pour effectuer le jumelage si nécessaire. Garde CORTEX actif sur le même réseau. Seule l’interface est conservée hors connexion.</small>
    ${button('logout','Déconnecter ce téléphone','ghost wide')}`);
}
async function act(button){
  const {act:a,id}=button.dataset;
  if(a==='pair'||a==='logout'){button.disabled=true;return sync(a)}
  if(!home)return;
  if(a==='session')return info();
  if(a==='close'){drawerSeq++;clean();return}
  if(a==='capture')return compose();
  if(a==='discard'){draft=null;clean();return}
  if(a==='send'){
    if(!draft.title.trim()||!draft.body.trim()){$('#feedback').textContent='Ajoute un titre et le texte de la note.';return}
    const current=draft;
    for(const n of sheet.querySelectorAll('input,textarea,button'))n.disabled=true;
    try{
      await request('capture',draft);
      if(draft===current){draft=null;clean();toast('Capture reçue sur le Mac.')}
    }catch(e){if($('#feedback'))$('#feedback').textContent=e.message}
    finally{for(const n of sheet.querySelectorAll('input,textarea,button'))n.disabled=false}
    return;
  }
  if(a==='note'){if(!sheet.open)stack=[];return note(id)}
  if(a==='back'){stack.pop();return note(stack.at(-1),true)}
  if(a==='center'||a==='map'){clean();return graph(id)}
  if(a==='askNote'){clean();rag={question:'Que retenir de « '+id+' » ?',scope:'all'};return ai()}
  if(a==='home')return dashboard();
  if(a==='kind'||a==='projects'){kind=id||'projects';query='';return search()}
  if(a==='more')return lookup(Number(id));
  if(a==='find'||a==='search'){query='';kind='all';return search(a==='find')}
  if(a==='ai')return ai();
  if(a==='preview'||a==='answer')return run(a);
}
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-act]');
  if(b&&!b.disabled)act(b).catch(e=>{if(home)toast(e.message)});
});
document.addEventListener('keydown',e=>{if(e.target.matches('g[role="button"]')&&['Enter',' '].includes(e.key)){e.preventDefault();act(e.target).catch(e=>toast(e.message))}});
sheet.addEventListener('cancel',e=>{if(sheet.querySelector('[data-act=send]:disabled'))e.preventDefault();else drawerSeq++});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){$('#veil').hidden=false;document.body.classList.add('away');clearTimeout(poll);sync.seq++}
  else sync()
});
window.addEventListener('pageshow',e=>{if(e.persisted)sync()});
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
sync();

