// VISUAL DEMO ONLY: No native file access, PDF editing, ZIP, upload, or email delivery.
// Read DOM_CONTRACT.md before porting. Replace timer-to-fly with confirmed provider acceptance.
(()=>{
 const root=document.getElementById('hodu-faithful'),q=s=>root.querySelector(s),stage=q('.hf-stage'),dog=q('.hf-character'),letter=q('.hf-letter'),plane=q('.hf-plane'),parcel=q('.hf-zip'),source=q('.ht-filebutton'),sign=q('.ht-check-sign'),samples=[...root.querySelectorAll('[data-sample]')];
 const masks=[q('.hf-mouth-mask'),q('.hf-bag-mask')];
 root.querySelectorAll('[data-original-copy]').forEach(im=>im.src=q('.hf-original').src);
 let phase='idle',choice='doc',serial=0,prior='choice',drag=null,blocked=false,orbit=null,hoverFrame=0,px=0,py=0;
 const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),ease=t=>t*t*(3-2*t),reduced=()=>matchMedia('(prefers-reduced-motion:reduce)').matches;
 const say=t=>{q('.hf-status').textContent=t;q('.ht-live').textContent=t};
 function screen(name){phase=name;root.dataset.phase=name;root.querySelectorAll('[data-screen]').forEach(x=>x.hidden=x.dataset.screen!==name);samples.forEach(b=>b.disabled=['busy','waiting'].includes(name))}
 function busy(t,d){q('.ht-busy-title').textContent=t;q('.ht-busy-desc').textContent=d;screen('busy')}
 function turn(x=0,y=0){
  px=x;py=y;dog.style.setProperty('--ry',(x*4).toFixed(2)+'deg');dog.style.setProperty('--rx',(-y*2).toFixed(2)+'deg');dog.style.setProperty('--hx',(x*3).toFixed(2)+'px');
  root.style.setProperty('--sky-x',(-x*3).toFixed(2)+'px');root.style.setProperty('--sky-y',(-y*2).toFixed(2)+'px');stage.style.setProperty('--sx',(-x*4).toFixed(2)+'px');
 }
 function react(roll=0,hop=0,scale=1){dog.style.setProperty('--rz',roll+'deg');dog.style.setProperty('--hy',hop+'px');dog.style.setProperty('--hs',scale)}
 function tween(ms,fn,id=serial){
  const duration=reduced()?Math.min(ms,60):ms;
  return new Promise(resolve=>{const start=performance.now();function tick(now){if(id!==serial){resolve(false);return}const t=clamp((now-start)/duration,0,1);fn(ease(t),t);if(t<1)requestAnimationFrame(tick);else resolve(true)}requestAnimationFrame(tick)});
 }
 function paper(x,y,rotation=9,scale=1){letter.style.left=x*100+'%';letter.style.top=y*100+'%';letter.style.transform='translate(-50%,0) rotate('+rotation+'deg) scale('+scale+')'}
 function syncSign(){q('.ht-hand').hidden=!sign.checked;q('.ht-empty').hidden=sign.checked;q('[data-action="copy"]').textContent=sign.checked?'서명한 사본 보내기':'작성한 사본 보내기'}
 function reset(){
  serial++;letter.hidden=true;parcel.hidden=true;plane.hidden=true;masks.forEach(x=>x.style.visibility='hidden');
  turn();react();sign.checked=false;syncSign();screen('idle');source.disabled=false;source.style.transform='';stage.classList.remove('hf-near');
  const d={doc:['스터디 신청서.pdf','PDF'],bundle:['공부자료 3개','ZIP'],large:['발표 영상.mp4','MP4']}[choice];source.dataset.mode=choice;q('.ht-filename').textContent=d[0];q('.ht-ext').textContent=d[1];
  samples.forEach(b=>{b.setAttribute('aria-pressed',String(b.dataset.sample===choice));b.disabled=false});say('호두가 기다리고 있어요.');
 }
 const point=e=>{const r=dog.getBoundingClientRect();return{x:clamp((e.clientX-r.left)/r.width,-.15,1.15),y:clamp((e.clientY-r.top)/r.height,.08,.88)}};
 function inside(x,y){const r=stage.getBoundingClientRect();return x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom}
 async function accept(from={x:.06,y:.52}){
  if(phase!=='idle')return;const id=++serial;source.disabled=true;stage.classList.remove('hf-near');turn();
  busy('호두가 받아 갈게요.','서류를 받아 우편 가방에 담아요.');say('호두에게 파일을 건넸어요.');
  letter.dataset.bundle=String(choice==='bundle');letter.hidden=false;letter.style.opacity='1';masks[0].style.visibility='visible';
  paper(from.x,from.y,-12,.9);
  await tween(620,u=>{paper(from.x+(.485-from.x)*u,from.y+(.392-from.y)*u-Math.sin(Math.PI*u)*.045,-12+21*u,.9+.1*u);react(-1.5*u,-3*u,1+.015*u)},id);if(id!==serial)return;
  await tween(380,u=>{react(-1.5+.7*u,-3+u,1.015);paper(.485,.392,9+3*Math.sin(u*Math.PI),1)},id);if(id!==serial)return;
  say('가방에 소중히 담을게요.');masks[0].style.visibility='hidden';
  await tween(700,u=>{paper(.485+(.646-.485)*u,.392+(.645-.392)*u-Math.sin(Math.PI*u)*.025,9-16*u,1-.13*u);react(-.8+2*u,-2+u,1.015-.01*u)},id);if(id!==serial)return;
  masks[1].style.visibility='visible';
  await tween(420,u=>{paper(.646,.645+.105*u,-7+9*u,.87-.12*u);if(u>.88)letter.style.opacity=String((1-u)/.12)},id);if(id!==serial)return;
  letter.hidden=true;masks.forEach(x=>x.style.visibility='hidden');
  if(choice==='bundle'){
   busy('자료를 ZIP으로 묶어요.','가방 안에서 하나의 꾸러미가 돼요.');say('ZIP 꾸러미를 준비하고 있어요.');parcel.hidden=false;parcel.style.opacity='1';
   await tween(330,u=>{parcel.style.top=(63-12*u)+'%';parcel.style.transform='translate(-50%,0) rotate('+(-6+6*u)+'deg) scale('+(.65+.35*u)+')'},id);if(id!==serial)return;
   await tween(600,u=>{q('.hf-zipper i').style.left=(u*92)+'%';react(Math.sin(u*Math.PI)*1.3,-Math.sin(u*Math.PI)*2,1)},id);if(id!==serial)return;
   masks[1].style.visibility='visible';
   await tween(400,u=>{parcel.style.top=(51+18*u)+'%';parcel.style.transform='translate(-50%,0) scale('+(1-.3*u)+')';parcel.style.opacity=String(1-u*u)},id);if(id!==serial)return;
   parcel.hidden=true;masks[1].style.visibility='hidden';
  }
  await tween(350,u=>react(1.2*(1-u),-(1-u),1),id);if(id!==serial)return;react();
  if(choice==='doc'){screen('choice');say('파일을 가방에 담았어요.')}
  else{const large=choice==='large';q('.ht-packed-title').textContent=large?'큰 영상은 링크로 보내요.':'자료를 ZIP으로 묶었어요.';q('.ht-packed-desc').textContent=large?'첨부 한도를 넘는 경우의 예시예요. 메일에 다운로드 링크를 담아요.':'자료 3개가 공부자료.zip 하나로 정리돼요.';q('.ht-packed-name').textContent=large?'발표 영상.mp4 · 다운로드 링크':'공부자료.zip · 파일 3개';q('[data-action="pack-send"]').textContent=large?'링크로 보내기':'ZIP으로 보내기';screen('packed');say(large?'다운로드 링크를 담을 준비가 됐어요.':'ZIP 꾸러미를 가방에 담았어요.')}
 }
 async function fly(id){
  busy('종이비행기가 출발해요.','호두의 가방에서 내 메일로.');say('종이비행기로 보내드릴게요.');turn();plane.hidden=false;plane.style.opacity='1';
  await tween(540,u=>{plane.style.left=(64-9*u)+'%';plane.style.top=(65-18*u)+'%';plane.style.transform='translate(-50%,0) rotate('+(-30-8*u)+'deg) scale('+(.25+.75*u)+')';plane.style.setProperty('--fold-left',(75*(1-u))+'deg');plane.style.setProperty('--fold-right',(-75*(1-u))+'deg');react(-1*u,-2*u,1)},id);if(id!==serial)return;
  await tween(1400,(u,t)=>{plane.style.left=(55-105*u)+'%';plane.style.top=(47-44*u-20*Math.sin(Math.PI*u))+'%';plane.style.transform='translate(-50%,0) rotate('+(-145+30*u)+'deg) rotateY('+(-15+35*u)+'deg) scale('+(1-.45*u)+')';plane.style.opacity=String(1-Math.max(0,(u-.75)/.25));react(-1+2*Math.sin(t*Math.PI),-2+2*u,1)},id);if(id!==serial)return;
  plane.hidden=true;react();screen('done');say('배달 체험 완료. 실제 메일은 발송하지 않았어요.');
 }
 function send(copy=false){
  if(['busy','waiting'].includes(phase))return;prior=phase;
  q('.ht-done-name').textContent=choice==='bundle'?'공부자료.zip':choice==='large'?'발표 영상.mp4 · 다운로드 링크':copy?(sign.checked?'스터디 신청서_서명본.pdf':'스터디 신청서_작성본.pdf'):'스터디 신청서.pdf';
  q('.ht-result').textContent=choice==='large'?'다운로드 링크를 메일에 담는 모습이에요.':choice==='bundle'?'자료를 한 첨부파일로 보내는 모습이에요.':'원본을 보존하고 선택한 파일을 보내는 모습이에요.';
  screen('waiting');say('5초 안에 전송을 취소할 수 있어요.');q('.ht-timer').textContent='5초';q('.ht-spinner span').style.transform='scaleX(1)';
  const id=++serial,start=performance.now();function tick(now){if(id!==serial)return;const left=Math.max(0,5000-(now-start));q('.ht-timer').textContent=Math.ceil(left/1000)+'초';q('.ht-spinner span').style.transform='scaleX('+left/5000+')';if(left>0)requestAnimationFrame(tick);else fly(id)}requestAnimationFrame(tick);
 }
 samples.forEach(b=>b.addEventListener('click',()=>{choice=b.dataset.sample;reset()}));sign.addEventListener('change',syncSign);
 q('.ht-info').addEventListener('click',e=>{const b=e.target.closest('[data-action]');if(!b)return;switch(b.dataset.action){case 'original':send();break;case 'copy':send(true);break;case 'pack-send':send();break;case 'fill':{const id=++serial;busy('신청서의 칸을 찾고 있어요.','표에서 이름, 소속, 본인 서명란을 확인해요.');setTimeout(()=>{if(id===serial){screen('fill');say('본인 서명란을 확인해 주세요.')}},reduced()?60:700);break}
 case 'hold':screen('held');break;
 case 'paw':if(phase!=='waiting'&&phase!=='busy'){reset();choice='doc';screen('paw');say('샘플 파일을 길게 눌러 주세요.')}break;
 case 'clock':if(phase!=='waiting'&&phase!=='busy'){reset();clockStart=Date.now();screen('clock');tickClock()}break;
 case 'clock-mode':workMode=!workMode;tickClock();break;case 'back':screen('choice');say('파일을 가방에 담았어요.');break;case 'cancel':serial++;screen(prior);say('전송을 취소했어요.');break;case 'reset':reset();break}});
 source.addEventListener('pointerdown',e=>{if(phase!=='idle'||e.button!==0)return;drag={x:e.clientX,y:e.clientY,id:e.pointerId,moved:false};blocked=false;source.setPointerCapture(e.pointerId)});
 source.addEventListener('pointermove',e=>{if(!drag||e.pointerId!==drag.id)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(Math.hypot(dx,dy)>6)drag.moved=true;if(drag.moved){source.style.transform='translate('+dx+'px,'+dy+'px) scale(.8)';source.style.zIndex=10;stage.classList.toggle('hf-near',inside(e.clientX,e.clientY))}});
 function release(e){if(!drag||e.pointerId!==drag.id)return;const moved=drag.moved;drag=null;source.style.transform='';stage.classList.remove('hf-near');if(!moved)return;blocked=true;if(e.type==='pointerup'&&inside(e.clientX,e.clientY))accept(point(e))}
 for(const key of ['pointerup','pointercancel','lostpointercapture'])source.addEventListener(key,release);
 source.addEventListener('click',e=>{if(blocked&&e.detail){blocked=false;return}accept()});
 stage.addEventListener('pointerdown',e=>{if(['busy','waiting'].includes(phase)||e.button!==0)return;orbit={id:e.pointerId,x:e.clientX,y:e.clientY};stage.setPointerCapture(e.pointerId)});
 stage.addEventListener('pointermove',e=>{if(['busy','waiting'].includes(phase)||reduced())return;const r=stage.getBoundingClientRect();let x=clamp((e.clientX-r.left)/r.width*2-1,-1,1),y=clamp((e.clientY-r.top)/r.height*2-1,-1,1);if(orbit){x=clamp((e.clientX-orbit.x)/100,-1,1);y=clamp((e.clientY-orbit.y)/100,-1,1)}if(hoverFrame)cancelAnimationFrame(hoverFrame);hoverFrame=requestAnimationFrame(()=>{turn(x,y);hoverFrame=0})});
 function settle(){orbit=null;if(['busy','waiting'].includes(phase))return;const x=px,y=py,id=serial;tween(350,u=>turn(x*(1-u),y*(1-u)),id)}
 ['pointerup','pointercancel','lostpointercapture','pointerleave'].forEach(k=>stage.addEventListener(k,settle));
 let clockStart=0,workMode=false,pawTimer,armed=false;
 function tickClock(){if(phase!=='clock')return;const sec=Math.floor((Date.now()-clockStart)/1000);q('.clock-read').textContent=workMode?'예상 근무 수익 '+(sec*4).toLocaleString()+'원 · 초당 4원 (샘플)':'집중 '+Math.floor(sec/60)+'분 '+sec%60+'초 · 목표 25분'}
 setInterval(()=>{if(!document.hidden)tickClock()},1000);
 const target=q('.paw-target'),paw=q('.demo-paw');
 target.onpointerdown=e=>{target.setPointerCapture(e.pointerId);armed=false;pawTimer=setTimeout(()=>{armed=true;paw.hidden=false;say('이제 놓으면 우편을 받아요.')},1000)};
 target.onpointerup=()=>{clearTimeout(pawTimer);paw.hidden=true;if(armed){armed=false;screen('choice');say('고양이 발이 받았어요. 보낼 파일을 확인하세요.')}};
 target.onpointercancel=()=>{clearTimeout(pawTimer);armed=false;paw.hidden=true};
 reset();
})();
