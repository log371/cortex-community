const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const read=n=>fs.readFileSync(__dirname+'/../app/'+n,'utf8');
const html=read('index.html');
const context=vm.createContext({document:{addEventListener(){}},window:{},desktop:true,esc:String,db:{entries:[],focus:[]},setInterval(){}});
vm.runInContext(read('community.js')+read('edition.js')+read('graph.js')+html.match(/const pages = \[[\s\S]*?\];/)[0],context);
const run=s=>vm.runInContext(s,context);
const start=run('Community.start()');
for(const phrase of ['Créer une note','Importer des documents','Configurer une IA locale','Explorer l’exemple'])assert.ok(start.includes(phrase));
for(const page of run('pages')){
 const nav=run('Community.navigation(pages,'+JSON.stringify(page)+',[])');
 assert.equal(nav.split('aria-current="page"').length,2);
 assert.ok(!nav.includes('undefined'));
 assert.equal(nav.split('data-id=').length-1,run('pages.length'));
}
assert.ok(!run("Community.navigation(pages.filter(x=>x!=='Mobile'),'Cockpit',[])").includes('Mobile'));
assert.equal(run('Community.sample().length'),6);
assert.ok(run('Community.sample().every(n=>n.links.every(id=>Community.sample().some(t=>t.id===id)))'));
assert.ok(run('window.DemoGraph !== window.CortexGraph'));
assert.equal(run('db.entries.length'),0);
assert.match(run('cockpit([])'),/Projets prioritaires/);
assert.ok(!html.includes('Qwen · RAG'));
const info={classList:{toggle(){}}};
context.document.getElementById=id=>id==='localInfo'?info:null;
context.api=async()=>({gate:{engine:'ollama',seconds:60},settings:{},hardware:{}});
vm.runInContext(read('v2.js'),context);
(async()=>{
 await run('V2.load()');assert.match(info.textContent,/Ollama autorisé/);
 context.api=async()=>({gate:{engine:'',seconds:0}});
 await run('V2.syncGate()');assert.match(info.textContent,/IA verrouillée/);
 context.api=async()=>{throw Error()};
 await run('V2.syncGate()');assert.match(info.textContent,/inconnu/);
})().catch(e=>{console.error(e);process.exit(1)});
