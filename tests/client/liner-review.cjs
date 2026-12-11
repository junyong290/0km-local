// Fixed lens gestures. Keep the existing project running and substitute only
// the backed-up model and its original shader in the comparison browser.
const {chromium}=require('playwright-core'),fs=require('fs'),{execFileSync}=require('child_process'),ts=require('../../client/node_modules/typescript'),assert=require('assert/strict')
const origin='http://127.0.0.1:18390',dir='../crew-review'
;(async()=>{
 const b=await chromium.launch({channel:'chrome',timeout:120000})
 try{
 for(const version of ['before','after']){
   const p=await b.newPage({viewport:{width:1366,height:768}})
   const errors=[]
   p.on('pageerror',e=>errors.push(e.message))
   if(version==='before'){
     await p.route(/\/models\/aircraft-cabin-studio\.(glb|json)(\?|$)/,r=>r.fulfill({path:dir+'/original/'+new URL(r.request().url()).pathname.split('/').pop()}))
     await p.route(/\/src\/cabinLight\.ts(\?|$)/,async r=>{
       const response=await r.fetch(),src=await response.text()
       const module=src.match(/["']([^"']+\/three\.js[^"']*)["']/)[1]
       const old=execFileSync('git',['show','38d6d99:client/src/cabinLight.ts'],{encoding:'utf8'})
       await r.fulfill({contentType:'text/javascript',body:ts.transpile(old,{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}).replace(/['"]three['"]/,JSON.stringify(module))})
     })
   }
   p.setDefaultTimeout(90000)
   for(const [seat,dx,dy] of [['02B',-180,65],['03A',-110,87],['08E',165,57]]){
     await p.goto(origin+'/#/flight?preview=1&view=seated&seat='+seat)
     await p.locator('[data-camera=seated]').waitFor()
     await p.waitForTimeout(1700)
     await p.getByRole('button',{name:'시선 정면으로'}).click()
     await p.waitForTimeout(500)
     await p.mouse.move(684,383);await p.mouse.down()
     await p.mouse.move(684+dx,383+dy,{steps:15});await p.mouse.up()
     await p.waitForTimeout(1000)
     await p.screenshot({path:dir+'/liner-'+version+'-'+seat+'.jpg',quality:93})
   }
   assert.deepEqual(errors,[])
   await p.close()
 }
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
