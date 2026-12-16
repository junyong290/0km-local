package kr.zerokm.studio;

import static kr.zerokm.studio.Store.*;

import java.awt.*;
import java.awt.geom.Path2D;
import java.awt.image.BufferedImage;
import java.io.*;
import java.net.URI;
import java.security.SecureRandom;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import javax.imageio.ImageIO;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.util.HtmlUtils;

/** Read-only entry point for recipients and link unfurlers. Joining requires
 * a separate authenticated POST under the flight lock in StudyFlights. */
@RestController
@RequestMapping("/api/v1/study-invites")
class StudyInvites {
  private static final String BASE="/api/v1/study-invites/";
  private static final SecureRandom RANDOM=new SecureRandom();
  private final Store s;
  private final String origin;

  // A short-lived tunnel overrides the permanent deployment setting only
  // while its local supervisor renews the lease. Never trust a request Host.
  String activeOrigin() {
    String runtime=System.getenv("ZKM_V5_RUNTIME");
    if(runtime==null)return origin;
    var file=java.nio.file.Path.of(runtime,"invite-origin.properties");
    if(!java.nio.file.Files.exists(file))return origin;
    try(var reader=java.nio.file.Files.newBufferedReader(file)){
      var props=new Properties();
      props.load(reader);
      long remaining=Long.parseLong(props.getProperty("expires","0"))-System.currentTimeMillis();
      if(remaining>0 && remaining<=30000)
        return publicOrigin(props.getProperty("ZKM_STUDY_PUBLIC_ORIGIN",""));
    }catch(IOException|IllegalArgumentException ignored){}
    return origin;
  }

  StudyInvites(Store s,@Value("${ZKM_STUDY_PUBLIC_ORIGIN:${VITE_STUDY_PUBLIC_ORIGIN:}}") String origin) {
    this.s=s;
    this.origin=publicOrigin(origin);
  }

  // No request Host or forwarded header can choose where recipients sign in.
  static String publicOrigin(String input) {
    try {
      URI u=URI.create(input.trim());
      String host=u.getHost()==null?"":u.getHost().toLowerCase(Locale.ROOT);
      if (!"https".equalsIgnoreCase(u.getScheme()) || u.getRawUserInfo()!=null ||
          !Set.of("","/").contains(u.getPath()) || u.getQuery()!=null || u.getFragment()!=null ||
          !host.matches("(?:[a-z0-9-]+\\.)+[a-z]{2,}") ||
          host.matches(".*\\.(local|lan|localhost|internal|test|invalid|example|home|arpa|onion)") ||
          u.getPort()>65535 || u.getPort()==0) return "";
      return "https://"+host+(u.getPort()>0 && u.getPort()!=443?":"+u.getPort():"");
    } catch (IllegalArgumentException ex) { return ""; }
  }

  static String random(int bytes) {
    byte[] b=new byte[bytes];
    RANDOM.nextBytes(b);
    return HexFormat.of().formatHex(b);
  }

  void create(String id) {
    s.db.update("INSERT INTO study_invite(flight_id,token,artwork) VALUES(?,?,?)",id,random(32),random(16));
    StudyNumbers.issue(s,id,null);
  }

  void check(String id,Object token) {
    if ((token==null || "".equals(token)) && StudyNumbers.granted(s,id)) return;
    if (!(token instanceof String t) || !t.matches("[a-f0-9]{64}") ||
        s.first("SELECT flight_id FROM study_invite WHERE flight_id=? AND token=?",id,t)==null)
      throw new Fault(410,"INVITE_INVALID");
  }

  void rotate(String id,Object previous) {
    check(id,previous);
    StudyNumbers.rotate(s,id);
    s.db.update("UPDATE study_invite SET token=?,artwork=? WHERE flight_id=?",random(32),random(16),id);
  }

  void refreshArtwork(String id) {
    s.db.update("UPDATE study_invite SET artwork=? WHERE flight_id=?",random(16),id);
  }

  void attach(Map<String,Object> room,String id) {
    if ("CANCELLED".equals(room.get("phase")) || "ARRIVED".equals(room.get("phase")) ||
        number(room,"serverMs")>number(room,"cutoff")) return;
    var invite=s.require("SELECT token,artwork FROM study_invite WHERE flight_id=?",id);
    var pass=s.first("SELECT digits FROM study_number WHERE flight_id=?",id);
    if(pass!=null)room.put("joinCode",pass.get("digits"));
    room.put("inviteToken",invite.get("token"));
    room.put("inviteImage",BASE+"art/"+invite.get("artwork")+".png");
    String origin=activeOrigin();
    if (!origin.isEmpty()) room.put("shareUrl",origin+BASE+invite.get("token"));
  }

