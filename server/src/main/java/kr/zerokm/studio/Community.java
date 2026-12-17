package kr.zerokm.studio;

import static kr.zerokm.studio.Store.*;

import java.security.Principal;
import java.util.*;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1")
class Community {
  final Store s;
  final Accounts accounts;

  Community(Store s, Accounts accounts) {
    this.s = s;
    this.accounts = accounts;
  }

  static final String PROFILE =
      "SELECT m.id,m.nickname,m.bio,m.avatar,m.share_state AS shareState,(SELECT COUNT(*) FROM"
          + " follow_edge WHERE following=m.id) AS followerCount,(SELECT COUNT(*) FROM follow_edge"
          + " WHERE follower=m.id) AS followingCount,COALESCE((SELECT share_follows FROM"
          + " profile_preferences WHERE user_id=m.id),TRUE) AS shareFollows,CASE WHEN"
          + " m.share_state=TRUE THEN (SELECT state FROM focus_session WHERE active_user=m.id AND"
          + " started_ms>UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))*1000-86400000) ELSE NULL END AS"
          + " studyState FROM member m ";

  @GetMapping("/members/{id}")
  Object profile(@PathVariable String id, Principal viewer) {
    return publicFields(s.require(PROFILE + "WHERE m.id=?", id), viewer);
  }

  static boolean visible(Object value) {
    return Boolean.TRUE.equals(value) || value instanceof Number n && n.intValue() != 0;
  }

  static Map<String, Object> publicFields(Map<String, Object> profile, Principal viewer) {
    boolean show = visible(profile.get("shareFollows"));
    profile.put("shareFollows", show);
    if (!show && (viewer == null || !viewer.getName().equals(profile.get("id")))) {
      profile.remove("followerCount");
      profile.remove("followingCount");
    }
    return profile;
  }

  @PatchMapping("/me/profile")
  @org.springframework.transaction.annotation.Transactional
  Object edit(Principal p, @RequestBody Map<String, Object> b) {
    var m = s.require(PROFILE + "WHERE m.id=?", p.getName());
    String name = b.containsKey("nickname") ? Accounts.nickname(b) : (String) m.get("nickname");
    String bio = (String) b.getOrDefault("bio", m.get("bio"));
    String avatar = b.containsKey("avatar") ? str(b, "avatar", 30) : (String) m.get("avatar");
    if (bio == null
        || bio.length() > 200
        || !Set.of("sand", "sage", "ink", "clay").contains(avatar))
      throw new Fault(422, "VALIDATION_FAILED");
    Object share = b.getOrDefault("shareState", m.get("shareState"));
    if (!(share instanceof Boolean)) throw new Fault(422, "VALIDATION_FAILED");
    if (b.containsKey("shareFollows")) {
      if (!(b.get("shareFollows") instanceof Boolean)) throw new Fault(422, "VALIDATION_FAILED");
      s.db.update(
          "INSERT INTO profile_preferences VALUES(?,?) ON DUPLICATE KEY UPDATE"
              + " share_follows=VALUES(share_follows)",
          p.getName(),
          b.get("shareFollows"));
    }
    s.db.update(
        "UPDATE member SET nickname=?,bio=?,avatar=?,share_state=? WHERE id=?",
        name,
        bio,
        avatar,
        share,
        p.getName());
    return accounts.me(p);
  }

  @PutMapping("/members/{id}/follow")
  Object follow(Principal p, @PathVariable String id) {
    if (id.equals(p.getName())) throw new Fault(422, "SELF_FOLLOW");
    profile(id, p);
    s.db.update("INSERT IGNORE INTO follow_edge VALUES(?,?)", p.getName(), id);
    return profile(id, p);
  }

  @DeleteMapping("/members/{id}/follow")
  Object unfollow(Principal p, @PathVariable String id) {
    s.db.update("DELETE FROM follow_edge WHERE follower=? AND following=?", p.getName(), id);
    return profile(id, p);
  }

