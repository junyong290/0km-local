// Tileable textiles in rest space. The colours are relative to the user's
// chosen dye. Normal maps are central differences of the same height field.
const fs=require('node:fs'), {deflateSync,crc32}=require('node:zlib')
const out='client/public/models/fashion/'
fs.mkdirSync(out,{recursive:true})
function png(name,w,rgb){
  function word(n){const b=Buffer.alloc(4);b.writeUInt32BE(n);return b}
  function chunk(type,data){
    const b=Buffer.concat([Buffer.from(type),data])
    return Buffer.concat([word(data.length),b,word(crc32(b))])
  }
  const scan=Buffer.alloc((w*3+1)*w)
  for(let y=0;y<w;y++)rgb.copy(scan,1+(w*3+1)*y,w*3*y,w*3*(y+1))
  fs.writeFileSync(out+name+'.png',Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),
    chunk('IHDR',Buffer.concat([word(w),word(w),Buffer.from([8,2,0,0,0])])),
    chunk('IDAT',deflateSync(scan)),chunk('IEND',Buffer.alloc(0))]))
}
const wave=x=>Math.sin(2*Math.PI*x),w=128
let seed=31311
function noise(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296-.5}
for(const kind of ['denim','knit','cord','fleece','leather','wool','nylon','mesh']){
 const h=new Float32Array(w*w),pixels=Buffer.alloc(w*w*3)
 for(let j=0;j<w;j++)for(let i=0;i<w;i++){
   const u=i/w,v=j/w,warp=wave(u*32)*wave(v*32)
   h[j*w+i]=({
    denim:.23*wave(24*(u-v))+.26*noise()+warp*.24,
    knit:.37*wave(16*v+.37*Math.abs(wave(6*u)))+.13*wave(12*u)+noise()*.19,
    cord:.84*wave(u*9)+.072*warp+noise()*.16,
    fleece:noise()*.64+.32*wave(7*u+wave(8*v))+.24*wave(v*11+wave(6*u)),
    leather:noise()*.24+.17*wave(7*u+.4*wave(4*v))+.13*wave(9*v-.3*wave(8*u)),
    wool:noise()*.42+.04*warp,nylon:noise()*.11+.09*warp,mesh:.43*wave(u*15)*wave(v*15)
   })[kind]
 }
 for(let j=0;j<w;j++)for(let i=0;i<w;i++){
    const sample=(x,y)=>h[(x+w)%w+(y+w)%w*w]
    const x=sample(i-1,j)-sample(i+1,j),y=sample(i,j+1)-sample(i,j-1)
    const n=127/Math.hypot(x,y,1)
    pixels.set([128+n*x,128+n*y,128+n],(j*w+i)*3)
 }
 png(kind,w,pixels)
}
