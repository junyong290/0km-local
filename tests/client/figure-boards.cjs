const {chromium}=require('playwright-core'), {pathToFileURL}=require('node:url')
;(async()=>{
 const b=await chromium.launch({channel:'chrome',timeout:95000})
 try{const p=await b.newPage({viewport:{width:1005,height:1005}})
 await p.goto(pathToFileURL(require('path').resolve('work/figure22/after/hamster-front.webp')).href)
 for(const sheet of ['front','side','back','head','joint','cap','travel','walk','sit']){
  await p.evaluate(name=>{
      document.body.style='margin:0'
      document.body.innerHTML='<div id="view" style="display:grid;grid-template-columns:repeat(3,1fr);background:#f3ede6">'+['hamster','sheep','gecko','boy','girl','siam','snow','giraffe','beagle'].map(k=>'<img style="width:335px;height:335px" src="'+k+'-'+name+'.webp">').join('')+'</div>'
  },sheet)
  await p.waitForFunction(()=>Array.from(document.images).every(x=>x.complete&&x.naturalWidth))
  await p.screenshot({path:'work/figure22/board-'+sheet+'.jpg',quality:96})
 }
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