  @GetMapping("/members/{id}/{relation:following|followers}")
  Object relations(
      @PathVariable String id,
      @PathVariable String relation,
      @RequestParam(defaultValue = "0") int page,
      Principal viewer) {
    var owner = s.require(PROFILE + "WHERE m.id=?", id);
    if (!visible(owner.get("shareFollows")) && (viewer == null || !viewer.getName().equals(id)))
      throw new Fault(403, "PRIVATE_FOLLOW_LIST");
    boolean out = relation.equals("following");
    return s
        .rows(
            PROFILE
                + "JOIN follow_edge f ON m.id="
                + (out ? "f.following" : "f.follower")
                + " WHERE "
                + (out ? "f.follower" : "f.following")
                + "=? ORDER BY m.nickname LIMIT 40 OFFSET ?",
            id,
            Math.max(0L, page) * 40)
        .stream()
        .map(v -> publicFields(v, viewer))
        .toList();
  }

  static final String POSTS =
      "SELECT p.id,p.user_id AS userId,m.nickname,p.category,p.title,p.body,p.created_at AS"
          + " createdAt FROM post p JOIN member m ON m.id=p.user_id ";
  static final String COMMENTS =
      "SELECT c.id,c.user_id AS userId,c.post_id AS postId,m.nickname,c.body,c.created_at AS"
          + " createdAt,COALESCE(o.outfit->>'$.kind',m.avatar) AS avatar FROM comment_entry c JOIN member m ON m.id=c.user_id LEFT JOIN atlas_outfit o ON o.user_id=m.id ";
  static final String REVIEWS =
      "SELECT r.id,r.user_id AS userId,r.space_id AS"
          + " spaceId,m.nickname,r.rating,r.body,r.created_at AS createdAt FROM review r JOIN"
          + " member m ON m.id=r.user_id ";

  static final String FEED="""
      SELECT p.id,p.user_id AS userId,m.nickname,p.category,p.title,p.body,p.created_at AS createdAt,
        COALESCE(o.outfit->>'$.kind',m.avatar) AS avatar, a.post_id IS NOT NULL AS image,CAST(a.facts AS CHAR) AS facts,
        (SELECT COUNT(*) FROM comment_entry c WHERE c.post_id=p.id) AS replies,
        (SELECT COUNT(*) FROM post_heart h WHERE h.post_id=p.id) AS hearts,
        EXISTS(SELECT 1 FROM post_heart h WHERE h.post_id=p.id AND h.user_id=?) AS liked
      FROM post p JOIN member m ON m.id=p.user_id LEFT JOIN atlas_outfit o ON o.user_id=m.id
      LEFT JOIN post_art a ON a.post_id=p.id
      """;
  @GetMapping("/posts")
  Object posts(Principal p,@RequestParam(defaultValue="") String q,@RequestParam(defaultValue="") String category,
      @RequestParam(defaultValue="false") boolean popular,@RequestParam(defaultValue="0") int page) {
    String pattern="%"+q+"%";
    return s.rows(FEED+" WHERE (p.title LIKE ? OR p.body LIKE ? OR m.nickname LIKE ?) AND"
        +" (?='' OR p.category=? OR (?='STORIES' AND p.category<>'STUDY_PROOF')) ORDER BY "
        +(popular?" (hearts*2+replies)/POW(1+GREATEST(0,TIMESTAMPDIFF(HOUR,p.created_at,NOW()))/24,1.3) DESC,":"")
        +"p.created_at DESC,p.id LIMIT 30 OFFSET ?",p==null?"":p.getName(),pattern,pattern,pattern,category,category,category,Math.max(0L,page)*30);
  }

  @GetMapping("/posts/{id}")
  Object detail(Principal p,@PathVariable String id) {
    return s.require(FEED+"WHERE p.id=?",p==null?"":p.getName(),id);
  }

  Object post(String id){return s.require(POSTS+"WHERE p.id=?",id);}

  @GetMapping(value="/posts/{id}/art",produces="image/jpeg")
  byte[] image(@PathVariable String id){return (byte[])s.require("SELECT jpeg FROM post_art WHERE post_id=?",id).get("jpeg");}

