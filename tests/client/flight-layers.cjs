module.exports=async function(p,dir,title,root,viewport,name){
 const fs=require("fs");let html="";dir+="/";
 await p.waitForTimeout(850)
 await p.screenshot({path:dir+name+'.jpg',quality:90})
 let base=''
 if(viewport){
 const style=await p.addStyleTag({content:root+' *{visibility:hidden!important} '+viewport+','+viewport+' *{visibility:visible!important}'})
 await p.locator(viewport).first().screenshot({path:dir+name+'-scene.jpg',quality:92})
 await style.evaluate(e=>e.remove());base='data:image/jpeg;base64,'+fs.readFileSync(dir+name+'-scene.jpg').toString('base64')
 }
 html+='<h2>'+title+'</h2>'+await p.evaluate(({root,base})=>{
 const el=document.querySelector(root),r=el.getBoundingClientRect(),wrap=document.createElement('section')
 wrap.style.cssText='position:relative;overflow:hidden;background:#f8f6ef;width:'+r.width+'px;height:'+Math.min(r.height,1080)+'px;'
 function layer(e,parent,ox,oy){
 if(e.nodeType===1&&e.matches('canvas,video,img'))return;
 if(e.nodeType===3){
 if(!e.textContent.trim())return;
 let range=document.createRange(),rows=[],s=getComputedStyle(e.parentElement);
 for(let i=0;i<e.length;i++){range.setStart(e,i);range.setEnd(e,i+1);let r=range.getBoundingClientRect();if(!r.height)continue;let row=rows.at(-1);if(!row||Math.abs(row.y-r.y)>1){row={x:r.x,y:r.y,h:r.height,t:''};rows.push(row)}row.t+=e.textContent[i]}
 for(let row of rows){let t=document.createElement('span');t.textContent=row.t.replace(/\s+/g,' ');Object.assign(t.style,{position:'absolute',left:row.x-ox+'px',top:row.y-oy+'px',whiteSpace:'pre',fontFamily:'Malgun Gothic, sans-serif',fontSize:s.fontSize,fontWeight:s.fontWeight,letterSpacing:s.letterSpacing,lineHeight:row.h+'px',color:s.color});parent.append(t)}return}
 if(e.nodeType!==1)return;
 let s=getComputedStyle(e),r=e.getBoundingClientRect();if(s.display==='none'||s.visibility==='hidden'||!r.width||!r.height)return;
 let c=document.createElement('div'),leaf=false;
 if(e.matches('canvas,img')){let cv=e;if(e.matches('img')){cv=document.createElement('canvas');cv.width=e.naturalWidth;cv.height=e.naturalHeight;cv.getContext('2d').drawImage(e,0,0)}
 c=document.createElement('img');c.src=cv.toDataURL();leaf=true}
 if(e.matches('svg')){c=e.cloneNode(true);leaf=true}
 if(e.matches('select')){c.textContent=e.selectedOptions[0].textContent+' ﹀';c.style.textAlign='center';c.style.lineHeight=r.height+'px';c.style.fontSize=s.fontSize;leaf=true}
 for(let k of ['background','border','borderRadius','boxShadow','opacity','color','zIndex','objectFit','overflow','borderBottom','borderTop','backdropFilter'])c.style[k]=s[k];
 Object.assign(c.style,{boxSizing:'border-box',position:'absolute',left:r.x-ox+'px',top:r.y-oy+'px',width:r.width+'px',height:r.height+'px',margin:'0'});
 parent.append(c);
 if(!leaf)for(let child of e.childNodes)layer(child,c,r.x+parseFloat(s.borderLeftWidth),r.y+parseFloat(s.borderTopWidth));
}

 if(base){let im=document.createElement('img');im.src=base;im.style.cssText='position:absolute;inset:0;width:100%;height:100%;object-fit:cover';wrap.append(im)}
 for(const child of el.children){if(child.matches('.model-frame')){for(const hud of child.children)if(!hud.matches('.boarding-canvas'))layer(hud,wrap,r.x,r.y)}
 else if(!child.matches('.viewport'))layer(child,wrap,r.x,r.y)}
 return wrap.outerHTML
 },{root,base})
 fs.writeFileSync(dir+name+'-layers.html',html)
}
