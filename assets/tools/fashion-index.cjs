// Reference rows are left to right. Keep stable ids when adding new cuts.
const fs = require('node:fs')
const path = 'client/public/models/wardrobe.json'
const doc = JSON.parse(fs.readFileSync(path))
const styles = {G:'GORPCORE · 고프코어',O:'OLD MONEY · 클래식',S:'STREET · 스트리트',W:'WORKWEAR · 워크웨어',M:'MINIMAL · 미니멀',E:'SEASONAL · 시즌',P:'SPORTS · 스포츠'}
const labels = {
 tech:'테크 카고',balloon:'벌룬 팬츠',run:'러닝 쇼츠',zip:'지퍼 카고',gather:'레인 조거',work:'워크 팬츠',shortcargo:'카고 쇼츠',panel:'패널 팬츠',roll:'롤업 팬츠',slack:'슬랙스',pleat:'핀턱 슬랙스',cord:'코듀로이',cutoff:'컷오프 데님',cargo:'와이드 카고',wide:'와이드 데님',bermuda:'버뮤다',patch:'패치 팬츠',track:'트랙 쇼츠',draw:'스트링 쇼츠',stitch:'스티치 쇼츠',split:'앞트임 스커트',skirt:'A라인 스커트',wrap:'랩스커트'
}
const shoes={trail:'트레일',hike:'하이커',runner:'러너',rain:'레인부츠',sandal:'스트랩 샌들',mary:'메리제인',moc:'로퍼',brogue:'브로그',derby:'더비',boots:'첼시 부츠',skate:'스케이트',court:'코트 슈즈',work:'워크 부츠'}
const refs='162631 162638 162640 162650 162652 162701 162709 162715 162721 162729 162731 162736'.split(' ')
const rows=fs.readFileSync(__dirname+'/fashion.txt','utf8').trim().split(/\r?\n/)
const items={}, looks=[], keys=new Map()
function add(id,slot,label,style,dye,cut,fabric,accent,features){
 const key=[slot,cut,dye].join('/')
 if(slot!=='top'&&keys.has(key)){
    const item=items[keys.get(key)]
    if(!item.styles.includes(style))item.styles.push(style)
    return item.id
 }
 const name=slot==='top'?label:label+' '+id.slice(1)
 items[id]={id,slot,name,styles:[style],dye,cut,fabric,accent,features}
 keys.set(key,id)
 return id
}
for(const slot of ['top','bottom','foot']){
 for(const key of Object.keys(doc.slots[slot]))if(/^[TBF]\d{3}$/.test(key))delete doc.slots[slot][key]
}
for(const k of ['pants','shoes','color'])doc.slots[k].original='원단색'
doc.slots.kind.siam='마유'
rows.forEach((line,i)=>{
 const row=Math.floor(i/5),pos=i%5+1,id=String(row+1).padStart(2,'0')+pos
 const [head,t,b,f]=line.split('|'),style=head[0],name=head.slice(2)
 const [base,contrast,weave,...flags]=t.split(' '),[cut,pant]=b.split(' '),[last,shoe]=f.split(' ')
 const one=['bib','jumpsuit'].includes(cut)
 const top=add('T'+id,'top',name,style,base,flags[0],weave,contrast,flags)
 const bottom=one?'':add('B'+id,'bottom',labels[cut],style,pant,cut,({wide:'denim',cutoff:'denim',cord:'cord',tech:'nylon',run:'nylon',gather:'rain',track:'leather',patch:'denim',cargo:'canvas',work:'canvas'})[cut]||'wool','bc906a',[])
 const foot=add('F'+id,'foot',shoes[last],style,shoe,last,last==='rain'?'rain':'leather','f6e2c7',[])
 if(one)items[top].joined=cut
 looks.push({id,ref:refs[row],pos,style,name,top,bottom,foot})
})
if(rows.length!==60||Object.values(items).some(x=>!x.name||x.name.startsWith('undefined')))throw Error('Check sheet')
for(const item of Object.values(items))doc.slots[item.slot][item.id]=item.name
fs.writeFileSync(path,JSON.stringify(doc,null,2)+'\n')
fs.writeFileSync('client/src/fashion.json',JSON.stringify({styles,items,looks},null,1)+'\n')
console.log(looks.length, ...['top','bottom','foot'].map(k=>Object.values(items).filter(i=>i.slot===k).length))