  @PostMapping("/posts/{id}/heart")
  Object heart(Principal p,@PathVariable String id,@RequestBody Map<String,Object> b){
    String uid=p.getName();
    return s.tx.execute(tx->{
      var row=s.require("SELECT user_id FROM post WHERE id=? FOR UPDATE",id);
      if(Boolean.TRUE.equals(b.get("liked"))){
        if(s.db.update("INSERT IGNORE INTO post_heart VALUES(?,?,?)",id,uid,System.currentTimeMillis())>0)
          Inbox.send(s,(String)row.get("user_id"),uid,"LIKE",id,"","like:"+id+uid);
      } else s.db.update("DELETE FROM post_heart WHERE post_id=? AND user_id=?",id,uid);
      return detail(p,id);
    });
  }

  @PostMapping("/community/flags")
  Object flag(Principal p,@RequestBody Map<String,Object> b){
    String target=str(b,"id",36);
    s.require("SELECT id FROM post WHERE id=? UNION SELECT id FROM comment_entry WHERE id=? UNION SELECT id FROM community_listing WHERE id=?",target,target,target);
    s.db.update("INSERT IGNORE INTO community_flag VALUES(?,?,?,?)",target,p.getName(),str(b,"reason",300),System.currentTimeMillis());
    return obj("ok",true);
  }

  String category(Map<String, Object> b) {
    String c = str(b, "category", 30);
    if (!Set.of("FREE", "STUDY", "QUESTION", "STUDY_PROOF").contains(c))
      throw new Fault(422, "VALIDATION_FAILED");
    return c;
  }

  @PostMapping("/posts")
  Object createPost(Principal p,@RequestBody Map<String,Object> b,@RequestHeader(value="Idempotency-Key",required=false) String key) {
    return s.command(p.getName(),"post",key==null?s.id():key,b,()->{
      String id=s.id();
      s.db.update("INSERT INTO post(id,user_id,category,title,body) VALUES(?,?,?,?,?)",id,p.getName(),
          category(b),str(b,"title",160),str(b,"body",10000));
      if(b.containsKey("jpeg")){
        String encoded=str(b,"jpeg",2800000);
        if(!encoded.startsWith("data:image/jpeg;base64,"))throw new Fault(422,"INVALID_PHOTO");
        byte[] image;
        try{image=PassportPhotos.normalize(Base64.getDecoder().decode(encoded.substring(23)),false);}
        catch(IllegalArgumentException e){throw new Fault(422,"INVALID_PHOTO");}
        String facts=null;
        if(b.containsKey("page")){
          var page=(Map<?,?>)new Passport(s).get(p,str(b,"page",36));
          var safe=new LinkedHashMap<String,Object>();
          for(String field:List.of("spaceName","slug","origin","destination","airport","date","focusedSeconds"))
            safe.put(field,page.get(field));
          facts=s.encode(safe);
        }
        s.db.update("INSERT INTO post_art VALUES(?,?,?)",id,image,facts);
      }
      return s.require(POSTS+"WHERE p.id=?",id);
    });
  }

  void owner(String uid, Map<String, Object> row) {
    if (!uid.equals(row.get("userId"))) throw new Fault(403, "FORBIDDEN");
  }

  @PatchMapping("/posts/{id}")
  Object editPost(Principal p, @PathVariable String id, @RequestBody Map<String, Object> b) {
    var v = s.require(POSTS + "WHERE p.id=?", id);
    owner(p.getName(), v);
    v.putAll(b);
    s.db.update(
        "UPDATE post SET title=?,body=?,category=? WHERE id=? AND user_id=?",
        str(v, "title", 160),
        str(v, "body", 10000),
        category(v),
        id,
        p.getName());
    return post(id);
  }

  @DeleteMapping("/posts/{id}")
  Object deletePost(Principal p, @PathVariable String id) {
    owner(p.getName(), s.require(POSTS + "WHERE p.id=?", id));
    s.db.update("DELETE FROM post WHERE id=? AND user_id=?", id, p.getName());
    return Map.of("ok", true);
  }

