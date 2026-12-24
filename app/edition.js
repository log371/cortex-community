const references = {};
const bridges = [];
let originals = new Map();
function unchanged(e) {
  const ref = e && originals.get(e.id);
  return !!ref && ref.title === e.title && ref.body === e.body;
}
function noteOrigin(e) {
  if (originals.has(e.id)) {
    const name = e.id.startsWith('x20-') ? 'Proposition IA' : 'Base initiale';
    return name + (unchanged(e) ? '' : ' · modifiée');
  }
  if (/^Document local : /.test(e.source)) return 'Document importé';
  if (/Réponse IA non vérifiée/.test(e.body)) return 'Réflexion IA';
  return 'Note ajoutée';
}
function sourceLine(e) {
  if (e.source && e.source === originals.get(e.id)?.source && e.id.startsWith('x20-'))
    return 'Proposition CORTEX x20 du 10 décembre 2026 · à évaluer';
  return e.source?.split('\n')[0] || '';
}
function refFor(e) {
  return unchanged(e) && Object.hasOwn(references,e.id) ? references[e.id] : null;
}
function reading(e) {
  const r = refFor(e);
  if (!r) return '';
  return `<div class="reading"><span class="overline">Repère documentaire</span><p>${esc(r.b)}</p>
    <span class="urlNote">${esc(r.p)} · ${esc(r.t)}<br>${esc(r.url)}</span></div>`;
}
function linkReasons(e, active) {
  if (!unchanged(e)) return [];
  return bridges.flatMap(([a,b,why])=>{
    if (e.id!==a && e.id!==b) return [];
    const other=active.get(a===e.id ? b : a);
    return unchanged(other) && active.get(a)?.links.includes(b) ? [[other,why]] : [];
  });
}
const paths = {
  Cockpit:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  Mémoire:'M4 4v16 M8 4v16 M12 4v16 M16 5l4 14',
  Cartographie:'M8 6a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M22 8a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M13 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M8 6l8 2 M6 9l3 7 M17 11l-5 5',
  Importer:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  Projets:'M3 6h7l2 2h9v12H3z M3 11h18',
  Laboratoire:'M9 3h6 M10 3v7L4 20h16l-6-10V3 M8 14h8',
  Décisions:'M4 20V4m0 1q4-3 8 0t8 0v9q-4 3-8 0t-8 0',
  Revue:'M4 6h16v15H4z M4 10h16 M8 3v5 M16 3v5 M8 15l3 3 5-5',
  Radar:'M20 11a8 8 0 1 1-7-7 M16 12a4 4 0 1 1-4-4 M12 12l9-9',
  'Carnet':'M12 5Q6 2 2 4v15q5-2 10 1 5-3 10-1V4q-5-2-10 1v15',
  'Mobile':'M7 2H17Q19 2 19 4V20Q19 22 17 22H7Q5 22 5 20V4Q5 2 7 2ZM10 18H14',
  'Assistant IA':'M3 4h18v13H10l-6 4v-4H3z M7 11h2l2-4 3 7 2-3h2',
  'Réflexion IA':'M12 3q0 9 9 9-9 0-9 9 0-9-9-9 9 0 9-9 M19 2v5 M16.5 4.5h5',
  'Mon profil':'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2',
  'Réglages':'M3 6h5m4 0h9M3 12h10m4 0h4M3 18h3m4 0h11 M8 4h4v4H8zM13 10h4v4h-4zM6 16h4v4H6z',
  Sauvegarde:'M3 6a9 3 0 0 0 18 0 9 3 0 0 0-18 0v12a9 3 0 0 0 18 0V6M3 12a9 3 0 0 0 18 0',
  Références:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  loupe:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6',
  plus:'M12 5v14 M5 12h14',moins:'M5 12h14',plein:'M4 9V4h5 M15 4h5v5 M20 15v5h-5 M9 20H4v-5',
  centre:'M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M12 2v5 M12 17v5 M2 12h5 M17 12h5',
  fleche:'M4 12h16 M14 6l6 6-6 6',
};
function icon(name) {
 return `<svg class="symbol" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
}
function noteLink(e,label='Voir sur la carte') {
 return `<button class="map-link" data-act="locate" data-id="${esc(e.id)}">${icon('Cartographie')}${esc(label)}</button>`;
}
function referencePage(active) {
 const notes = active.filter(refFor);
 const publishers = [...new Set(notes.map(e=>refFor(e).p))].sort();
 return `<div class="page-head"><div><h1>Références</h1><p>Documents consultés le 12 décembre 2026 · Liens externes</p></div></div>
 <p class="explanation">Chaque extrait de lecture précise le point documenté. Les essais proposés dans les notes restent à mener. Si tu modifies le titre ou le texte, le rapprochement disparaît.</p>
 <div class="toolbar"><select id="publisher" aria-label="Organisme"><option value="">Tous les organismes</option>${opt(publishers,'')}</select><span id="refCount" role="status">${notes.length} notes avec référence</span></div>
 <div class="ref-grid">${notes.map(e=>`<article class="card" data-publisher="${esc(refFor(e).p)}"><span class="overline">${esc(refFor(e).p)} · ${esc(e.domain)}</span><h3>${esc(e.title)}</h3>${reading(e)}${noteLink(e)}</article>`).join('') || '<p>Aucune note active ne correspond aux références de cette édition.</p>'}</div>`;
}
document.addEventListener('change',ev=>{
 if(ev.target.id !== 'publisher')return;
 let n=0;
 document.querySelectorAll('[data-publisher]').forEach(el=>{
  el.hidden = !!ev.target.value && el.dataset.publisher!==ev.target.value;
  if(!el.hidden)n++;
 });
 $('refCount').textContent = n + (n===1?' note avec référence':' notes avec référence');
});
function cockpit(active) {
 const byId = new Map(active.map(e=>[e.id,e]));
 const focus = db.focus.map(id=>byId.get(id)).filter(Boolean);
 const ideas = active.filter(e=>originals.has(e.id)&&e.id.startsWith('x20-')&&unchanged(e));
 const refs = active.filter(refFor);
 const recent = active.filter(e=> !unchanged(e)).reverse().sort((a,b)=>b.updated.localeCompare(a.updated)).slice(0,4);
 const topics = [];
 const list = recent.length ? recent : (topics.length?topics:refs.slice(0,4));
 const neighbors = new Map(active.map(e=>[e.id,new Set()]));
 for(const e of active) for(const id of e.links) if(byId.has(id)){neighbors.get(e.id).add(id);neighbors.get(id).add(e.id)}
 const count = [...neighbors.values()].reduce((n,s)=>n+s.size,0)/2;
 return `<div class="page-head"><div><h1>Cockpit</h1><p>Tableau de bord de la mémoire active</p></div><div class="rag-actions"><button data-act="page" data-id="Assistant IA">${icon("Assistant IA")} Interroger la mémoire</button><button class="primary" data-act="page" data-id="Cartographie">${icon('Cartographie')} Explorer la carte</button></div></div>
 <div class="overview">${[['Notes actives',active.length],['Liens distincts',count],['Pistes proposées',ideas.length],['Notes avec référence',refs.length]].map(([l,n])=>`<div><span>${l}</span><strong>${n.toLocaleString('fr-FR')}</strong></div>`).join('')}</div>
 <div class="section-head"><h2>Projets prioritaires</h2><button data-act="page" data-id="Projets">Gérer les priorités →</button></div>
 <div class="project-grid">${focus.map(e=>`<article class="project"><div class="overline">${esc(e.domain)} · ${esc(e.state)}</div><h2>${esc(e.title)}</h2><p>${esc(e.body.slice(0,210))}${e.body.length>210?'…':''}</p>
 ${e.next?`<div class="todo"><small>Prochaine action</small>${esc(e.next)}</div>`:''}
 <div class="row">${button('Ouvrir','edit',e.id)}${noteLink(e,neighbors.get(e.id).size+' liens')}</div></article>`).join('')||'<p class="muted">Choisis jusqu’à deux projets dans la page Projets.</p>'}</div>
 <div class="section-head"><h2>${recent.length?'Notes ajoutées ou modifiées':'Pistes documentées'}</h2><button data-act="page" data-id="${recent.length?'Mémoire':'Références'}">${recent.length?'Voir la mémoire':'Voir les références'} →</button></div>
 <div class="latest">${list.map(e=>`<button data-act="locate" data-id="${esc(e.id)}">${icon(refFor(e)?'Références':'Mémoire')}<span>${esc(e.title)}</span><small>${esc(refFor(e)?.p || noteOrigin(e))}</small>${icon('fleche')}</button>`).join('')||'<p class="muted">Tes nouvelles notes apparaîtront ici.</p>'}</div>`;
}
