const assert=require('node:assert/strict');
const vm=require('node:vm');
const source=require('node:fs').readFileSync(__dirname+'/../app/welcome.js','utf8');
async function scenario(configured,engine,offline){
 const calls=[],elements={},dialog={setAttribute(){},querySelector(id){return elements[id]??={value:'',add(){}}},showModal(){this.shown=true},close(){this.shown=false},remove(){}};
 const ctx={Option:class{},V2:{providers:{ollama:'Ollama'}},LocalEngine:{available:true},Rag:{load:async()=>{}},render(){},document:{createElement:()=>dialog,body:{append(){}}},api:async(path,data)=>{
  calls.push([path,data]);
  if(path==='settings'&&!data)return {configured,hardware:{ram:16,chip:'fixture'},settings:{engine:'lmstudio',ports:{ollama:11434}}};
  if(path==='models'){if(offline)throw Error();return {models:['fixture']}}
 }};
 await vm.runInNewContext(source+';communityWelcome()',ctx);
 if(configured){assert.equal(dialog.shown,undefined);return}
 assert.equal(dialog.shown,true);assert.equal(calls.length,1);
 if(engine){
  elements.select.value=engine;elements.select.onchange();
  await elements['#probe'].onclick();
  assert.equal(calls[1][1].port,11434);assert.equal(calls[1][1].allow,true);
  assert.equal(calls[2][0],'models');assert.equal(calls[3][1].engine,'');
  assert.match(elements.output.textContent,offline?/indisponible/:/fixture/);
 }
 await elements['#begin'].onclick();
 assert.equal(dialog.shown,false);
 assert.equal(calls.at(-1)[1].engine,engine||'lmstudio');
 if(!engine)assert.deepEqual(calls.map(x=>x[0]),['settings','settings']);
}
(async()=>{await scenario(true);await scenario(false);await scenario(false,'ollama');await scenario(false,'ollama',true)})().catch(e=>{console.error(e);process.exit(1)})
