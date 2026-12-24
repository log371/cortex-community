const Community=(()=>{
  const groups=[
    ['Organisation',['Projets','Décisions','Revue','Radar']],
    ['Ressources',['Carnet','Références','Laboratoire','Réflexion IA']],
    ['Espace personnel',['Mon profil','Mobile','Sauvegarde']]
  ];
  function navigation(pages,current,open){
    const item=name=>pages.includes(name)?`<button data-act="page" data-id="${name}" ${name===current?'class="active" aria-current="page"':''}>${icon(name)}${name}</button>`:'';
    return ['Cockpit','Mémoire','Importer','Cartographie','Assistant IA'].map(item).join('')+
      groups.map(([title,names])=>`<details data-group="${title}" ${open.includes(title)||names.includes(current)?'open':''}><summary>${title}</summary>${names.map(item).join('')}</details>`).join('')+item('Réglages');
  }
  function start(){
    const choice=(name,title,caption,action,target='')=>`<button data-act="${action}" data-id="${target}"><span>${icon(name)}</span><strong>${title}</strong><small>${caption}</small></button>`;
    return `<section class="firstSteps"><h1>Par où commencer ?</h1><p>Tes notes et tes documents restent dans le coffre de cet appareil.</p>
      <div class="choices">
      ${choice('plus','Créer une note','Garde une idée, une question ou une décision.','new')}
      ${choice('Importer','Importer des documents','Vérifie les extraits avant de les ajouter.','page','Importer')}
      ${choice('Assistant IA','Configurer une IA locale','Choisis un moteur pour interroger tes notes.','page','Réglages')}
      </div>
      <div class="tryMap"><div>${icon('Cartographie')}<strong>Découvrir la cartographie</strong></div><p>Explore six notes fictives reliées autour d’un jardin partagé. Rien ne sera ajouté à ton coffre.</p><button data-act="page" data-id="Exemple">Explorer l’exemple ${icon('fleche')}</button></div></section>`;
  }
  function sample(){
    return [
      ['Projet','Jardin partagé','Aménager une cour pour cultiver des légumes et des aromates avec les voisins.',[1,2,3]],
      ['Observation','Une cour ensoleillée','Le mur sud reçoit six heures de soleil en été.',[4]],
      ['Question','Comment économiser l’eau ?','Quels matériaux utiliser pour garder le sol humide ?',[5]],
      ['Action','Atelier du samedi','Réunir les voisins pour préparer les bacs et choisir les plants.',[4,5]],
      ['Décision','Planter des aromates','Réserver le bac le plus ensoleillé au thym et au romarin.',[2]],
      ['Connaissance','Le paillage','Une couche de feuilles mortes limite l’évaporation au pied des plants.',[]]
    ].map(([type,title,body,links],i)=>({id:'demo-'+i,type,title,body,links:links.map(n=>'demo-'+n),domain:'Transversal',state:'À examiner',source:'Exemple fictif',next:'',created:'',updated:''}));
  }
  return {navigation,start,sample};
})();
