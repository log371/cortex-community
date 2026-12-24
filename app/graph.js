/* CORTEX graph: local D3 layout, no network calls, no changes to memory. */
function createCortexGraph(demo) {
  'use strict';
  const MAX_VISIBLE = 1000;
  const PALETTE = ['#9de2c6', '#b7a4ee', '#83b9e8', '#e3b783', '#e19cae', '#a8c987', '#8bd0d0', '#cfb4da', '#c4cbd6'];
  const TYPES = ['Vision', 'Projet', 'Hypothèse', 'Connaissance', 'Observation', 'Décision', 'Question', 'Contradiction', 'Action'];
  const DOMAINS = ['IA locale', 'Cybersécurité', 'Souveraineté', 'Société', 'Carrière', 'Créativité', 'Matériel', 'Vie personnelle', 'Transversal'];
  const state = {
    query: '', type: 'all', color: 'type', scope: 'global', depth: 1,
    labels: true, orphans: true, archived: false, selected: null,
    repulsion: 520, distance: 155, paused: false, transform: null,
  };
  const groups = [
    ['Projets et notes', '#f4d396', 0, 0],
    ['IA locale', '#78c6ff', -760, -460],
    ['Sécurité', '#bca1ff', 795, -385],
    ['Résilience', '#78e1be', -845, 495],
    ['Pratique et création', '#ff9e9c', 720, 550],
  ];
  const family = e => ['','ai','sec','res','pra'].indexOf(e.id.match(/^x20-(ai|sec|res|pra)-/i)?.[1]?.toLowerCase() || '');
  let theme = -1;
  const positions = new Map();
  let current = null;
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const normalize = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('fr');
  const options = (values, selected) => values.map(([value, label]) => `<option value="${escape(value)}" ${String(value) === String(selected) ? 'selected' : ''}>${escape(label)}</option>`).join('');
  const plural = (number, one, many = one + 's') => `${number.toLocaleString('fr-FR')} ${number === 1 ? one : many}`;
  const colorOf = entry => {
    if (state.color === 'theme') return groups[family(entry)][1];
    const values = state.color === 'type' ? TYPES : DOMAINS;
    return PALETTE[Math.max(0, values.indexOf(entry[state.color])) % PALETTE.length];
  };

  function markup() {
    return `<section class="atlas" aria-label="Exploration de la mémoire">
      <div class="atlas-toolbar">
        <label class="atlas-search" for="graphSearch"><span>Retrouver une idée</span>${icon("loupe")}<input id="graphSearch" type="search" autocomplete="off" maxlength="500" placeholder="Rechercher une note…" value="${escape(state.query)}"></label>
        <div class="atlas-scope" role="group" aria-label="Étendue du graphe"><button type="button" data-graph-action="global" aria-pressed="${state.scope === 'global'}">Vue globale</button><button type="button" data-graph-action="local" aria-pressed="${state.scope === 'local'}" ${state.selected ? '' : 'disabled'}>Vue locale</button></div>
        <label class="atlas-field" for="graphColor"><span>Couleurs</span><select id="graphColor">${options([['theme','Par thème'],['type', 'Par type'], ['domain', 'Par domaine']], state.color)}</select></label>
        <label class="atlas-field" for="graphType"><span>Afficher</span><select id="graphType">${options([['all', 'Tous les types'], ...TYPES.map(type => [type, type])], state.type)}</select></label>
        <details id="graphOptions"><summary>Réglages</summary><div class="atlas-options-grid">
          <label class="atlas-check"><input id="graphLabels" type="checkbox" ${state.labels ? 'checked' : ''}>Afficher les titres</label>
          <label class="atlas-check"><input id="graphOrphans" type="checkbox" ${state.orphans ? 'checked' : ''}>Notes isolées</label>
          <label class="atlas-check"><input id="graphArchived" type="checkbox" ${state.archived ? 'checked' : ''}>Inclure les archives</label>
          <label for="graphDepth">Profondeur locale<select id="graphDepth">${options([[1, '1 lien de distance'], [2, '2 liens de distance']], state.depth)}</select></label>
          <label for="graphRepulsion">Espacement<input id="graphRepulsion" type="range" min="150" max="1200" step="50" value="${state.repulsion}"></label>
          <label for="graphDistance">Longueur des liens<input id="graphDistance" type="range" min="80" max="260" step="10" value="${state.distance}"></label>
        </div></details>
      </div>
      <div id="themes" aria-label="Filtrer par thème"></div><div class="atlas-layout">
        <div class="atlas-stage" id="graphStage">
          <svg id="graphCanvas" class="graph-canvas" role="group" aria-label="Graphe interactif des idées" aria-describedby="graphHelp" tabindex="0"><g class="graph-viewport"></g></svg>
          <div class="atlas-overlay"><span class="atlas-kicker">RÉSEAU VISIBLE</span><p id="graphStats" role="status" aria-live="polite"></p><p id="graphLimit" class="atlas-limit" hidden></p></div>
          <div id="graphEmpty" class="atlas-graph-empty" hidden><strong>Aucune note à afficher</strong><p>Modifie les filtres ou crée ta première entrée.</p><button type="button" data-graph-action="reset">Réinitialiser la vue</button></div>
          <div class="atlas-controls" role="group" aria-label="Contrôles du graphe"><button type="button" data-graph-action="zoom-in" aria-label="Zoom avant" title="Zoom avant">${icon('plus')}</button><button type="button" data-graph-action="zoom-out" aria-label="Zoom arrière" title="Zoom arrière">${icon('moins')}</button><button type="button" data-graph-action="fit" aria-label="Recentrer le graphe" title="Recentrer le graphe">${icon('centre')}</button><button type="button" data-graph-action="pause" aria-label="${state.paused ? 'Relancer' : 'Mettre en pause'} l’animation" title="${state.paused ? 'Relancer' : 'Mettre en pause'} l’animation" aria-pressed="${state.paused}">${state.paused ? '▶︎' : 'Ⅱ'}</button><button type="button" data-graph-action="fullscreen" aria-label="Agrandir le graphe" title="Agrandir le graphe">${icon('plein')}</button></div>
          <div class="atlas-status"><span id="graphScope">Vue globale</span><span id="graphZoom">100 %</span></div>
        </div>
        <section id="graphInspector" class="atlas-inspector" aria-label="Détails de l’idée sélectionnée"><div class="atlas-inspector-content"></div></section>
      </div>
      <div class="atlas-footer"><div class="atlas-legend" id="graphLegend" aria-label="Légende des couleurs"></div><p id="graphHelp">Glisser pour déplacer · Double-clic pour modifier</p></div>
    </section>`;
  }

  function mount({ container, entries, onEdit, locateId }) {
    destroy();
    const d3 = window.d3;
    const root = container.querySelector('.atlas');
    if (!root) return () => {};
    if (!d3) {
      root.innerHTML = '<div class="card notice" role="alert">Le moteur du graphe est indisponible. Vérifie que le dossier vendor accompagne CORTEX.</div>';
      return () => {};
    }
    const abort = new AbortController();
    const listen = (element, event, handler, options = {}) => element.addEventListener(event, handler, { ...options, signal: abort.signal });
    const $ = id => root.querySelector('#' + id);
    if (locateId) {
      theme=-1;
      Object.assign(state,{scope:demo?'global':'local',selected:locateId,depth:1,type:'all',orphans:true,query:'',transform:null,archived:entries.find(e=>e.id===locateId)?.state==='Archivé'});
      $('graphType').value='all'; $('graphDepth').value='1'; $('graphSearch').value='';
      $('graphOrphans').checked=true; $('graphArchived').checked=state.archived;
    }
    const all = new Map(entries.map(entry => [entry.id, entry]));
    const searchable = new Map(entries.map(entry => [entry.id, normalize([entry.title, entry.body, entry.source, entry.type, entry.domain].join(' '))]));
    for (const id of positions.keys()) if (!all.has(id)) positions.delete(id);
    if (!all.has(state.selected)) { state.selected = null; state.scope = 'global'; }
    const incoming = new Map(entries.map(entry => [entry.id, new Set()]));
    const outgoing = new Map(entries.map(entry => [entry.id, new Set()]));
    const edgeMap = new Map();
    for (const entry of entries) {
      for (const id of entry.links || []) {
        if (id === entry.id || !all.has(id)) continue;
        incoming.get(id).add(entry.id);
        outgoing.get(entry.id).add(id);
        const pair = [entry.id, id].sort();
        edgeMap.set(JSON.stringify(pair), { source: pair[0], target: pair[1] });
      }
    }
    const allEdges = [...edgeMap.values()];
    const graph = {
      abort, root, svg: d3.select($('graphCanvas')), width: 0, height: 0,
      nodes: [], edges: [], eligible: [], eligibleEdges: [], adjacency: new Map(),
      hover: null, matches: new Set(), simulation: null, resizeObserver: null,
      destroyed: false, first: true, initialTransform: state.transform,
      onEdit, all, allEdges, incoming, outgoing,
    };
    current = graph;
    const counts = groups.map((_, i) => entries.filter(e => family(e) === i && (state.archived || e.state !== 'Archivé')).length);
    if (!counts[theme]) theme = -1;
    if (!state.chosenColor) state.color = counts.slice(1).some(Boolean) ? 'theme' : 'type';
    $('graphColor').value = state.color;
    function themes() {
      const totals = groups.map((_, i) => entries.filter(e => family(e) === i && (state.archived || e.state !== 'Archivé') && (state.type === 'all' || e.type === state.type)).length);
      $('themes').innerHTML = !entries.some(family) ? '' : [['Tout', '#ddd'],...groups].map(([name,color],i) =>
        `<button data-theme="${i-1}" aria-pressed="${theme===i-1}" style="--tone:${color}">${name} <b>${i ? totals[i-1] : totals.reduce((a,b)=>a+b,0)}</b></button>`).join('');
    }
    function chooseTheme(i) {
      theme = i;
      state.selected = null; state.scope = 'global';
      state.query = $('graphSearch').value = '';
      rebuild();
    }
    const viewport = graph.svg.select('.graph-viewport');
    const edgeLayer = viewport.append('g').attr('class', 'graph-edges');
    const nodeLayer = viewport.append('g').attr('class', 'graph-nodes');
    graph.edgeLayer = edgeLayer; graph.nodeLayer = nodeLayer;
    const captions = graph.svg.append('g').attr('class','captions');
    function wide() { return graph.nodes.length > 65 && (graph.transform?.k || 1) < .64; }
    function captionPositions() {
      captions.style('display', graph.width > 500 && graph.grouped && wide() ? null : 'none');
      if (graph.width <= 500 || !graph.grouped || !wide()) return;
      captions.selectAll('g').attr('transform', i => {
        const members = graph.clusters[i];
        const [x,y] = graph.transform.apply([d3.mean(members,d=>d.x),d3.min(members,d=>d.y)]);
        return `translate(${x},${y-22})`;
      });
    }
    const zoom = d3.zoom().scaleExtent([0.05, 4]).on('zoom', event => {
      viewport.attr('transform', event.transform);
      state.transform = { x: event.transform.x, y: event.transform.y, k: event.transform.k };
      $('graphZoom').textContent = Math.round(event.transform.k * 100) + ' %';
      graph.transform = event.transform;
      updateLabels();
    });
    graph.zoom = zoom;
    graph.svg.call(zoom).on('dblclick.zoom', null);
    // Empty-canvas clicks release the selection. D3 suppresses clicks after panning.
    graph.svg.on('click.background', event => {
      if (event.target === graph.svg.node()) select(null);
    });

    const measuring = document.createElement('canvas').getContext('2d');
    const widthCache = new Map();
    function updateLabels() {
      if (!graph.nodeSelection) return;
      captionPositions();
      const scale = graph.transform?.k || 1;
      const overview = wide() && graph.grouped;
      graph.nodeSelection.select('.graph-dot').attr('r', n => Math.max(n.radius, (2.1 + Math.min(n.degree,12)*.29)/scale) + (n.id === state.selected ? 2/scale : 0));
      graph.nodeSelection.select('.graph-halo').attr('r',n => Math.max(n.radius+8,8/scale));
      const fontSize = Math.round(Math.max(9, 12 / scale) * 10) / 10;
      const cells = new Map(), cellSize = 64;
      const visitCells = (box, callback) => {
        for (let x = Math.floor(box.x0 / cellSize); x <= Math.floor(box.x1 / cellSize); x++)
          for (let y = Math.floor(box.y0 / cellSize); y <= Math.floor(box.y1 / cellSize); y++) callback(x + ',' + y);
      };
      const insert = box => visitCells(box, key => {
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(box);
      });
      const overlaps = box => {
        let found = false;
        visitCells(box, key => {
          if (found) return;
          found = (cells.get(key) || []).some(other => box.x0 < other.x1 && box.x1 > other.x0 && box.y0 < other.y1 && box.y1 > other.y0);
        });
        return found;
      };
      // Reserve circles before placing text, then give selected ideas priority.
      for (const node of graph.nodes) insert({ x0: node.x - node.radius - 3, x1: node.x + node.radius + 3, y0: node.y - node.radius - 3, y1: node.y + node.radius + 3 });
      const priority = node => (node.id === graph.hover ? 200000 : node.id === state.selected ? 100000 : graph.matches.has(node.id) ? 10000 : 0) + node.degree;
      const ordered = [...graph.nodes].sort((a, b) => priority(b) - priority(a));
      for (const node of ordered) {
        const label = node.labelElement;
        if (!label) continue;
        const forced = node.id === state.selected || node.id === graph.hover || (graph.matches.size<=5 && graph.matches.has(node.id));
        let chosen = null;
        if ((state.labels && !overview) || forced) {
          const weight = node.id === state.selected ? 650 : 400;
          const limit = graph.width < 500 && !forced ? 18 : 34;
          const text = node.entry.title.length > limit ? node.entry.title.slice(0,limit-1) + '…' : node.entry.title;
          if (label.textContent !== text) label.textContent = text;
          const key = fontSize + ':' + weight + ':' + label.textContent;
          if (!widthCache.has(key)) {
            if (measuring) { measuring.font = `${weight} ${fontSize}px system-ui, sans-serif`; widthCache.set(key, measuring.measureText(label.textContent).width); }
            else widthCache.set(key, label.textContent.length * fontSize * 0.6);
          }
          const width = widthCache.get(key), radius = Math.max(node.radius,5/scale) + Math.max(0,fontSize-11);
          const candidates = [
            { x: 0, y: radius + 19, anchor: 'middle' },
            { x: 0, y: -radius - 10, anchor: 'middle' },
            { x: radius + 11, y: fontSize * 0.35, anchor: 'start' },
            { x: -radius - 11, y: fontSize * 0.35, anchor: 'end' },
          ];
          if (forced) candidates.push({ x: 0, y: radius + 38, anchor: 'middle' }, { x: 0, y: -radius - 29, anchor: 'middle' });
          for (const candidate of candidates) {
            let left = node.x + candidate.x - (candidate.anchor === 'middle' ? width / 2 : candidate.anchor === 'end' ? width : 0);
            if (graph.transform && candidate.anchor === 'middle') {
              const x = graph.transform.applyX(node.x);
              if (x >= 0 && x <= graph.width) {
                const clamped = Math.max(graph.transform.invertX(10),Math.min(left,graph.transform.invertX(graph.width-10)-width));
                candidate.x += clamped-left;
                left=clamped;
              }
            } else if (graph.transform && (graph.transform.applyX(left)<6 || graph.transform.applyX(left+width)>graph.width-6)) continue;
            const box = { x0: left - 4, x1: left + width + 4, y0: node.y + candidate.y - fontSize * 0.88 - 3, y1: node.y + candidate.y + fontSize * 0.25 + 3 };
            if (!overlaps(box)) { chosen = candidate; insert(box); break; }
          }
          if (!chosen && forced) chosen = candidates[0];
        }
        const signature = chosen ? `${chosen.x}:${chosen.y}:${chosen.anchor}:${fontSize}` : 'hidden';
        if (node.labelPlacement === signature) continue;
        node.labelPlacement = signature;
        label.setAttribute('display', chosen ? 'inline' : 'none');
        if (chosen) {
          label.setAttribute('x', chosen.x); label.setAttribute('y', chosen.y);
          label.setAttribute('dy', 0); label.setAttribute('text-anchor', chosen.anchor);
          label.style.fontSize = fontSize + 'px';
        }
      }
    }

    function paint() {
      if (!graph.nodeSelection) return;
      const queryActive = state.query.trim().length > 0;
      let focus = null;
      const activeId = graph.hover || (!queryActive ? state.selected : null);
      if (activeId) focus = new Set([activeId, ...(graph.adjacency.get(activeId) || [])]);
      else if (queryActive) {
        focus = new Set(graph.matches);
        for (const id of graph.matches) for (const neighbor of graph.adjacency.get(id) || []) focus.add(neighbor);
      }
      graph.nodeSelection
        .classed('is-selected', node => node.id === state.selected)
        .classed('is-neighbor', node => !!focus?.has(node.id) && node.id !== activeId)
        .classed('is-muted', node => !!focus && !focus.has(node.id))
        .classed('is-match', node => queryActive && graph.matches.has(node.id))
        .attr('opacity', node => focus && !focus.has(node.id) ? 0.15 : 1)
        .attr('aria-pressed', node => String(node.id === state.selected));
      graph.nodeSelection.select('.graph-dot')
        .attr('fill', node => colorOf(node.entry))
        .attr('stroke', node => node.id === state.selected ? '#f0f8f6' : queryActive && graph.matches.has(node.id) ? colorOf(node.entry) : 'transparent')
        .attr('stroke-width', node => node.id === state.selected ? 2 : 1.5)
        .attr('r', node => node.radius + (node.id === state.selected ? 2 : 0));
      graph.nodeSelection.select('.graph-halo')
        .attr('r', node => node.radius + 8)
        .attr('fill', node => colorOf(node.entry))
        .attr('opacity', node => node.id === state.selected ? 0.12 : 0);
      graph.nodeSelection.select('.graph-label')
        .attr('fill', node => node.id === state.selected || node.id === graph.hover ? '#f1f5f4' : '#a9b5b9')
        .attr('font-weight', node => node.id === state.selected ? 650 : 400);
      graph.edgeSelection
        .classed('is-active', edge => !!activeId && (edge.source.id === activeId || edge.target.id === activeId))
        .classed('is-muted', edge => !!focus && (!focus.has(edge.source.id) || !focus.has(edge.target.id)))
        .attr('stroke', edge => activeId && (edge.source.id === activeId || edge.target.id === activeId) ? '#91bcae' : '#61717d')
        .attr('stroke-opacity', edge => focus ? (focus.has(edge.source.id) && focus.has(edge.target.id) ? 0.65 : 0.08) : 0.35)
        .attr('stroke-width', edge => activeId && (edge.source.id === activeId || edge.target.id === activeId) ? 1.4 : 0.8);
      updateLabels();
    }

    function draw() {
      if (graph.destroyed) return;
      graph.edgeSelection.attr('x1', edge => edge.source.x).attr('y1', edge => edge.source.y).attr('x2', edge => edge.target.x).attr('y2', edge => edge.target.y);
      graph.nodeSelection.attr('transform', node => `translate(${node.x},${node.y})`);
      for (const node of graph.nodes) positions.set(node.id, { x: node.x, y: node.y });
      updateLabels();
    }

    function fit(animate = false) {
      if (!graph.nodes.length || !graph.width || !graph.height) return;
      const x0 = d3.min(graph.nodes, node => node.x - 105), x1 = d3.max(graph.nodes, node => node.x + 105);
      const y0 = d3.min(graph.nodes, node => node.y - 65), y1 = d3.max(graph.nodes, node => node.y + 65);
      const scale = Math.max(0.05, Math.min(1.35, (graph.width - 55) / Math.max(1, x1 - x0), (graph.height - 110) / Math.max(1, y1 - y0)));
      const transform = d3.zoomIdentity.translate(graph.width / 2 - (x0 + x1) / 2 * scale, graph.height / 2 - (y0 + y1) / 2 * scale + 15).scale(scale);
      graph.svg.interrupt();
      const target = animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? graph.svg.transition().duration(280) : graph.svg;
      target.call(zoom.transform, transform);
    }

    function matchIds() {
      const terms = normalize(state.query).trim().split(/\s+/).filter(Boolean);
      graph.matches = new Set(terms.length ? graph.eligible.filter(entry => {
        const text = searchable.get(entry.id);
        return terms.every(term => text.includes(term));
      }).map(entry => entry.id) : []);
    }

    function stats() {
      const count = graph.nodes.length, total = graph.eligible.length;
      $('graphStats').textContent = `${plural(count, 'note')}${total > count ? ' / ' + total.toLocaleString('fr-FR') : ''} · ${plural(graph.edges.length, 'lien')}${state.query.trim() ? ' · ' + plural(graph.matches.size, 'correspondance') : ''}`;
      $('graphLimit').hidden = total <= MAX_VISIBLE;
      $('graphLimit').textContent = 'Affichage limité à 1 000 notes. Recherche une idée ou explore ses liens en vue locale.';
      $('graphEmpty').hidden = count !== 0;
      $('graphScope').textContent = state.scope === 'local' ? `Vue locale · profondeur ${state.depth}` : 'Vue globale';
      root.querySelector('[data-graph-action="local"]').disabled = !state.selected;
      root.querySelectorAll('.atlas-scope button').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.graphAction === state.scope)));
    }

    function neighborButton(id, detail = '') {
      const entry = all.get(id);
      return entry ? `<button type="button" class="atlas-neighbor" data-graph-select="${escape(id)}"><span class="atlas-swatch" style="background:${colorOf(entry)}"></span><span>${escape(entry.title)}${detail ? `<small>${escape(detail)}</small>` : ''}</span><span aria-hidden="true">→</span></button>` : '';
    }

    function inspector() {
      let html = '';
      if (state.query.trim()) {
        const matches = [...graph.matches].map(id => all.get(id));
        html += `<div class="atlas-search-results"><span class="atlas-kicker">RECHERCHE</span><h2>${plural(matches.length, 'correspondance')}</h2>${matches.slice(0, 20).map(entry => neighborButton(entry.id, entry.type)).join('') || '<p class="muted">Aucune idée ne correspond à ces mots dans la vue actuelle.</p>'}${matches.length > 20 ? '<p class="muted">20 résultats affichés. Précise la recherche pour retrouver les autres.</p>' : ''}</div>`;
      }
      const entry = all.get(state.selected);
      if (entry && !state.query.trim()) {
        const ins = [...incoming.get(entry.id)], outs = [...outgoing.get(entry.id)];
        const visible = new Set(graph.nodes.map(node => node.id));
        html += `<div class="atlas-note-detail"><div class="atlas-note-top"><span class="atlas-kicker">${escape(demo?'Exemple fictif':noteOrigin(entry))}</span><button type="button" class="atlas-close" data-graph-action="deselect" aria-label="Désélectionner la note">×</button></div><span class="tag" style="color:${colorOf(entry)}">${escape(entry.type)}</span><h2 class="atlas-note-title">${escape(entry.title)}</h2><p class="atlas-note-meta">${escape(entry.domain)} · ${escape(entry.state)}</p><p class="atlas-note-body">${escape(entry.body.slice(0, 700))}${entry.body.length > 700 ? '…' : ''}</p>${entry.next ? `<div class="todo"><small>Prochaine action</small>${escape(entry.next)}</div>` : ''}${entry.source ? `<p class="atlas-note-source">${escape(sourceLine(entry))}</p>` : ''}${demo?'':`<button type="button" class="primary atlas-open-note" data-graph-action="edit">Ouvrir la note</button>${entry.state === 'Archivé' ? '' : `<button type="button" class="rag-from-map" data-act="asknote" data-id="${escape(entry.id)}">Interroger avec l’assistant</button>`}`}${reading(entry)}${linkReasons(entry,all).map(([other,why])=>`<div class="link-note"><span class="overline">Lien entre thèmes</span><p>${escape(why)}</p>${neighborButton(other.id,visible.has(other.id)?'':'Hors de la vue actuelle')}</div>`).join('')}<div class="atlas-metrics"><span><b>${outs.length}</b> liens sortants</span><span><b>${ins.length}</b> liens entrants</span></div>${outs.length ? `<h3>Cette idée mène à</h3>${outs.slice(0, 40).map(id => neighborButton(id, visible.has(id) ? '' : 'Hors de la vue actuelle')).join('')}${outs.length > 40 ? `<p class="muted">${outs.length - 40} autres liens dans la note complète.</p>` : ''}` : ''}${ins.length ? `<h3>Ces idées y font référence</h3>${ins.slice(0, 40).map(id => neighborButton(id, visible.has(id) ? '' : 'Hors de la vue actuelle')).join('')}${ins.length > 40 ? `<p class="muted">${ins.length - 40} autres références.</p>` : ''}` : ''}${!outs.length && !ins.length ? '<p class="muted">Cette note n’a pas encore de lien. Ouvre-la pour la relier à une autre idée.</p>' : ''}</div>`;
      } else if (!state.query.trim()) {
        const ranked = [...graph.nodes].sort((a,b)=>b.degree-a.degree);
        const projects = ranked.filter(n=>n.entry.type==='Projet');
        const starts = (projects.length ? projects : ranked).slice(0,4);
        const visible = new Set(ranked.map(n=>n.id));
        const routes = bridges.filter(([a,b])=>visible.has(a) && visible.has(b) && unchanged(all.get(a)) && unchanged(all.get(b)) && outgoing.get(a).has(b));
        const links = routes.length ? routes.map(([a,b,why])=>
          `<button class="route" data-graph-select="${escape(a)}"><small><i style="background:${colorOf(all.get(a))}"></i>${escape(groups[family(all.get(a))][0])} → <i style="background:${colorOf(all.get(b))}"></i>${escape(groups[family(all.get(b))][0])}</small>${escape(why)}</button>`).join('') : '';
        const suggested = ranked.filter(n=>refFor(n.entry)).slice(0,5);
        html = `<div class="atlas-hubs"><span class="overline">${projects.length?'Projets visibles':'Notes les plus reliées'}</span>
          ${starts.map(n=>neighborButton(n.id,plural(n.degree,'lien'))).join('')||'<p class="muted">Aucune note visible</p>'}</div>
          ${links?`<div class="routes"><div class="overline">Liens entre thèmes · ${routes.length}</div>${links}</div>`:''}
          ${!links && suggested.length ? `<div class="routes"><div class="overline">Avec référence</div>${suggested.map(n=>neighborButton(n.id,refFor(n.entry).p)).join('')}</div>`:''}
          <p class="atlas-disclaimer">Chaque trait relie deux notes. La taille d’un point indique le nombre de voisins dans le filtre actif. Les couleurs suivent le réglage choisi.</p>`;
      }
      $('graphInspector').querySelector('.atlas-inspector-content').innerHTML = html;
    }

    function legend() {
      const counts = new Map();
      for (const node of graph.nodes) { const key = node.entry[state.color]; counts.set(key, (counts.get(key) || 0) + 1); }
      if (state.color === 'theme') {
        $('graphLegend').textContent = 'Taille des points selon le nombre de connexions';
        return;
      }
      const categories = state.color === 'type' ? TYPES : DOMAINS;
      $('graphLegend').innerHTML = categories.filter(category => counts.has(category)).map(category => `<span class="atlas-legend-item"><span class="atlas-swatch" style="background:${PALETTE[categories.indexOf(category) % PALETTE.length]}"></span>${escape(category)}<small>${counts.get(category)}</small></span>`).join('');
    }

    function select(id, reveal = false) {
      if (id && state.query) { state.query = $('graphSearch').value = ''; graph.matches.clear(); }
      state.selected = id && all.has(id) ? id : null;
      graph.hover = null;
      if (state.selected && reveal) {
        const entry = all.get(state.selected);
        if (theme >= 0 && family(entry) !== theme) theme = -1;
        if (entry.state === 'Archivé') { state.archived = true; $('graphArchived').checked = true; }
        if (state.type !== 'all' && entry.type !== state.type) { state.type = 'all'; $('graphType').value = 'all'; }
        if (!graph.nodes.some(n=>n.id===state.selected)) {state.orphans = true; $('graphOrphans').checked = true;}
      }
      if (!state.selected && state.scope === 'local') { state.scope = 'global'; rebuild(true); return; }
      if (state.scope === 'local' || (state.selected && !graph.nodes.some(node => node.id === state.selected))) rebuild(true);
      else { paint(); stats(); inspector(); }
      $('graphInspector').scrollTop = 0;
      const target = graph.nodes.find(n=>n.id===state.selected);
      if (target && reveal && graph.nodes.length > 30) {
        graph.svg.interrupt().call(zoom.transform,d3.zoomIdentity.translate(graph.width/2-target.x,graph.height/2-target.y));
      }
    }

    function rebuild(recenter = true) {
      graph.svg.interrupt();
      if (graph.simulation) graph.simulation.stop();
      graph.hover = null;
      themes();
      let eligible = entries.filter(entry => (theme < 0 || theme === family(entry)) && (state.archived || entry.state !== 'Archivé') && (state.type === 'all' || entry.type === state.type));
      let allowed = new Set(eligible.map(entry => entry.id));
      let edges = allEdges.filter(edge => allowed.has(edge.source) && allowed.has(edge.target));
      const adjacency = new Map(eligible.map(entry => [entry.id, new Set()]));
      for (const edge of edges) { adjacency.get(edge.source).add(edge.target); adjacency.get(edge.target).add(edge.source); }
      if (!state.orphans) eligible = eligible.filter(entry => adjacency.get(entry.id).size > 0);
      allowed = new Set(eligible.map(entry => entry.id));
      if (state.selected && !allowed.has(state.selected)) { state.selected = null; state.scope = 'global'; }
      if (state.scope === 'local' && state.selected) {
        const neighborhood = new Set([state.selected]);
        let frontier = [state.selected];
        for (let depth = 0; depth < state.depth; depth++) {
          const next = [];
          for (const id of frontier) for (const neighbor of adjacency.get(id) || []) if (!neighborhood.has(neighbor)) { neighborhood.add(neighbor); next.push(neighbor); }
          frontier = next;
        }
        eligible = eligible.filter(entry => neighborhood.has(entry.id));
      }
      graph.eligible = eligible;
      graph.adjacency = adjacency;
      matchIds();
      const priority = id => id === state.selected ? 1000000 : graph.matches.has(id) ? 100000 : (adjacency.get(id)?.size || 0);
      let shown = eligible.length > MAX_VISIBLE ? [...eligible].sort((a, b) => priority(b.id) - priority(a.id)).slice(0, MAX_VISIBLE) : eligible;
      allowed = new Set(shown.map(entry => entry.id));
      graph.edges = edges.filter(edge => allowed.has(edge.source) && allowed.has(edge.target)).map(edge => ({ ...edge }));
      graph.nodes = shown.map((entry, index) => {
        const previous = positions.get(entry.id);
        const angle = index * Math.PI * (3 - Math.sqrt(5));
        const radius = 70 * Math.sqrt(index + 1);
        const degree = adjacency.get(entry.id)?.size || 0;
        return { id: entry.id, entry, degree, radius: 4.5 + Math.min(9, Math.sqrt(degree) * 2.1), x: previous?.x ?? Math.cos(angle) * radius, y: previous?.y ?? Math.sin(angle) * radius };
      });
      graph.edgeSelection = edgeLayer.selectAll('line.graph-edge').data(graph.edges, edge => JSON.stringify([edge.source.id || edge.source, edge.target.id || edge.target])).join('line').attr('class', 'graph-edge').attr('vector-effect', 'non-scaling-stroke');
      graph.nodeSelection = nodeLayer.selectAll('g.graph-node').data(graph.nodes, node => node.id).join(enter => {
        const group = enter.append('g').attr('class', 'graph-node');
        group.append('circle').attr('class', 'graph-halo');
        group.append('circle').attr('class', 'graph-dot');
        group.append('text').attr('class', 'graph-label').attr('text-anchor', 'middle').attr('pointer-events', 'none').attr('font-family', 'system-ui, sans-serif').attr('paint-order', 'stroke').attr('stroke', '#10151b').attr('stroke-width', 4).attr('stroke-linejoin', 'round');
        group.append('title');
        return group;
      });
      graph.nodeSelection.attr('data-node-id', node => node.id).attr('tabindex', graph.nodes.length <= 200 ? 0 : -1).attr('role', 'button').attr('aria-label', node => node.entry.title + ', ' + node.entry.type + ', ' + plural(node.degree, 'connexion')).style('cursor', 'grab');
      graph.nodeSelection.select('title').text(node => node.entry.title);
      graph.nodeSelection.each(function(node) { node.labelElement = this.querySelector('.graph-label'); });
      graph.nodeSelection.select('.graph-label').attr('dy', node => node.radius + 19).text(node => node.entry.title.length > 34 ? node.entry.title.slice(0, 32) + '…' : node.entry.title);
      graph.nodeSelection.on('mouseenter.graph', (event, node) => { graph.hover = node.id; paint(); }).on('mouseleave.graph', () => { graph.hover = null; paint(); }).on('focus.graph', (event, node) => { graph.hover = node.id; paint(); }).on('blur.graph', () => { graph.hover = null; paint(); }).on('click.graph', (event, node) => { event.stopPropagation(); select(node.id); }).on('dblclick.graph', (event, node) => { event.stopPropagation(); state.selected = node.id; onEdit(node.id); }).on('keydown.graph', (event, node) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); select(node.id); } });
      graph.nodeSelection.call(d3.drag().container(() => viewport.node()).clickDistance(5).on('start.graph', (event, node) => {
        event.sourceEvent.stopPropagation();
        node.fx = node.x; node.fy = node.y;
        if (!event.active && !state.paused) graph.simulation.alphaTarget(0.12).restart();
      }).on('drag.graph', (event, node) => { node.fx = node.x = event.x; node.fy = node.y = event.y; draw(); }).on('end.graph', (event, node) => { node.fx = null; node.fy = null; if (!event.active) graph.simulation.alphaTarget(0); }));
      graph.clusters = groups.map((_,i)=>graph.nodes.filter(n=>family(n.entry)===i));
      graph.grouped = graph.nodes.length > 65 && graph.clusters.filter(g=>g.length).length > 1 && theme < 0;
      captions.selectAll('g').remove();
      const tags = captions.selectAll('g').data(groups.map((_,i)=>i).filter(i=>graph.clusters[i].length)).join('g')
        .attr('data-theme',i=>i);
      tags.append('rect').attr('width',i=>groups[i][0].length*6.3+24).attr('height',24).attr('x',i=>-groups[i][0].length*3.15-12).attr('y',-12).attr('rx',12).attr('fill','#101923').attr('stroke',i=>groups[i][1]).attr('stroke-opacity',.5);
      tags.append('text').attr('text-anchor','middle').attr('y',4).style('fill',i=>groups[i][1]).text(i=>groups[i][0]);
      const anchor = (n,k)=>graph.grouped ? groups[family(n.entry)][k] : 0;
      graph.simulation = d3.forceSimulation(graph.nodes).stop().alphaDecay(0.035).velocityDecay(0.45)
        .force('link', d3.forceLink(graph.edges).id(node => node.id).distance(state.distance).strength(e=>graph.grouped && family(e.source.entry)!==family(e.target.entry) ? .008 : .12))
        .force('charge', d3.forceManyBody().strength(-state.repulsion).distanceMax(1400))
        .force('collide', d3.forceCollide().radius(node => 30 + Math.min(36, node.entry.title.length * 1.2)).iterations(1))
        .force('x', d3.forceX(n=>anchor(n,2)).strength(graph.grouped ? .155 : .025)).force('y', d3.forceY(n=>anchor(n,3)).strength(graph.grouped ? .245 : .035));
      const ticks = graph.nodes.length <= 100 ? 100 : graph.nodes.length <= 500 ? 45 : 25;
      graph.simulation.tick(ticks);
      graph.simulation.on('tick', draw);
      draw(); paint(); stats(); inspector(); legend();
      if (graph.first && graph.initialTransform) {
        const transform = graph.initialTransform;
        graph.svg.call(zoom.transform, d3.zoomIdentity.translate(transform.x, transform.y).scale(transform.k));
      } else if (recenter) fit(false);
      graph.first = false;
      if (!state.paused && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) graph.simulation.alpha(Math.min(0.15, graph.simulation.alpha())).restart();
    }

    function resize() {
      if (graph.destroyed) return;
      const bounds = $('graphStage').getBoundingClientRect();
      const width = Math.max(1, bounds.width), height = Math.max(1, bounds.height);
      const previousWidth = graph.width, previousHeight = graph.height;
      if (width === graph.width && height === graph.height) return;
      graph.width = width; graph.height = height;
      graph.svg.attr('viewBox', `0 0 ${width} ${height}`).attr('width', width).attr('height', height);
      zoom.extent([[0, 0], [width, height]]);
      if (!previousWidth || !graph.transform || Math.abs(width-previousWidth)>120) {graph.svg.interrupt();fit(false);}
      else {
        const transform = graph.transform;
        graph.svg.call(zoom.transform, d3.zoomIdentity.translate(transform.x + (width - previousWidth) / 2, transform.y + (height - previousHeight) / 2).scale(transform.k));
      }
    }

    function pause() {
      state.paused = !state.paused;
      if (state.paused) graph.simulation.stop();
      else graph.simulation.alpha(0.3).restart();
      const button = root.querySelector('[data-graph-action="pause"]');
      button.textContent = state.paused ? '▶︎' : 'Ⅱ';
      button.setAttribute('aria-pressed', String(state.paused));
      button.setAttribute('aria-label', (state.paused ? 'Relancer' : 'Mettre en pause') + ' l’animation');
      button.title = button.getAttribute('aria-label');
    }

    listen(root, 'click', async event => {
      const category = event.target.closest('[data-theme]');
      if (category) {chooseTheme(Number(category.dataset.theme));return;}
      const neighbor = event.target.closest('[data-graph-select]');
      if (neighbor) {
        if(neighbor.classList.contains('route')) {
          state.scope='local';
          state.depth=1;
          $('graphDepth').value='1';
        }
        select(neighbor.dataset.graphSelect,true);
        return;
      }
      const control = event.target.closest('[data-graph-action]');
      if (!control) return;
      const action = control.dataset.graphAction;
      if (action === 'global' || action === 'local') { if (action === 'local' && !state.selected) return; state.scope = action; rebuild(true); }
      if (action === 'zoom-in' || action === 'zoom-out') graph.svg.call(zoom.scaleBy, action === 'zoom-in' ? 1.3 : 1 / 1.3);
      if (action === 'fit') fit(!state.paused);
      if (action === 'pause') pause();
      if (action === 'deselect') {select(null);fit(false);}
      if (action === 'edit' && state.selected) onEdit(state.selected);
      if (action === 'reset') { theme=-1; state.type = 'all'; state.archived = false; state.orphans = true; state.scope = 'global'; state.query = ''; state.selected = null; $('graphType').value = 'all'; $('graphSearch').value = ''; $('graphArchived').checked = false; $('graphOrphans').checked = true; rebuild(true); }
      if (action === 'fullscreen') {
        try {
          if (document.fullscreenElement === root) await document.exitFullscreen();
          else if (root.classList.contains('is-expanded')) { root.classList.remove('is-expanded'); resize(); }
          else if (root.requestFullscreen) await root.requestFullscreen();
          else { root.classList.toggle('is-expanded'); resize(); }
        } catch { root.classList.toggle('is-expanded'); resize(); }
        fullscreenLabel();
      }
    });
    listen($('graphSearch'), 'input', event => {
      state.query = event.target.value.slice(0, 500); graph.hover = null;
      if (graph.eligible.length > MAX_VISIBLE) rebuild(false);
      else { matchIds(); paint(); stats(); inspector(); }
    });
    listen($('graphColor'), 'change', event => { state.chosenColor = true; state.color = event.target.value; paint(); legend(); inspector(); });
    listen($('graphType'), 'change', event => { state.type = event.target.value; rebuild(true); });
    listen($('graphLabels'), 'change', event => { state.labels = event.target.checked; updateLabels(); });
    listen($('graphOrphans'), 'change', event => { state.orphans = event.target.checked; rebuild(true); });
    listen($('graphArchived'), 'change', event => { state.archived = event.target.checked; rebuild(true); });
    listen($('graphDepth'), 'change', event => { state.depth = Number(event.target.value); if (state.scope === 'local') rebuild(true); });
    for (const [id, key] of [['graphRepulsion', 'repulsion'], ['graphDistance', 'distance']]) listen($(id), 'input', event => {
      state[key] = Number(event.target.value);
      graph.simulation.force('charge').strength(-state.repulsion);
      graph.simulation.force('link').distance(state.distance);
      if (!state.paused) graph.simulation.alpha(0.45).restart();
      else { graph.simulation.alpha(0.45).tick(50); draw(); }
    });
    listen(document,'pointerdown',event=>{
      if (!$('graphOptions').contains(event.target)) $('graphOptions').open=false;
    });
    listen(root, 'keydown', event => {
      if (event.key === 'Escape' && $('graphOptions').open) { $('graphOptions').open = false; return; }
      if (event.key !== 'Escape') return;
      if (root.classList.contains('is-expanded')) { event.preventDefault(); root.classList.remove('is-expanded'); fullscreenLabel(); resize(); return; }
      if (document.fullscreenElement || event.target.matches('input,select,textarea')) return;
      select(null);
    });
    function fullscreenLabel() {
      const button = root.querySelector('[data-graph-action="fullscreen"]');
      const expanded = document.fullscreenElement === root || root.classList.contains('is-expanded');
      button.setAttribute('aria-label', expanded ? 'Quitter le plein écran' : 'Agrandir le graphe');
      button.title = button.getAttribute('aria-label');
    }
    listen(document, 'fullscreenchange', () => { fullscreenLabel(); resize(); });
    resize(); rebuild(false);
    if (!graph.initialTransform) fit(false);
    graph.resizeObserver = new ResizeObserver(resize);
    graph.resizeObserver.observe($('graphStage'));
    return destroy;
  }

  function destroy() {
    if (!current) return;
    const graph = current;
    graph.destroyed = true;
    graph.simulation?.stop();
    graph.resizeObserver?.disconnect();
    graph.abort.abort();
    graph.svg.interrupt();
    graph.svg.on('.zoom', null).on('.background', null);
    graph.nodeSelection?.on('.graph', null).on('.drag', null);
    current = null;
  }

  return { markup, mount, destroy };
}
window.CortexGraph=createCortexGraph();
window.DemoGraph=createCortexGraph(true);
