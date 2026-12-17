// No real pass, account or network. Use node --test scripts/test-beta-access.mjs.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,unlinkSync,rmdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {readPass,setPass,betaCookie,issuePass,betaRoute} from './beta-access.mjs'

test('a flight number cannot grant site access and old proofs expire on rotation or stop',t=>{
  const dir=mkdtempSync(join(tmpdir(),'study-gate-'))
  setPass(dir,'start')
  t.after(()=>{unlinkSync(join(dir,'beta-pass.json'));rmdirSync(dir)})
  const req={headers:{}}
  const res={appendHeader(name,value){
    assert.equal(name,'Set-Cookie')
    assert.match(value,/Path=\/; Secure; HttpOnly; SameSite=Lax/)
    req.headers.cookie=value.split(';')[0]
  }}
  const current=()=>betaCookie(req,readPass(dir))
  assert.equal(issuePass(readPass(dir),'123456',res),false)
  assert.equal(current(),false)
  const grant=()=>issuePass(readPass(dir),readPass(dir).code.match(/.{4}/g).join('-'),res)
  assert.ok(grant())
  assert.ok(current())
  const cookie=req.headers.cookie
  req.headers.cookie=cookie.slice(0,-1)+(cookie.endsWith('0')?'1':'0')
  assert.equal(current(),false)
  req.headers.cookie=cookie
  setPass(dir,'rotate')
  assert.equal(current(),false)
  assert.ok(grant())
  setPass(dir,'stop')
  assert.equal(current(),false)
  setPass(dir,'start')
  assert.equal(current(),false)
})

test('only named user APIs can pass the outer gate',()=>{
  const id='1912ad62-cc1b-4845-8d0e-ae6e8024ec33'
  for(const [method,path] of [['POST','/study-flights'],['GET','/study-flights/'+id],['POST','/study-flights/'+id+'/seat'],
    ['GET','/me/diary'],['DELETE','/me/diary/selection/'+id],['PUT','/me/wardrobe'],['POST','/break']]){
    assert.ok(betaRoute(method,path),path)
  }
  for(const path of ['/admin','/health','/study-invites/entry','/me/../admin','/import-runs','/study-flights/'+id+'/moderate','/users','/env']){
    for(const method of ['GET','POST','PUT','PATCH','DELETE'])assert.equal(betaRoute(method,path),false,path)
  }
})