  @GetMapping("/posts/{id}/comments")
  Object comments(@PathVariable String id) {
    post(id);
    return s.rows(COMMENTS + "WHERE c.post_id=? ORDER BY c.created_at,c.id", id);
  }

  @PostMapping("/posts/{id}/comments")
  Object addComment(Principal p,@PathVariable String id,@RequestBody Map<String,Object> b,
      @RequestHeader(value="Idempotency-Key",required=false) String key) {
    return s.command(p.getName(),"comment/"+id,key==null?s.id():key,b,()->{
      String cid=s.id();
      var row=s.require("SELECT user_id FROM post WHERE id=? FOR UPDATE",id);
      s.db.update("INSERT INTO comment_entry(id,user_id,post_id,body) VALUES(?,?,?,?)",cid,p.getName(),id,str(b,"body",3000));
      Inbox.send(s,(String)row.get("user_id"),p.getName(),"COMMENT",id,cid,"comment:"+cid);
      return s.require(COMMENTS+"WHERE c.id=?",cid);
    });
  }

  @PatchMapping("/comments/{id}")
  Object editComment(Principal p, @PathVariable String id, @RequestBody Map<String, Object> b) {
    owner(p.getName(), s.require(COMMENTS + "WHERE c.id=?", id));
    s.db.update(
        "UPDATE comment_entry SET body=? WHERE id=? AND user_id=?",
        str(b, "body", 3000),
        id,
        p.getName());
    return s.require(COMMENTS + "WHERE c.id=?", id);
  }

  @DeleteMapping("/comments/{id}")
  Object deleteComment(Principal p, @PathVariable String id) {
    owner(p.getName(), s.require(COMMENTS + "WHERE c.id=?", id));
    s.db.update("DELETE FROM comment_entry WHERE id=? AND user_id=?", id, p.getName());
    return Map.of("ok", true);
  }

  @GetMapping("/spaces/{id}/reviews")
  Object reviews(@PathVariable String id) {
    s.require(Catalog.SPACE + "WHERE sp.id=?", id);
    return s.rows(
        REVIEWS
            + "WHERE r.space_id=? AND NOT EXISTS(SELECT 1 FROM hidden_review h WHERE"
            + " h.review_id=r.id) ORDER BY r.created_at DESC",
        id);
  }

  String reviewText(Map<String, Object> b) {
    String text = str(b, "body", 2000);
    if (text.length() < 10) throw new Fault(422, "VALIDATION_FAILED");
    return text;
  }

  long rating(Map<String, Object> b) {
    long n = number(b, "rating");
    if (n < 1 || n > 5) throw new Fault(422, "VALIDATION_FAILED");
    return n;
  }

  @PostMapping("/spaces/{id}/reviews")
  Object review(Principal p, @PathVariable String id, @RequestBody Map<String, Object> b) {
    s.require(Catalog.SPACE + "WHERE sp.id=?", id);
    if (s.first("SELECT user_id FROM visit WHERE user_id=? AND space_id=?", p.getName(), id)
        == null) throw new Fault(403, "VISIT_REQUIRED");
    String rid = s.id();
    s.db.update(
        "INSERT INTO review(id,user_id,space_id,rating,body) VALUES(?,?,?,?,?)",
        rid,
        p.getName(),
        id,
        rating(b),
        reviewText(b));
    return s.require(REVIEWS + "WHERE r.id=?", rid);
  }

  @PatchMapping("/reviews/{id}")
  Object editReview(Principal p, @PathVariable String id, @RequestBody Map<String, Object> b) {
    var r = s.require(REVIEWS + "WHERE r.id=?", id);
    owner(p.getName(), r);
    r.putAll(b);
    s.db.update(
        "UPDATE review SET rating=?,body=? WHERE id=? AND user_id=?",
        rating(r),
        reviewText(r),
        id,
        p.getName());
    return s.require(REVIEWS + "WHERE r.id=?", id);
  }

  @DeleteMapping("/reviews/{id}")
  Object deleteReview(Principal p, @PathVariable String id) {
    owner(p.getName(), s.require(REVIEWS + "WHERE r.id=?", id));
    s.db.update("DELETE FROM review WHERE id=? AND user_id=?", id, p.getName());
    return Map.of("ok", true);
  }

