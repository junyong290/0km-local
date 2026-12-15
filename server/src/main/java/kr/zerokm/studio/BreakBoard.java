package kr.zerokm.studio;

import static kr.zerokm.studio.Store.*;
import java.util.*;

// A board is private to one participant. Only the round seed and clock are shared.
final class BreakBoard {
  static final List<String> GAMES=List.of("mole","circle","signal","gate","shop","tower","blocks");
  static final int[] PAR={1600,1000,400,180,100,260,500};
  final String game;
  final boolean timed;
  final Random random;
  final Map<String,Object> ui=new LinkedHashMap<>();
  int raw, hits, misses, combo, bestCombo, locked, stamp, feedback;
  boolean over;

  BreakBoard(String game,long seed,boolean timed) {
    this.game=game;
    this.timed=timed;
    random=new Random(seed);
    switch(game){
      case "mole" -> holes();
      case "signal" -> {
        for(int i=0;i<4;i++) lights[i]=5000*i+1100+random.nextInt(2500);
        ui.put("lights",lights); ui.put("attempts",attempts);
      }
      case "gate","shop" -> question();
      case "blocks" -> { reset(); blocksView(); }
      case "tower" -> towerView();
    }
  }

  int score(){
    int par=PAR[GAMES.indexOf(game)];
    return Math.clamp(Math.round(1000.0*raw/par),0,1000);
  }
  void mark(String label,int time){
    ui.put("label",label); ui.put("flash",++feedback); ui.put("flashAt",time);
  }
  void hit(){ hits++; bestCombo=Math.max(bestCombo,++combo); }
  void miss(){ misses++; combo=0; }

  void input(Map<String,Object> e,int time){
    if(over||time<locked||time<stamp)return;
    stamp=time;
    int key=(int)Math.clamp(number(e,"key"),-1,99);
    switch(game){
      case "mole" -> mole(key,time,e);
      case "signal" -> signal(time);
      case "circle" -> circle(e,time);
      case "shop","gate" -> answer(key,time);
      case "tower" -> stack(time,e);
      case "blocks" -> move(key,time);
    }
  }

  // Each seeded leg guarantees a fixed number of suitcases, spaced by at
  // least one mole. Leave a short empty interval between appearances.
  final List<int[]> holes=new ArrayList<>();
  int caught=-1,traps;
  void holes(){
    int cell=random.nextInt(9),t=0;
    for(int[] leg:new int[][]{{6,1,1010},{9,2,865},{8,2,762}}){
      List<Integer> slots=new ArrayList<>();
      for(int i=1;i<leg[0]-leg[1]+1;i++)slots.add(i);
      Collections.shuffle(slots,random);
      var chosen=slots.subList(0,leg[1]);
      Collections.sort(chosen);
      int bags=0;
      for(int j=0;j<leg[0];j++){
        boolean bag=bags<chosen.size()&&j==chosen.get(bags)+bags;
        if(bag)bags++;
        cell=(cell+1+random.nextInt(8))%9;
        holes.add(new int[]{t,t+leg[2]-85,cell,bag?1:0});
        t+=leg[2];
      }
    }
    ui.put("holes",holes);ui.put("caught",-1);ui.put("traps",0);
  }
  void mole(int key,int t,Map<String,Object> e){
    if(key<0||key>=9)return;
    for(int i=0;i<holes.size();i++){
      int[] h=holes.get(i);
      if(t<h[0]||t>=h[1])continue;
      if(i==caught||e.containsKey("appearance")&&number(e,"appearance")!=i)return;
      ui.put("cell",key);
      if(h[2]!=key){
        miss();raw-=20;locked=t+175;mark("빈 자리 −20",t);return;
      }
      caught=i;ui.put("caught",i);
      if(h[3]==1){
        raw-=150;miss();ui.put("traps",++traps);mark("−150 · 콤보 종료",t);
      }else{
        raw+=100;hit();mark("+100",t);
      }
      return;
    }
  }