  record Card(String id,String title,String from,String to,String destination,
              ZonedDateTime when,long minutes,String art,String state,long count,long capacity) {
    String date() {
      return DateTimeFormatter.ofPattern("uuuu.MM.dd HH:mm",Locale.ROOT).format(when)+" · "+when.getZone();
    }
    String description() {
      return from+" → "+destination+" "+to+" · "+date()+" · "+minutes+"분 · "+count+"/"+capacity+"명 · "+state;
    }
  }

  private Card card(String sql,String value) {
    var r=s.first("""
        SELECT f.id,f.name,f.zone,f.departure,f.arrival,f.phase,f.capacity,(SELECT COUNT(*) FROM study_passenger p WHERE p.flight_id=f.id) AS passengers,CAST(f.snapshot AS CHAR) AS facts,i.artwork
        FROM study_invite i JOIN study_flight f ON f.id=i.flight_id WHERE \s
        """+sql,value);
    if (r==null) return null;
    var route=s.decode((String)r.get("facts"));
    long now=System.currentTimeMillis(),start=number(r,"departure"),end=number(r,"arrival");
    String state="CANCELLED".equals(r.get("phase"))?"취소된 비행":
        now>=end?"종료된 비행":now>start+StudyFlights.GRACE?"출발 후 탑승 마감":
        now>=start?"비행 중 · 출발 5분까지 탑승 가능":"함께 탑승하기";
    return new Card((String)r.get("id"),(String)r.get("name"),(String)route.get("origin"),
        (String)route.get("arrivalAirport"),(String)route.get("name"),
        Instant.ofEpochMilli(start).atZone(ZoneId.of((String)r.get("zone"))),
        number(route,"durationMinutes"),(String)r.get("artwork"),state,number(r,"passengers"),number(r,"capacity"));
  }

  @GetMapping(value="/{token}",produces="text/html;charset=UTF-8")
  ResponseEntity<String> page(@PathVariable String token) {
    Card c=token.matches("[0-9a-f]{64}")?card("i.token=?",token):null;
    String nonce=random(16);
    var response=ResponseEntity.status(c==null?410:200).cacheControl(CacheControl.noStore())
        .header("X-Robots-Tag","noindex, nofollow").header("Referrer-Policy","no-referrer")
        .header("Content-Security-Policy","default-src 'none'; script-src 'nonce-"+nonce+"'; base-uri 'none'; frame-ancestors 'none'");
    if (c==null) return response.body("""
        <!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
        <title>0km · 사용할 수 없는 초대</title><h1>초대 주소를 확인해 주세요</h1>
        <p>주소가 잘못되었거나 방장이 새 링크를 발급했습니다. 기존 참가자는 내 탑승권에서 입장할 수 있어요.</p>
        <a href="/#/study-flights">내 탑승권</a></html>
        """);
    String origin=activeOrigin();
    response.header("X-Study-Room",UUID.fromString(c.id()).toString());
    String url="/#/study-flights/"+UUID.fromString(c.id())+"?invite="+token;
    return response.body("""
        <!doctype html><html lang="ko"><head><meta charset="utf-8">
        <meta name="viewport" content="width=device-width,initial-scale=1">
        <title>0km · %1$s</title><meta property="og:type" content="website">
        <meta property="og:site_name" content="0km Study Atlas">
        <meta property="og:title" content="0km · %1$s"><meta property="og:description" content="%2$s">
        <meta property="og:url" content="%3$s"><meta property="og:image" content="%4$s">
        <meta property="og:image:type" content="image/png">
        <meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
        <meta property="og:image:alt" content="0km 스터디 비행 초대 탑승권">
        </head><body><h1>%1$s</h1><p>%2$s</p><a href="%5$s">초대 확인하기</a>
        <script nonce="%6$s">location.replace('%5$s')</script></body></html>
        """.formatted(HtmlUtils.htmlEscape(c.title(),"UTF-8"),HtmlUtils.htmlEscape(c.description(),"UTF-8"),
            origin+BASE+token,origin+BASE+"art/"+c.art()+".png?p="+c.count(),url,nonce));
  }

  @GetMapping(value="/art/{key}.png",produces=MediaType.IMAGE_PNG_VALUE)
  ResponseEntity<byte[]> image(@PathVariable String key) throws IOException {
    Card c=key.matches("[a-f0-9]{32}")?card("i.artwork=?",key):null;
    if (c==null) return ResponseEntity.notFound().build();
    return ResponseEntity.ok().cacheControl(CacheControl.noCache()).body(render(c));
  }

