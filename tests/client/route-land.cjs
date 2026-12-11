// Compare the actual device-resolution shoreline against the previous SVG
// renderer. The isolated Vite server serves both source maps and components.
const { chromium }=require('playwright-core')
const assert=require('node:assert/strict')
async function run(){
  const b=await chromium.launch({channel:'chrome'})
  try{
    const p=await b.newPage({viewport:{width:1100,height:740},deviceScaleFactor:2})
    // No login or ticket is needed to compare the public chart geometry.
    await p.goto('http://127.0.0.1:18390/#/')
    const rows=await p.evaluate(async()=>{
      const {paintLand,routeLand}=await import('/src/routeLand.ts')
      const result=[]
      const image=async name=>{
        const i=new Image()
        i.src='/maps/'+name+'-land.svg'
        await i.decode()
        return i
      }
      const [world,korea]=await Promise.all(['world','korea'].map(image))
      for(const [name,x,y,w,worlds,regional] of [
        ['ICN–FUK',303,53,11,[0],false],
        ['GMP–CJU',303,51,9,[],true],
        ['regional edge',294,44,28,[0],true],
        ['date line',290,22,160,[0,360],false],
        ['zoom',305.8,55.7,1,[0],true]
      ]){
        const a=document.createElement('canvas'), b=document.createElement('canvas')
        paintLand(a,440,200,{x,y,w,h:w/2.2},worlds,await routeLand(regional))
        b.width=a.width;b.height=a.height
        const ctx=b.getContext('2d',{willReadFrequently:true})
        ctx.fillStyle='#314d53';ctx.fillRect(0,0,b.width,b.height)
        const s=b.width/w
        ctx.setTransform(s,0,0,s,-x*s,-y*s)
        for(const left of worlds.length?worlds:[0])ctx.drawImage(world,left,0,360,180)
        if(regional){ctx.fillRect(298,47,18,14);ctx.drawImage(korea,298,47,18,14)}
        const pixels=c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data
        const actual=pixels(a),expected=pixels(b)
        let diff=0
        for(let i=0;i<actual.length;i+=4)if(Math.abs(actual[i]-expected[i])>24)diff++
        result.push({name,width:a.width,height:a.height,difference:diff/(a.width*a.height)})
      }
      return result
    })
    console.log(rows)
    for(const r of rows){assert.equal(r.width,880);assert.equal(r.height,400);assert(r.difference<.01,r.name)}
  }finally{await b.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