  final int[] lights=new int[4], attempts=new int[4];
  void signal(int t){
    int n=t/5000;
    if(n>=4||attempts[n]!=0)return;
    int delay=t-lights[n];
    if(delay<0){attempts[n]=-1;miss();mark("부정 출발",t);}
    else {
      attempts[n]=Math.max(1,delay);hit();mark(attempts[n]+" ms",t);
    }
    int total=0;
    for(int ms:attempts)total+=ms<0?-25:ms==0?0:Math.max(20,120-ms/10);
    raw=Math.max(0,total);
  }

  static final String[] CITY={"제주","도쿄","파리","시드니","홍콩","방콕","로마","다낭","오사카","런던"};
  static final int[] COST={3,1,2,5};
  int correct;
  void question(){
    List<String> options=new ArrayList<>();
    if(game.equals("gate")){
      int gate=random.nextInt(60);
      String dest=CITY[random.nextInt(CITY.length)];
      for(int i=0;i<6;i++){
        int n=(gate+i*11)%60;
        options.add("ABC".substring(n/20,n/20+1)+(10+n%20));
      }
      ui.put("city",dest); ui.put("gate",options.get(0));
    }else{
      int[] qty=new int[4];
      int start=random.nextInt(4),total=0;
      for(int j=0;j<Math.min(3,1+hits/3);j++){
        int k=(start+j)%4;
        qty[k]=1+(hits>=2?random.nextInt(2):0);
        total+=qty[k]*COST[k];
      }
      ui.put("qty",qty);
      options.add(String.valueOf(total));
      while(options.size()<4){
        String value=String.valueOf(Math.max(1,total+random.nextInt(9)-4));
        if(!options.contains(value))options.add(value);
      }
    }
    String winner=options.get(0);
    Collections.shuffle(options,random);
    correct=options.indexOf(winner); ui.put("options",options);
  }
  void answer(int key,int t){
    if(key<0||key>=(game.equals("gate")?6:4))return;
    if(correct==key){
      hit();locked=t+170;mark(game.equals("gate")?"탑승 완료":"포장 완료",t);
      question();
    }else{miss();locked=t+410;mark("다시 확인",t);}
    raw=(int)Math.round(10.0*hits*hits/(hits+misses));
  }

  static double[] points(Object input,int max){
    if(!(input instanceof List<?> p)||p.size()<2||p.size()>max*2||p.size()%2!=0)throw new Fault(422,"BAD_PATH");
    double[] a=new double[p.size()];
    for(int i=0;i<a.length;i++){
      if(!(p.get(i) instanceof Number v)||!Double.isFinite(v.doubleValue())||v.doubleValue()<0||v.doubleValue()>1000)
        throw new Fault(422,"BAD_PATH");
      a[i]=v.doubleValue();
    }
    return a;
  }

  // Weight each edge by length so dwelling on one point cannot inflate the score.
  void circle(Map<String,Object> e,int t){
    double[] p=points(e.get("points"),640);
    int n=p.length;
    double minX=1000,minY=1000,maxX=0,maxY=0;
    for(int i=0;i<n;i+=2){
      minX=Math.min(minX,p[i]);maxX=Math.max(maxX,p[i]);
      minY=Math.min(minY,p[i+1]);maxY=Math.max(maxY,p[i+1]);
    }
    double x=(minX+maxX)/2,y=(minY+maxY)/2,r=(maxX-minX+maxY-minY)/4;
    double len=0,var=0,angle=0,travel=0,biggest=0;
    for(int i=2;i<n;i+=2){
      double a=p[i-2]-x,b=p[i-1]-y,c=p[i]-x,d=p[i+1]-y;
      double edge=Math.hypot(a-c,b-d);
      double turn=Math.atan2(a*d-b*c,a*c+b*d);
      angle+=turn;travel+=Math.abs(turn);len+=edge;biggest=Math.max(biggest,edge);
      var+=edge*Math.pow(Math.hypot(c,d)-r,2);
    }
    double cover=Math.abs(angle)/(2*Math.PI);
    double gap=Math.hypot(p[0]-p[n-2],p[1]-p[n-1])/Math.max(1,r);
    double dev=Math.sqrt(var/Math.max(1,len))/Math.max(1,r);
    boolean valid=n>=30&&r>=100&&cover>=.81&&cover<=1.15&&travel<2.65*Math.PI&&len<8.3*r&&biggest<.65*r;
    int value=valid?(int)Math.round(1000*Math.max(0,1-2.1*dev-.23*gap-.5*Math.abs(1-cover))):0;
    ui.put("trace",p);ui.put("guide",new double[]{x,y,r});
    ui.put("metrics",new long[]{Math.round(100*dev),Math.round(100*gap),Math.round(100*cover)});
    if(valid){hit();raw=Math.max(raw,value);}else miss();
    mark(valid?value/10.0+"%":"크게 한 바퀴 그려 보세요",t);locked=t+180;
  }