  @GetMapping("/me/favorites")
  Object favorites(Principal p) {
    return s.rows(
        "SELECT target_type AS type,target_type AS targetType,target_id AS targetId FROM favorite"
            + " WHERE user_id=? ORDER BY target_type,target_id",
        p.getName());
  }

  @PostMapping("/me/favorites")
  Object star(Principal p, @RequestBody Map<String, Object> b) {
    String type = str(b, b.containsKey("targetType") ? "targetType" : "type", 16),
        id = str(b, "targetId", 36);
    if (!List.of("SPACE", "DESTINATION").contains(type)) throw new Fault(422, "VALIDATION_FAILED");
    if (type.equals("DESTINATION")) s.require("SELECT id FROM destination WHERE id=?", id);
    else s.require(Catalog.SPACE + "WHERE sp.id=?", id);
    s.db.update("INSERT IGNORE INTO favorite VALUES(?,?,?)", p.getName(), type, id);
    return Map.of("type", type, "targetId", id);
  }

  @DeleteMapping("/me/favorites/{type}/{id}")
  Object unstar(Principal p, @PathVariable String type, @PathVariable String id) {
    s.db.update(
        "DELETE FROM favorite WHERE user_id=? AND target_type=? AND target_id=?",
        p.getName(),
        type,
        id);
    return Map.of("ok", true);
  }

  static final String PLANS =
      "SELECT id,user_id AS userId,title,goal_minutes AS goalMinutes,CAST(d.plan_date AS CHAR) AS"
          + " planDate,COALESCE(d.description,'') AS description FROM study_plan p LEFT JOIN"
          + " plan_details d ON d.plan_id=p.id ";

  long goal(Map<String, Object> b) {
    long n = number(b, "goalMinutes");
    if (n < 1 || n > 1440) throw new Fault(422, "VALIDATION_FAILED");
    return n;
  }

  @GetMapping("/me/plans")
  Object plans(Principal p) {
    return s.rows(PLANS + "WHERE user_id=? ORDER BY id", p.getName()).stream()
        .map(v -> plan(p, (String) v.get("id")))
        .toList();
  }

  @GetMapping("/me/plans/{id}")
  Object plan(Principal p, @PathVariable String id) {
    var v = s.require(PLANS + "WHERE id=? AND user_id=?", id, p.getName());
    long seconds =
        s.db.queryForObject(
            "SELECT"
                + " COALESCE(SUM(GREATEST(0,COALESCE(i.end_ms,LEAST(?,f.started_ms+86400000))-i.start_ms)),0)"
                + " DIV 1000 FROM focus_context x JOIN focus_session f ON f.id=x.session_id JOIN"
                + " focus_interval i ON i.session_id=f.id WHERE x.plan_id=? AND f.user_id=?",
            Long.class,
            System.currentTimeMillis(),
            id,
            p.getName());
    v.put("focusedSeconds", seconds);
    v.put(
        "items",
        s.rows(
            "SELECT i.id,i.title,i.done,COALESCE(o.sort_order,0) AS sortOrder FROM plan_item i LEFT"
                + " JOIN item_order o ON o.item_id=i.id WHERE i.plan_id=? ORDER BY sortOrder,i.id",
            id));
    return v;
  }

  @PostMapping("/me/plans")
  @org.springframework.transaction.annotation.Transactional
  Object addPlan(Principal p, @RequestBody Map<String, Object> b) {
    String id = s.id();
    s.db.update(
        "INSERT INTO study_plan VALUES(?,?,?,?)", id, p.getName(), str(b, "title", 160), goal(b));
    savePlanDetails(id, b);
    return plan(p, id);
  }

