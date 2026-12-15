export const catalog:Record<string,{name:string;help:string;art:string;unit:string}>={
 mole:{name:'두더지 톡톡',help:'고개를 내밀 때 톡! 빈 구멍은 −4점',art:'hamster',unit:'마리'},
 circle:{name:'완벽한 원',help:'크게 한 바퀴 그려 손을 떼세요. 가장 둥근 원이 기록돼요.',art:'siam',unit:'번'},
 signal:{name:'이륙 신호',help:'이륙! 신호에 맞춰 탭 또는 스페이스바를 누르세요.',art:'croc',unit:'회'},
 gate:{name:'게이트 러시',help:'탑승권의 게이트와 같은 번호를 찾으세요.',art:'beagle',unit:'건'},
 shop:{name:'기내 매점',help:'주문한 수량에 맞춰 총액을 고르세요.',art:'sheep',unit:'건'},
 tower:{name:'스카이 타워',help:'바로 아래층에 맞춰 탭 또는 스페이스바로 쌓으세요.',art:'giraffe',unit:'층'},
 blocks:{name:'블록 활주로',help:'← → 이동 · ↑ 회전 · ↓ 내리기 · 스페이스바로 착지',art:'leopard',unit:'줄'},
 draw:{name:'그림으로 맞히기',help:'차례로 제시어를 그리고 친구의 그림을 맞혀 보세요.',art:'girl',unit:'문제'},
 trio:{name:'랜덤 3종 챌린지',help:'서로 다른 세 게임, 한 판에 20초씩!',art:'boy',unit:'점'}
}
export const games=Object.keys(catalog).filter(k=>k!=='trio')
export const portrait=(key:string)=>'/models/atelier/'+(['boy','girl','sheep','croc','giraffe','snow','beagle','hamster','siam','leopard','gecko'].includes(key)?key:'boy')+'.webp'
export const format=(game:string,n:number)=>game==='circle'?(n/10).toFixed(1)+'%':n.toLocaleString()+'점'
export type Result={game:string;points:number;raw:number;hits:number;combo:number;word?:string;seconds?:number}
export type Player={id:string;name:string;avatar:string;me:boolean;host:boolean;online:boolean;ready:boolean;points:number;hits:number;artist:boolean;solved:boolean;results:Result[]}
export type Board={
 hits:number;misses:number;combo:number;bestCombo:number;raw:number;score:number;label:string;flash:number;flashAt:number
 holes:number[][];cell:number;caught:number;attempts:number[];lights:number[]
 options:string[];gate:string;city:string;qty:number[]
 guide:number[];trace:number[];metrics:number[]
 floors:number[];period:number;perfect:number;locked:number;offset:number
 kind:number;grid:number[];shape:number[];next:number[];x:number;y:number;ghost:number;restartAt:number
}
export type Ink={color:number;size:number;stroke:number;points:number[]}
export type Match={
 id:string;run:string;round:number;game:string;mode:string;group:boolean;phase:'lobby'|'play'|'between'|'done'
 start:number;end:number;order:string[];roster:Player[];board:Board;ack:number;paused?:string;forever:boolean
 choices?:string[];word?:string;chosen:boolean;drawTime:number;correct:number;played:number
 inkVersion:number;offset:number;ink:Ink[]
}
export type OpenRoom={id:string;game:string;host:string;count:number;running:boolean}
export type History={game:string;points:number;finished:number;shared:boolean}
export type Reply={now:number;match?:Match;rooms?:OpenRoom[];recent?:History[];best?:History[]}
export type Source={key:string;tab?:string}
export type Input={key:number;size?:number;stroke?:number;points?:number[];guess?:string}