  // Positions and widths are in foundation units. The head of the visible
  // stack can move, but neither the old floors nor the hit areas are rescaled.
  final List<Double> floors=new ArrayList<>(List.of(0.0)), widths=new ArrayList<>(List.of(1.0));
  int perfect;
  int level(){return 1+hits/3;}
  int period(){
    int step=level()-1;
    double speed=Math.min(1.95,1+.15*Math.min(3,step)+.08*Math.max(0,step-3));
    return (int)Math.round(1260/speed);
  }
  double width(){
    return switch(level()){
      case 1,2 -> 1;
      case 3 -> .92;
      default -> Math.max(.60,.85-.05*(level()-4));
    };
  }
  double position(int t){
    return -.88*Math.cos(Math.PI*(t-locked)/period());
  }
  void towerView(){
    ui.putAll(obj("floors",List.copyOf(floors),"widths",List.copyOf(widths),"width",width(),
      "level",level(),"perfect",perfect,"locked",locked,"period",period()));
  }
  void stack(int t,Map<String,Object> e){
    // The server bounds both stamps to the same input window. Substituting a
    // later position after a dropped frame could turn a visible hit into a miss.
    long displayed=e.containsKey("frameAt")?number(e,"frameAt"):t;
    if(displayed<locked||displayed>t||t-displayed>BreakGames.GRACE)return;
    int frame=(int)displayed;
    double offset=position(frame),error=Math.abs(offset),top=widths.getLast(),w=width();
    double overlap=Math.min(top/2,offset+w/2)-Math.max(-top/2,offset-w/2);
    ui.put("offset",offset);ui.put("levelUp",false);
    locked=t+280;
    if(overlap<.60*Math.min(w,top)){
      miss();locked=t+395;mark("MISS",t);over=!timed;
    }else{
      boolean exact=error<=.03*w;
      if(exact){perfect++;hit();mark("PERFECT ×"+combo,t);}
      else{hits++;combo=0;mark("GOOD",t);}
      floors.add(floors.getLast()+(exact?0:offset));widths.add(w);
      if(floors.size()>16){floors.removeFirst();widths.removeFirst();}
      ui.put("levelUp",hits%3==0);
      raw+=10+(exact?5+Math.min(5,combo):0);
    }
    towerView();
  }

