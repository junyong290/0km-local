import {createGateway} from './gateway.mjs'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import test from 'node:test'
async function setup(t,file,env={},provide){
  let hits=0
  const g=createGateway(file,{OPENAI_API_KEY:'test-only',PROVIDER_HARD_LIMIT_CONFIRMED:'yes',...env},
    async(url,opts)=>{
      hits++
      assert.equal(url,'https://api.openai.com/v1/chat/completions')
      const data=JSON.parse(opts.body)
      assert.equal(data.store,false)
      if(provide)await provide()
      const matches=[{id:0,key:'학교'}]
      return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({matches})}}],usage:{prompt_tokens:99,completion_tokens:19}})
    })
  await new Promise(resolve=>g.server.listen(0,'127.0.0.1',resolve))
  const call=async(token,id=1,body={},method='POST')=>{
    const path=id===0?'session':'jobs/'+String(id).padStart(64,'0')
    const r=await fetch('http://127.0.0.1:'+g.server.address().port+'/mate-ai/v1/'+path,{
      method,headers:{authorization:'Bearer '+token,'content-type':'application/json'},
      body:method==='GET'?undefined:JSON.stringify({pages:3,bytes:10485760,fields:[
        {id:0,kind:'표',label:'재학대학교',near:['학번'],ref:'f'.repeat(16)}],...body})})
    return {...await r.json(),status:r.status}
  }
  t.after(()=>{g.server.close();g.close()})
  return {g,call,hits:()=>hits}
}
test('scope, three uses, replay after restart, id collisions and another user on same IP',async t=>{
  const file=join(mkdtempSync(join(tmpdir(),'mate-check-')),'db')
  const {g,call,hits}=await setup(t,file)
  const a=g.issue(),b=g.issue()
  assert.equal((await call('none')).status,401)
  assert.equal((await call(a,0,{},'GET')).left,3)
  for(const body of [{pages:4},{bytes:10485761},{fields:[]},{extra:'x'.repeat(15000)}])
    assert.equal((await call(a,1,body)).status,413)
  for(const body of [{name:'private'},{fields:[{value:'not allowed'}]}])
    assert.equal((await call(a,1,body)).status,400)
  assert.equal(hits(),0)
  const first=await call(a)
  assert.equal(first.state,'done')
  assert.equal((await call(b,1,{},'GET')).status,404)
  assert.deepEqual(first,await call(a))
  assert.equal((await call(a,1,{pages:2})).status,409)
  assert.equal((await call(a,2)).left,1)
  assert.equal((await call(a,3)).left,0)
  assert.equal((await call(a,4)).status,429)
  assert.equal((await call(b)).left,2)
  assert.equal(hits(),4)
  const next=await setup(t,file)
  assert.equal((await next.call(a,4)).status,429)
  assert.equal((await next.call(a)).state,'done')
  assert.equal(next.hits(),0)
})
test('global cap and missing configuration fail closed',async t=>{
  for(const [options,status] of [[{BUDGET_MICRO_USD:1},429],[{OPENAI_API_KEY:''},503],[{PROVIDER_HARD_LIMIT_CONFIRMED:''},503]]){
    const {g,call,hits}=await setup(t,':memory:',options)
    assert.equal((await call(g.issue())).status,status)
    assert.equal(hits(),0)
  }
})
test('late response and connection loss cannot dispatch duplicate paid calls',async t=>{
  let release,start
  const gate=new Promise(r=>release=r), begun=new Promise(r=>start=r)
  const {g,call,hits}=await setup(t,':memory:',{PARALLEL:1},async()=>{start();await gate;throw Error('timeout')})
  const token=g.issue()
  const pending=call(token)
  await begun
  assert.equal((await call(token)).state,'running')
  assert.equal((await call(g.issue())).status,409)
  release()
  assert.equal((await pending).state,'unknown')
  assert.equal((await call(token)).state,'unknown')
  assert.equal(hits(),1)
})
