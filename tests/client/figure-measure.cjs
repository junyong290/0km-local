// Read sheet pixels in Chrome without copying any artwork into the web build.
const fs=require('node:fs'), {chromium}=require('playwright-core')
const dir='work/figure22/',rows=require('../../assets/tools/figure-sheet.json').rows
;(async()=>{
 const b=await chromium.launch({channel:'chrome'})
 try{
  const p=await b.newPage()
  const data={}
  for(const [id,row] of Object.entries(rows)){
   const url='data:image/png;base64,'+fs.readFileSync(dir+'refs/'+id+'.png').toString('base64')
   const info=await p.evaluate(async({url,row,id})=>{
    const img=new Image();img.src=url;await img.decode()
    const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height
    const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0)
    const buf=ctx.getImageData(0,0,img.width,img.height).data
    const outlines=[]
    for(const center of row.slice(21,24)){
      const span=[]
      for(let y=row[1];y<row[2];y++){
        let L=300,R=-300
        for(let x=-284;x<=284;x++){
         const k=(y*img.width+center+x)*4
         const [r,g,b]=[buf[k],buf[k+1],buf[k+2]]
         const compare=(y*img.width+center+Math.sign(x)*270)*4
         const distance=Math.hypot(r-buf[compare],g-buf[compare+1],b-buf[compare+2])
         if(distance<13 || Math.abs(x)>265)continue
         if(y>row[2]-38&&r>195&&g>170&&b>157&&r-g<36)continue
         L=Math.min(L,x);R=Math.max(R,x)
        }
        span.push([L,R])
      }
      outlines.push(span)
    }
    return outlines
   },{url,row,id})
   data[id]=info
   const span=info[0]
   console.log(id,'neck -> wrist',Array.from({length:9},(_,i)=>{const [a,b]=span[Math.round(row[11]+(row[13]-row[11])*i/8-row[1])];return b-a}).join(','))
  }
  fs.writeFileSync(dir+'outline.json',JSON.stringify(data))
 }finally{await b.close()}
})().catch(e=>{console.error(e.message.slice(0,250));process.exitCode=1})
