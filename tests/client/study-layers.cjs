// Export only visual geometry and safe text from the isolated synthetic review.
module.exports=async (page,selector,portrait)=>page.evaluate(({selector,portrait})=>{
 const el=(selector && document.querySelector(selector))||document.querySelector('.sf-companions')||document.querySelector('main')||document.querySelector('#app')
 const r=el.getBoundingClientRect(),root=document.createElement('section')
 root.style.cssText='position:relative;background:#f8f6ef;overflow:hidden;width:'+Math.max(380,r.width)+'px;height:'+Math.min(1550,Math.max(480,el.scrollHeight,r.height))+'px'
 function layer(e,parent,ox,oy){
 if(e.nodeType===1&&(e.matches('video,img,script,style') || (e.matches('canvas')&&!portrait)))return;
 if(e.nodeType===3){
 if(!e.textContent.trim())return;
 let range=document.createRange(),rows=[],s=getComputedStyle(e.parentElement);
 for(let i=0;i<e.length;i++){range.setStart(e,i);range.setEnd(e,i+1);let r=range.getBoundingClientRect();if(!r.height)continue;let row=rows.at(-1);if(!row||Math.abs(row.y-r.y)>1){row={x:r.x,y:r.y,h:r.height,t:''};rows.push(row)}row.t+=e.textContent[i]}
 for(let row of rows){let t=document.createElement('span');t.textContent=row.t.replace(/https?:\/\/\S+|[a-zA-Z0-9_-]{20,}|\S+@\S+/g,'…').replace(/\s+/g,' ');Object.assign(t.style,{position:'absolute',left:row.x-ox+'px',top:row.y-oy+'px',whiteSpace:'pre',fontFamily:'Malgun Gothic, sans-serif',fontSize:s.fontSize,fontWeight:s.fontWeight,letterSpacing:s.letterSpacing,lineHeight:row.h+'px',color:s.color});parent.append(t)}return}
 if(e.nodeType!==1)return;
 let s=getComputedStyle(e),r=e.getBoundingClientRect();if(s.display==='none'||s.visibility==='hidden'||!r.width||!r.height)return;
 let c=document.createElement('div'),leaf=false;
 if(e.matches('canvas,img')){let cv=e;if(e.matches('img')){cv=document.createElement('canvas');cv.width=e.naturalWidth;cv.height=e.naturalHeight;cv.getContext('2d').drawImage(e,0,0)}
 c=document.createElement('img');c.src=e.matches('canvas')&&portrait?portrait:cv.toDataURL();leaf=true}
 if(e.matches('svg')){c=e.cloneNode(true);leaf=true}
 if(e.matches('select')){c.textContent=e.selectedOptions[0].textContent+' ﹀';c.style.textAlign='center';c.style.lineHeight=r.height+'px';c.style.fontSize=s.fontSize;leaf=true}
 for(let k of ['background','border','borderRadius','boxShadow','opacity','color','zIndex','objectFit','overflow','borderBottom','borderTop','backdropFilter'])c.style[k]=s[k];
 Object.assign(c.style,{boxSizing:'border-box',position:'absolute',left:r.x-ox+'px',top:r.y-oy+'px',width:r.width+'px',height:r.height+'px',margin:'0'});
 if(e.matches('input')&&!e.closest('.sf-share')&&['datetime-local','number','text'].includes(e.type)){c.textContent=e.value}
 if(e.matches('input[type=checkbox]')){c.style.border='1px solid #666';c.style.borderRadius='3px';c.style.background='white';c.textContent=e.checked?'✓':''}
 parent.append(c);
 if(!leaf)for(let child of e.childNodes)layer(child,c,r.x+parseFloat(s.borderLeftWidth),r.y+parseFloat(s.borderTopWidth));
}

 layer(el,root,r.left,r.top)
 return root.outerHTML
},{selector,portrait})