  private void savePlanDetails(String id, Map<String, Object> b) {
    java.time.LocalDate date = null;
    if (b.get("planDate") != null)
      try {
        date = java.time.LocalDate.parse(b.get("planDate").toString());
      } catch (java.time.DateTimeException e) {
        throw new Fault(422, "VALIDATION_FAILED");
      }
    Object description = b.getOrDefault("description", "");
    if (!(description instanceof String d) || d.length() > 1000)
      throw new Fault(422, "VALIDATION_FAILED");
    s.db.update(
        "INSERT INTO plan_details VALUES(?,?,?) ON DUPLICATE KEY UPDATE"
            + " plan_date=VALUES(plan_date),description=VALUES(description)",
        id,
        date,
        d);
  }

  @PatchMapping("/me/plans/{id}")
  @org.springframework.transaction.annotation.Transactional
  Object editPlan(Principal p, @PathVariable String id, @RequestBody Map<String, Object> b) {
    var v = s.require(PLANS + "WHERE id=? AND user_id=?", id, p.getName());
    v.putAll(b);
    savePlanDetails(id, v);
    s.db.update(
        "UPDATE study_plan SET title=?,goal_minutes=? WHERE id=? AND user_id=?",
        str(v, "title", 160),
        goal(v),
        id,
        p.getName());
    return plan(p, id);
  }

  @DeleteMapping("/me/plans/{id}")
  Object deletePlan(Principal p, @PathVariable String id) {
    s.require(PLANS + "WHERE id=? AND user_id=?", id, p.getName());
    s.db.update("DELETE FROM study_plan WHERE id=? AND user_id=?", id, p.getName());
    return Map.of("ok", true);
  }

  @PostMapping("/me/plans/{id}/items")
  @org.springframework.transaction.annotation.Transactional
  Map<String,Object> addItem(Principal p, @PathVariable String id, @RequestBody Map<String, Object> b) {
    s.require("SELECT id FROM study_plan WHERE id=? AND user_id=? FOR UPDATE", id, p.getName());
    String item = s.id();
    s.db.update(
        "INSERT INTO plan_item(id,plan_id,title) VALUES(?,?,?)", item, id, str(b, "title", 160));
    int position =
        s.db.queryForObject(
            "SELECT COALESCE(MAX(o.sort_order),0)+1 FROM plan_item i JOIN item_order o ON"
                + " o.item_id=i.id WHERE i.plan_id=?",
            Integer.class,
            id);
    s.db.update("INSERT INTO item_order VALUES(?,?)", item, position);
    if (b.containsKey("scheduled")) Diary.schedule(s,item,b.get("scheduled"));
    return Map.of("id", item, "title", str(b, "title", 160), "done", false, "sortOrder", position);
  }

  Map<String, Object> item(String uid, String id) {
    return s.require(
        "SELECT i.id,i.title,i.done,i.plan_id AS planId FROM plan_item i JOIN study_plan p ON"
            + " p.id=i.plan_id WHERE i.id=? AND p.user_id=?",
        id,
        uid);
  }

  @PatchMapping("/me/plan-items/{id}")
  @org.springframework.transaction.annotation.Transactional
  Object editItem(Principal p, @PathVariable String id, @RequestBody Map<String, Object> b) {
    String uid = p.getName();
    s.require("SELECT id FROM member WHERE id=? FOR UPDATE",uid);
    var v = item(uid, id);
    if (b.containsKey("scheduled")) Diary.schedule(s,id,b.get("scheduled"));
    if (b.containsKey("done")) {
      if (!(b.get("done") instanceof Boolean done)) throw new Fault(422, "VALIDATION_FAILED");
      if (b.get("sessionId") != null) Diary.link(s,uid,str(b,"sessionId",36),id);
      if (!done.equals(v.get("done"))) {
        Diary.completion(s,id,done,b);
        s.db.update("UPDATE plan_item SET done=? WHERE id=?",done,id);
      }
    }
    if (b.containsKey("title"))
      s.db.update("UPDATE plan_item SET title=? WHERE id=?",str(b,"title",160),id);
    return item(p.getName(), id);
  }

  @DeleteMapping("/me/plan-items/{id}")
  Object deleteItem(Principal p, @PathVariable String id) {
    item(p.getName(), id);
    s.db.update("DELETE FROM plan_item WHERE id=?", id);
    return Map.of("ok", true);
  }
}
