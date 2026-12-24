/* CORTEX-VAULT-1 UTF-8 envelope, no trailing newline.
 * Fixed magic + LF + RFC 4648 base64(salt[16] || nonce[12] || ciphertext || tag[16]).
 * PBKDF2-SHA256 with 600000 iterations, NFC UTF-8 passphrase, AES-256-GCM.
 * AAD is the entire fixed header including the LF. Plaintext is UTF-8 JSON.
 * Only explicit confirmation of a preview can commit to the local memory API.
 */
const Vault = (() => {
  const magic = 'CORTEX-VAULT-1\n';
  const utf8 = new TextEncoder();
  const maxBytes = 20 * 1024 * 1024;
  const maxFile = magic.length + 4 * Math.ceil((maxBytes + 44) / 3);
  const fields = ['id','title','body','type','domain','state','source','next','created','updated'];
  const invalid = () => Error('La structure des données est invalide. La mémoire reste intacte.');
  // Keep the optional field separate from notes. An empty list records an
  // explicit deletion. An absent key keeps backups created before 2.0.2 valid.
  function validateProfile(cards) {
    const fail=()=>Error('Profil invalide. Vérifie les libellés, les textes et les identifiants.');
    if (!Array.isArray(cards) || cards.length > 30) throw fail();
    const seen=new Set();
    const validText=(s,max)=>typeof s==='string' && s.trim() && [...s].length<=max && !/[\uD800-\uDFFF]/u.test(s);
    return cards.map(c=>{
      if (!c || typeof c!=='object' || Array.isArray(c) || Object.keys(c).length!==4 ||
          !['id','label','text','origin'].every(k=>Object.hasOwn(c,k)) ||
          typeof c.id!=='string' || !/^[A-Za-z0-9-]{1,64}$/.test(c.id) || seen.has(c.id) ||
          !validText(c.label,70) || !validText(c.text,900) || !['chat','base','manual'].includes(c.origin))
        throw fail();
      seen.add(c.id);
      return {id:c.id,label:c.label,text:c.text,origin:c.origin};
    });
  }
  function profileSummary(data) {
    if (!Object.hasOwn(data,'profile')) return 'aucun profil enregistré';
    const n=data.profile.length;
    return n===0 ? 'profil effacé' : n===1 ? '1 fiche de profil' : n+' fiches de profil';
  }
  function validate(v) {
    if (v?.version !== 1 || !Array.isArray(v.entries) || v.entries.length > 10000 ||
        !Array.isArray(v.focus) || !v.focus.every(k => typeof k === 'string')) throw invalid();
    const seen = new Set(), projects = new Set();
    const entries = v.entries.map(e => {
      if (!e || !fields.every(k => typeof e[k] === 'string') || !e.id || seen.has(e.id) ||
          [...e.id].length > 160 || !e.title.trim() || [...e.title].length > 160 ||
          !e.body.trim() || [...e.body].length > 100000 || !Array.isArray(e.links) ||
          !e.links.every(k => typeof k === 'string') || !types.includes(e.type) ||
          !domains.includes(e.domain) || !states.includes(e.state) ||
          (Object.hasOwn(e,'private') && typeof e.private !== 'boolean')) throw invalid();
      seen.add(e.id);
      if (e.type === 'Projet') projects.add(e.id);
      const note = Object.fromEntries(fields.map(k => [k, e[k]]));
      if (Object.hasOwn(e,'private')) note.private = e.private;
      note.links = e.links;
      return note;
    });
    for (const e of entries) e.links = [...new Set(e.links.filter(k => seen.has(k) && k !== e.id))];
    const data={version:1, entries, focus:[...new Set(v.focus.filter(k => projects.has(k)))].slice(0,2)};
    if (Object.hasOwn(v,'profile')) data.profile=validateProfile(v.profile);
    return data;
  }
  async function derive(passphrase, salt, usage) {
    const bytes = utf8.encode(passphrase);
    try {
      const base = await crypto.subtle.importKey('raw', bytes, 'PBKDF2', false, ['deriveKey']);
      return await crypto.subtle.deriveKey({name:'PBKDF2', hash:'SHA-256', salt, iterations:600000},
        base, {name:'AES-GCM',length:256}, false, [usage]);
    } finally { bytes.fill(0); }
  }
  const cipher = iv => ({name:'AES-GCM', iv, additionalData:utf8.encode(magic), tagLength:128});
  async function seal(secret) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const plain = utf8.encode(JSON.stringify({created:new Date().toISOString(), data:validate(db)}));
    try {
      if (plain.length > maxBytes) throw Error('La mémoire dépasse la limite de 20 Mio par sauvegarde.');
      const key = await derive(secret, salt, 'encrypt');
      const encrypted = new Uint8Array(await crypto.subtle.encrypt(cipher(iv), key, plain));
      const body = new Uint8Array(28 + encrypted.length);
      body.set(salt); body.set(iv,16); body.set(encrypted,28);
      const parts = [];
      for (let i=0; i<body.length; i+=24576)
        parts.push(btoa(String.fromCharCode(...body.subarray(i,i+24576))));
      return magic + parts.join('');
    } finally { plain.fill(0); }
  }
  async function open(file, secret) {
    if (!file || file.size < 80 || file.size > maxFile)
      throw Error('Sélectionne un fichier .cortex valide, de moins de 27 Mio.');
    const text = await file.text();
    const bad = 'Ce fichier ne correspond pas au format chiffré CORTEX 1.';
    if (!text.startsWith(magic)) throw Error(bad);
    let bytes;
    try {
      const encoded = text.slice(magic.length);
      const raw = atob(encoded);
      if (raw.length < 45 || raw.length > 44+maxBytes || btoa(raw) !== encoded) throw invalid();
      bytes = new Uint8Array(raw.length);
      for (let i=0;i<raw.length;i++) bytes[i]=raw.charCodeAt(i);
    } catch { throw Error(bad); }
    const key = await derive(secret, bytes.subarray(0,16), 'decrypt');
    let plain;
    try {
      plain = new Uint8Array(await crypto.subtle.decrypt(cipher(bytes.subarray(16,28)),key,bytes.subarray(28)));
    } catch { throw Error('Phrase secrète incorrecte ou sauvegarde endommagée. Aucune modification.'); }
    try {
      const value = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(plain));
      if (typeof value?.created !== 'string' || !Number.isFinite(Date.parse(value.created))) throw invalid();
      return {data:validate(value.data), created:new Date(value.created)};
    } catch { throw invalid(); }
    finally { plain.fill(0); }
  }
  function html() {
    return `<section class="vault card" id="vault" aria-labelledby="vaultTitle">
      <div class="overline">Copie locale · AES-256-GCM</div>
      <h2 id="vaultTitle">Sauvegarde chiffrée</h2>
      <p>Le fichier .cortex protège tes notes, leurs liens, tes projets en focus et le profil que tu as enregistré. Les suggestions non enregistrées, l’historique et les réglages sont exclus. La base SQLite sur ce Mac reste en clair.</p>
      <div class="vaultTabs">
        <button id="vaultExport" aria-pressed="true">Créer une copie</button>
        <button id="vaultImport" aria-pressed="false">Restaurer une copie</button>
      </div>
      <fieldset id="vaultInputs">
        <label id="vaultPicker" hidden>Fichier chiffré<input type="file" id="vaultFile" accept=".cortex"></label>
        <label>Phrase secrète<input type="password" id="vaultPass" autocomplete="off" spellcheck="false" maxlength="512" placeholder="Au moins 14 caractères"></label>
        <label id="vaultRepeat">Confirmer la phrase<input type="password" id="vaultConfirm" autocomplete="off" spellcheck="false" maxlength="512"></label>
      </fieldset>
      <small>CORTEX ne conserve pas ta phrase. En cas de perte, la copie sera illisible. Garde la phrase séparément.</small>
      <button id="vaultRun" class="primary">Chiffrer et enregistrer</button>
      <div id="vaultStatus" role="status" aria-live="polite"></div>
      <div id="vaultReview" hidden>
        <b id="vaultSummary"></b><p id="vaultSample"></p>
        <p id="vaultImpact"></p>
        <div class="toolbar"><button id="vaultCancel">Annuler</button><button id="vaultApply">Remplacer la mémoire…</button></div>
      </div>
    </section>`;
  }
  function mount() {
    const root = $('vault');
    if (!root) return;
    const field = name => root.querySelector('#vault'+name);
    let reading = false, preview = null;
    const say = s => { field('Status').textContent=s; };
    const reset = () => {
      field('Pass').value = field('Confirm').value = '';
      field('File').value = '';
      field('Summary').textContent = field('Sample').textContent = field('Impact').textContent = '';
      field('Review').hidden=true; field('Inputs').hidden=field('Run').hidden=false;
      preview=null; say('');
    };
    const mode = restore => {
      reset(); reading=restore;
      field('Export').setAttribute('aria-pressed',String(!restore));
      field('Import').setAttribute('aria-pressed',String(restore));
      field('Picker').hidden=!restore; field('Repeat').hidden=restore;
      field('Run').textContent=restore?'Déchiffrer et vérifier':'Chiffrer et enregistrer';
    };
    if (!window.isSecureContext || !window.crypto?.subtle) {
      root.querySelectorAll('button, input').forEach(el => el.disabled=true);
      say('WebCrypto indisponible. Les sauvegardes chiffrées nécessitent un contexte local sécurisé.');
      return;
    }
    const busy = value => {
      root.querySelectorAll('button, input').forEach(el => el.disabled=value);
      root.setAttribute('aria-busy',String(value));
    };
    field('Export').onclick=()=>mode(false);
    field('Import').onclick=()=>mode(true);
    field('Cancel').onclick=reset;
    field('Run').onclick=async () => {
      const phrase=field('Pass').value.normalize('NFC');
      if (reading && !field('File').files.length) return say('Sélectionne ta copie .cortex.');
      if ([...phrase.trim()].length < 14 || [...phrase].length > 256)
        return say('Choisis une phrase de 14 à 256 caractères, sans compter les espaces en bordure.');
      if (!reading && phrase!==field('Confirm').value.normalize('NFC'))
        return say('Les deux phrases ne correspondent pas.');
      busy(true);
      field('Pass').value=field('Confirm').value='';
      try {
        say(reading?'Déchiffrement en cours…':'Chiffrement en cours…');
        if (reading) {
          const result=await open(field('File').files[0],phrase);
          await queue;
          if (!root.isConnected) return;
          if (blocked) throw Error('Restauration bloquée. Exporte tes changements avant de recharger.');
          const {data,created}=result;
          preview={data, revision};
          field('Summary').textContent='Copie du '+created.toLocaleString('fr-FR')+' · '+data.entries.length+' entrées · '+profileSummary(data);
          field('Sample').textContent=data.entries.slice(0,3).map(e=>e.title).join('  ·  ')||'Cette copie ne contient aucune note.';
          field('Impact').textContent='Cette restauration remplacera les '+db.entries.length+' entrées de la révision '+revision+' et le profil actuel ('+profileSummary(db)+'). La version précédente restera dans l’historique local.';
          field('Review').hidden=false;
          field('Inputs').hidden=field('Run').hidden=true;
          say('Intégrité vérifiée. Aucune modification pour le moment.');
        } else {
          const sealed=await seal(phrase);
          if (!root.isConnected) return;
          download('CORTEX-'+date()+'.cortex',sealed,'application/octet-stream');
          say('Copie chiffrée prête. Vérifie que le fichier est enregistré avant de fermer CORTEX.');
        }
      } catch(e) { say(e instanceof DOMException?'Le traitement cryptographique a échoué.':e.message); }
      finally { busy(false); }
    };
    field('Apply').onclick=async () => {
      if (!preview || importCommitting) return;
      if (!confirm('Remplacer toute la mémoire et le profil actuels par cette copie de '+preview.data.entries.length+' entrées ('+profileSummary(preview.data)+') ?')) return;
      const snapshot=preview;
      importCommitting=true;
      const sidebar=document.querySelector('aside');
      $('main').inert=sidebar.inert=true;
      busy(true); say('Restauration locale en cours…');
      try {
        await queue;
        if (blocked || revision!==snapshot.revision)
          throw Error('La mémoire a changé. Vérifie ta mémoire puis recommence.');
        const result=await api('memory',snapshot);
        db=snapshot.data; revision=result.revision;
        reset();
        status('Mémoire locale · révision '+revision);
        render();
        if ($('vaultStatus')) $('vaultStatus').textContent='Restauration terminée · '+db.entries.length+' entrées.';
      } catch (e) {
        reset();
        if (e.status===409) {
          blocked=true;
          status('Mémoire modifiée ailleurs · recharge avant de continuer.');
        }
        say('Restauration non confirmée. '+e.message);
      } finally {
        busy(false); importCommitting=false;
        $('main').inert=sidebar.inert=false;
      }
    };
  }
  return {html,mount,validateProfile};
})();
