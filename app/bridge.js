/* Local Obsidian export. Only explicitly selected, active notes enter the ZIP. */
const Bridge = (() => {
  const utf8=new TextEncoder();
  const projectList=()=>db.entries.filter(e=>!e.private && e.state!=='Archivé' && e.type==='Projet');
  const label=(n,s)=>n.toLocaleString('fr-FR')+' '+s+(n>1?'s':'');
  function plan(scope, projectId) {
    // Drop ineligible vertices before resolving edges, including backlinks.
    const notes=db.entries.filter(e=>!e.private && e.state!=='Archivé');
    const eligible=new Map(notes.map(e=>[e.id,e]));
    const all=scope==='all';
    const seeds=new Set((scope==='focus'?db.focus:[projectId]).filter(k=>eligible.get(k)?.type==='Projet'));
    const selected=new Set(seeds);
    if(!all)for(const e of notes)for(const id of e.links) {
      if(seeds.has(e.id) && eligible.has(id))selected.add(id);
      if(seeds.has(id))selected.add(e.id);
    }
    const items=all?notes:notes.filter(e=>selected.has(e.id));
    const links=new Map(items.map(e=>[e.id,new Set()]));
    let pairs=0;
    for(const e of items)for(const target of e.links){
      if(target===e.id || !links.has(target) || links.get(e.id).has(target))continue;
      links.get(e.id).add(target);links.get(target).add(e.id);pairs++;
    }
    return {items,links,count:label(items.length,'note')+' · '+label(pairs,'relation')};
  }

  // Never reuse a raw title as a path or an internal link. The stable suffix
  // disambiguates homonyms on both case-sensitive and case-insensitive disks.
  function shortName(title) {
    const clean=title.normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
    return Array.from(clean).slice(0,44).join('').trim()||'Note';
  }
  async function fileKey(id) {
    const bytes=await crypto.subtle.digest('SHA-256',utf8.encode(id));
    return 'cx-'+Array.from(new Uint8Array(bytes,0,10),b=>b.toString(16).padStart(2,'0')).join('');
  }
  // No raw HTML, Markdown actions, embeds or auto-links from user-controlled
  // content. Character references render as readable punctuation in the note.
  function literal(value){
    return String(value||'').replace(/\r\n?/g,'\n')
      .replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,' ')
      .replace(/[&<>\[\](){}/#|!`~*=^_@%.:\\$]/g,c=>'&#'+c.charCodeAt(0)+';')
      .replace(/^([ ]*)([-+])/gm,(_,s,c)=>s+'&#'+c.charCodeAt(0)+';').replace(/\n/g,'  \n');
  }
  function noteText(e,files,links,details) {
    const lines=['---','cortex_id: '+files.get(e.id).key,'---','',
      '# '+literal(e.title).replace(/\n/g,' '),'',
      [e.type,e.state,e.domain].map(literal).join(' · '),'',literal(e.body)];
    if(details && e.next)lines.push('','## Prochaine action','',literal(e.next));
    if(details && e.source)lines.push('','## Provenance','',literal(e.source));
    const adjacent=links.get(e.id);
    if(adjacent.size){
      lines.push('','## Notes liées','');
      for(const id of adjacent){
        const {name,stem}=files.get(id);
        lines.push('- [['+name+'|'+stem+']]');
      }
    }
    return lines.join('\n')+'\n';
  }

  // A standard single-volume ZIP32, stored UTF-8 entries, no extra metadata.
  const table=Uint32Array.from({length:256},(_,c)=>{
    for(let b=0;b<8;b++)c=(c>>>1)^((c&1)?0xedb88320:0);
    return c;
  });
  function crc32(bytes){
    let c=0xffffffff;
    for(const v of bytes)c=(c>>>8)^table[(c^v)&255];
    return (c^0xffffffff)>>>0;
  }
  function header(size,signature){
    const data=new DataView(new ArrayBuffer(size));
    const u16=(offset,value)=>data.setUint16(offset,value,true);
    const u32=(offset,value)=>data.setUint32(offset,value,true);
    u32(0,signature);
    return {bytes:new Uint8Array(data.buffer),u16,u32};
  }
  async function archive(snapshot,details){
    const files=new Map(),keys=new Set();
    if(!globalThis.crypto?.subtle)throw Error('Empreintes locales indisponibles. Ouvre CORTEX sur ce Mac.');
    if(snapshot.items.length>10000)throw Error('Choisis un périmètre plus petit.');
    for(const e of snapshot.items){
      const key=await fileKey(e.id);
      if(keys.has(key))throw Error('Deux identifiants se confondent. Export annulé.');
      keys.add(key);
      const stem=shortName(e.title);
      files.set(e.id,{key,stem,name:stem+' - '+key});
    }
    const local=[],central=[];
    let offset=0,size=0;
    for(const e of snapshot.items){
      const path=utf8.encode('CORTEX/'+files.get(e.id).name+'.md');
      const body=utf8.encode(noteText(e,files,snapshot.links,details));
      const checksum=crc32(body);
      const entry=header(30,0x04034b50),index=header(46,0x02014b50);
      entry.u16(4,20);entry.u16(6,0x800);
      entry.u16(12,33); // Fixed DOS date, 1980-01-01. No note or device timestamps.
      entry.u32(14,checksum);entry.u32(18,body.length);entry.u32(22,body.length);
      entry.u16(26,path.length);
      index.u16(4,0x0314);index.bytes.set(entry.bytes.subarray(4),6);
      index.u32(38,0o100600<<16);index.u32(42,offset);
      local.push(entry.bytes,path,body);central.push(index.bytes,path);
      offset+=30+path.length+body.length;size+=46+path.length;
      if(offset+size+22>32*1024*1024)throw Error('Le ZIP dépasse 32 Mio. Choisis un seul projet.');
    }
    const end=header(22,0x06054b50);
    end.u16(8,files.size);end.u16(10,files.size);end.u32(12,size);end.u32(16,offset);
    return new Blob([...local,...central,end.bytes],{type:'application/zip'});
  }
  function html(){
    return `<section class="card obsExport" id="obsExport" aria-labelledby="obsHeading">
      <div class="overline">Obsidian · Markdown</div>
      <h2 id="obsHeading">Emporter la carte</h2>
      <p>Un fichier par note, avec ses liens dans les deux sens. Décompresse le ZIP puis ouvre le dossier CORTEX comme coffre dans Obsidian.</p>
      <div class="obsControls"><label>Périmètre<select id="obsScope"></select></label>
        <button id="obsRun" type="button">Exporter le ZIP</button></div>
      <label class="obsCheck"><input id="obsExtras" type="checkbox"> Inclure aussi la provenance et la prochaine action</label>
      <details id="obsPreview"><summary id="obsCount"></summary><ul id="obsTitles"></ul></details>
      <small>Export en clair. Le profil, les notes exclues du RAG et les archives sont omis. Vérifie le texte des autres notes avant tout partage. Les liens externes et images y restent du texte.</small>
      <p id="obsStatus" role="status"></p></section>`;
  }
  function mount(){
    const root=$('obsExport');
    if(!root)return;
    const field=k=>$('obs'+k),scope=field('Scope'),run=field('Run'),extras=field('Extras'),status=field('Status');
    const projects=projectList();
    const focused=projects.some(p=>db.focus.includes(p.id));
    scope.add(new Option('Focus et voisins directs','focus'));
    scope.options[0].disabled=!focused;
    projects.forEach((p,i)=>scope.add(new Option(p.title+' et voisins directs','p'+i)));
    scope.add(new Option('Toutes les notes actives éligibles','all'));
    scope.value=focused?'focus':projects.length?'p0':'all';
    const current=()=>plan(scope.value,projects[Number(scope.value.slice(1))]?.id);
    function preview(){
      const snapshot=current();
      field('Count').textContent=snapshot.count+' · Voir la sélection';
      field('Titles').innerHTML=snapshot.items.map(e=>'<li>'+esc(e.title)+'</li>').join('');
      run.disabled=!snapshot.items.length;
      status.textContent=run.disabled?'Aucune note éligible.':'';
    }
    scope.onchange=preview;extras.onchange=preview;preview();
    run.onclick=async()=>{
      if(run.disabled)return;
      const snapshot=current(),details=extras.checked;
      const question='Créer un ZIP en clair pour Obsidian ?\n\n'+snapshot.count+
        '\n'+(details?'Avec provenance et prochaines actions.':'Sans provenance ni prochaines actions.')+
        '\nChoisis un dossier local de confiance.';
      if(!confirm(question)){status.textContent='Export annulé.';return}
      run.disabled=scope.disabled=extras.disabled=true;
      status.textContent='Préparation du ZIP…';
      const rev=revision;
      try{
        const zip=await archive(snapshot,details);
        if(!root.isConnected)return;
        if(revision!==rev)throw Error('La mémoire a changé. Vérifie la sélection puis recommence.');
        const name='CORTEX-Obsidian-'+date()+'.zip';
        if(desktop){
          const bytes=new Uint8Array(await zip.arrayBuffer());
          let body='';
          for(let offset=0;offset<bytes.length;offset+=8192)
            body+=String.fromCharCode(...bytes.subarray(offset,offset+8192));
          desktop.postMessage({mode:'saveBinary',name,text:btoa(body)});
        }else download(name,zip,zip.type);
        status.textContent='ZIP prêt · '+snapshot.count+'. Vérifie que le fichier est enregistré.';
      }catch(e){status.textContent='Export interrompu. '+e.message}
      finally{run.disabled=scope.disabled=extras.disabled=false}
    };
  }
  return {html,mount};
})();