  // The public card contains flight facts only. Never include a private ticket or invite token.
  static void label(Graphics2D g,String value,int x,int y,int width,int size,int weight) {
    g.setFont(new Font("Malgun Gothic",weight,size));
    if(g.getFont().canDisplayUpTo(value)>=0)g.setFont(new Font("Dialog",weight,size));
    var metrics=g.getFontMetrics();
    if(metrics.stringWidth(value)>width){
      while(!value.isEmpty() && metrics.stringWidth(value+"…")>width)
        value=value.substring(0,value.offsetByCodePoints(value.length(),-1));
      value+="…";
    }
    g.drawString(value,x,y);
  }

  static byte[] render(Card c) throws IOException {
    var img=new BufferedImage(1200,630,BufferedImage.TYPE_INT_RGB);
    var g=img.createGraphics();
    try {
      var teal=new Color(0x174844);
      var paper=new Color(0xfffaf0);
      var gold=new Color(0xb86a31);
      g.setRenderingHint(RenderingHints.KEY_ANTIALIASING,RenderingHints.VALUE_ANTIALIAS_ON);
      g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING,RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
      g.setPaint(new GradientPaint(0,0,new Color(0x173d40),1100,630,new Color(0x716053)));
      g.fillRect(0,0,1200,630);
      var ticket=new java.awt.geom.Area(new java.awt.geom.RoundRectangle2D.Double(52,48,1096,534,42,42));
      for(int y:new int[]{48,582})ticket.subtract(new java.awt.geom.Area(new java.awt.geom.Ellipse2D.Double(809,y-24,48,48)));
      g.clip(ticket);
      g.setColor(paper);g.fill(ticket);
      Shape ticketClip=g.getClip();
      g.clipRect(833,48,315,534);
      g.setPaint(new GradientPaint(0,48,new Color(0x54536e),0,442,new Color(0xffad69)));
      g.fillRect(833,48,315,534);
      g.setColor(new Color(0xffe7ac));g.fillOval(928,174,126,126);
      g.setColor(new Color(0x995a56));g.fillOval(900,351,410,210);
      g.setColor(new Color(0x654b51));g.fillOval(645,374,495,233);
      g.setColor(teal);g.fillRect(833,425,315,170);
      g.setClip(ticketClip);
      g.setStroke(new BasicStroke(3));g.drawOval(111,109,38,38);
      g.fillOval(126,124,9,9);g.fillOval(139,107,11,11);g.fillOval(110,135,11,11);
      g.setFont(new Font("Serif",Font.BOLD|Font.ITALIC,57));g.drawString("0km",164,147);
      g.setColor(gold);label(g,"S T U D Y    F L I G H T",503,139,290,21,Font.BOLD);
      g.setColor(teal);label(g,c.title(),108,232,665,39,Font.BOLD);
      g.setFont(new Font("SansSerif",Font.BOLD,112));
      g.drawString(c.from(),103,366);g.drawString(c.to(),775-g.getFontMetrics().stringWidth(c.to()),366);
      g.setColor(gold);g.setStroke(new BasicStroke(4));g.drawLine(383,327,491,327);
      g.drawLine(470,308,491,327);g.drawLine(470,346,491,327);
      g.setColor(new Color(0xd5cbb7));g.drawLine(111,411,773,411);
      for(int y=72;y<560;y+=16)g.drawLine(832,y,832,y+6);
      g.setColor(gold);label(g,"DEPARTURE",109,464,305,19,Font.BOLD);
      label(g,"DURATION",619,464,174,19,Font.BOLD);
      g.setColor(teal);label(g,c.date(),109,520,490,28,Font.BOLD);
      label(g,c.minutes()+"분",618,520,175,32,Font.BOLD);
      g.setColor(paper);label(g,"BOARDING PASS",890,127,240,24,Font.BOLD);
      label(g,"PASSENGERS",910,475,190,20,Font.BOLD);
      String seats=c.count()+" / "+c.capacity();
      g.setFont(new Font("SansSerif",Font.BOLD,46));
      g.drawString(seats,990-g.getFontMetrics().stringWidth(seats)/2,544);
      g.rotate(-0.32,990,285);
      g.setColor(teal);
      var plane=new Path2D.Double();
      plane.moveTo(1046,286);plane.lineTo(1001,286);plane.lineTo(961,224);plane.lineTo(944,224);
      plane.lineTo(965,286);plane.lineTo(932,286);plane.lineTo(918,265);plane.lineTo(905,265);
      plane.lineTo(916,298);plane.lineTo(905,331);plane.lineTo(918,331);plane.lineTo(932,310);
      plane.lineTo(965,310);plane.lineTo(944,372);plane.lineTo(961,372);plane.lineTo(1001,310);
      plane.lineTo(1046,310);plane.quadTo(1090,298,1046,286);plane.closePath();g.fill(plane);

    } finally { g.dispose(); }
    var out=new ByteArrayOutputStream();
    ImageIO.write(img,"png",out);
    return out.toByteArray();
  }
}