  // Indexed cells in a local 4×4 square. Rotation and wall kicks are tested
  // against the settled board before moving the piece.
  static final int[][] PIECES={{4,5,6,7},{1,2,5,6},{1,4,5,6},{1,2,4,5},{0,1,5,6},{0,4,5,6},{2,4,5,6}};
  final ArrayList<Integer> bag=new ArrayList<>();
  final int[][] grid=new int[20][10];
  int piece,kind,bx,by,fallAt,restartAt;
  int[] shape;
  int held=-1,holds;
  boolean holdUsed;
  void reset(){
    for(var row:grid)Arrays.fill(row,0);
    if(timed)for(int y=18;y<20;y++)for(int x=0;x<10;x++)
      if(x<3||x>6)grid[y][x]=1+(x+y)%7;
    // Sprint starts with a horizontal piece and a two-row runway.
    held=-1;holdUsed=false;piece=0;spawn(restartAt);
  }
  void spawn(int t){
    while(bag.size()<=piece+1){
      List<Integer> seven=new ArrayList<>(List.of(0,1,2,3,4,5,6));
      Collections.shuffle(seven,random);
      if(bag.isEmpty()&&timed)Collections.swap(seven,0,seven.indexOf(0));
      bag.addAll(seven);
    }
    place(bag.get(piece++),t);
  }
  void place(int type,int t){
    kind=type;shape=PIECES[kind];bx=3;by=0;
    fallAt=t+speed();
    if(!fits(shape,bx,by)){
      miss();mark("보드 가득 참",t);
      if(timed){
        restartAt=t+850;locked=restartAt;reset();
      }else over=true;
    }
  }
  void hold(int t){
    if(holdUsed)return;
    int previous=held;
    held=kind;holdUsed=true;holds++;
    mark(previous<0?"보관":"교환",t);
    if(previous<0)spawn(t);else place(previous,t);
  }
  int speed(){return Math.max(185,765-hits*12);}
  boolean fits(int[] cells,int x,int y){
    for(int i:cells){
      int col=x+i%4,row=y+i/4;
      if(col<0||col>=10||row<0||row>=20||grid[row][col]!=0)return false;
    }
    return true;
  }
  void settle(int t){
    for(int i:shape)grid[by+i/4][bx+i%4]=kind+1;
    int count=0;
    List<Integer> cleared=new ArrayList<>();
    for(int y=19;y>=0;y--){
      boolean full=true;
      for(int cell:grid[y])if(cell==0){full=false;break;}
      if(!full)continue;
      cleared.add(y-count);
      for(int k=y;k>0;k--)grid[k]=grid[k-1];
      grid[0]=new int[10];count++;y++;
    }
    if(count>0){
      ui.put("cleared",cleared);ui.put("clearedAt",t);
      hits+=count;bestCombo=Math.max(bestCombo,++combo);
      int bonus=100*count+25*(count-1)+25*Math.min(4,combo-1);
      raw+=bonus;mark(count+"줄 +"+bonus,t);
    }else combo=0;
    holdUsed=false;
    spawn(t);
  }
  void gravity(int t){
    while(!over&&fallAt<=t){
      if(fits(shape,bx,by+1)){by++;fallAt+=speed();}
      else settle(fallAt);
    }
  }
  void move(int key,int t){
    gravity(t);
    if(t<locked||over)return;
    locked=t+40;
    switch(key){
      case 0,1 -> {int dx=key==0?-1:1;if(fits(shape,bx+dx,by))bx+=dx;}
      case 2 -> {
        if(kind==1)return;
        int[] next=new int[4];
        for(int j=0;j<4;j++)next[j]=4*(shape[j]%4)+(kind==0?3:2)-shape[j]/4;
        for(int dy:new int[]{0,-1,-2})for(int dx:new int[]{0,-1,1,-2,2})
          if(fits(next,bx+dx,by+dy)){shape=next;bx+=dx;by+=dy;return;}
      }
      case 3 -> {if(fits(shape,bx,by+1))by++;else settle(t);}
      case 5 -> hold(t);
      case 4 -> {while(fits(shape,bx,by+1))by++;settle(t);locked=Math.max(t+135,locked);}
    }
  }
  void blocksView(){
    int ghost=by;
    while(fits(shape,bx,ghost+1))ghost++;
    int[] fixed=new int[200];
    for(int i=0;i<20;i++)System.arraycopy(grid[i],0,fixed,i*10,10);
    ui.put("grid",fixed);ui.put("shape",shape);ui.put("kind",kind+1);
    ui.put("x",bx);ui.put("y",by);ui.put("ghost",ghost);
    ui.putAll(obj("next",PIECES[bag.get(piece)],"nextKind",bag.get(piece)+1,
      "held",held<0?new int[0]:PIECES[held],"heldKind",held+1,"holdUsed",holdUsed,
      "holds",holds,"restartAt",restartAt));
  }
  Map<String,Object> snapshot(int t){
    if(game.equals("blocks")){gravity(t);blocksView();}
    var view=new LinkedHashMap<>(ui);
    if(game.equals("signal"))view.put("attempts",attempts.clone());
    view.putAll(obj("hits",hits,"misses",misses,"combo",combo,"bestCombo",bestCombo,"raw",raw,"score",score()));
    return view;
  }
}
