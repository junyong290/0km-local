package kr.zerokm.studio;

import static kr.zerokm.studio.Store.*;

import com.fasterxml.jackson.databind.*;
import java.nio.file.*;
import java.security.Principal;
import java.time.*;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.*;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.*;
import org.springframework.web.bind.annotation.*;

@Service
@Order(2)
class Journeys implements ApplicationRunner {
  final Store s;
  final Catalog catalog;
  final Focus focus;
  final Path routes, models;
  JsonNode geography;
  volatile Set<String> publishedIds = Set.of();
  @Value("${studio.match.minimum-minutes:15}") int matchMinimumMinutes;
  @Value("${studio.match.percent:10}") int matchPercent;
  volatile long departureMs, landingMs;

  Journeys(
      Store s,
      Catalog c,
      Focus f,
      @Value("${studio.routes:../data/routes.json}") String routes,
      @Value("${studio.models}") String models) {
    this.s = s;
    this.catalog = c;
    this.focus = f;
    this.routes = Path.of(routes);
    this.models = Path.of(models);
  }

  @Override
  public void run(ApplicationArguments args) throws Exception {
    var media = models.resolveSibling("media").resolve("manifest.json");
    if (Files.isRegularFile(media)) {
      var scenes = s.json.readTree(media.toFile()).path("scenes");
      departureMs = Math.max(0, scenes.path("departure").path("durationMs").asLong());
      landingMs = Math.max(0, scenes.path("landing").path("durationMs").asLong());
    }
    if (!Files.isRegularFile(routes)) return;
    var geoPath = routes.resolveSibling("route-geography.json");
    geography = Files.isRegularFile(geoPath) ? s.json.readTree(geoPath.toFile()).path("airports") : s.json.createObjectNode();
    var raw = s.json.readTree(routes.toFile());
    Map<String,List<LocalDate[]>> pairs = new HashMap<>();
    Set<String> reviewedIds = new HashSet<>();
    s.tx.executeWithoutResult(
        tx -> {
          for (JsonNode n : raw) {
            String origin = catalog.field(n, "origin"),
                city = catalog.field(n, "citySlug"),
                airport = catalog.field(n, "arrivalAirport"),
                flight = catalog.field(n, "flightNumber"),
                url = catalog.field(n, "sourceUrl");
            long seconds = n.path("representativeDurationSeconds").asLong();
            int duration = Math.toIntExact((seconds + 59) / 60);
            LocalDate from = LocalDate.parse(catalog.field(n, "validFrom")),
                until = LocalDate.parse(catalog.field(n, "validUntil"));
            String revision = digest(n.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8));
            boolean legacy = "AF267".equals(flight) && "CDG".equals(airport) && "에어프랑스 (AF) · TOPAS 항공사 광장".equals(n.path("sourcePublisher").asText());
            var start = verifiedLocal(n,"scheduledDepartureLocal","departureZone");
            var end = verifiedLocal(n,"scheduledArrivalLocal","arrivalZone");
            boolean domestic = "KR".equals(geography.path(airport).path("countryCode").asText());
            var intervals = pairs.computeIfAbsent(origin+"/"+airport, key -> new ArrayList<>());
            String days = n.path("operatingDays").asText();
            if (!(domestic ? "GMP" : "ICN").equals(origin)
                || !airport.matches("[A-Z]{3}")
                || airport.equals(origin)
                || city.equals("seoul")
                || seconds < 1
                || seconds > 86400
                || !url.startsWith("https://")
                || until.isBefore(from)
                || intervals.stream().anyMatch(v -> !until.isBefore(v[0]) && !from.isAfter(v[1]))
                || !("DAILY".equals(days) || (days.matches("[1-7]{1,7}") && days.contains(String.valueOf(start.getDayOfWeek().getValue()))))
                || !start.toLocalDate().equals(LocalDate.parse(n.path("representativeDate").asText()))
                || start.toLocalDate().isBefore(from) || start.toLocalDate().isAfter(until)
                || !validDuration(n, start, end, seconds)
                || (!legacy && (!n.path("nonstop").asBoolean() || n.path("codeshare").asBoolean(true)
                    || !flight.startsWith(n.path("operatingCarrier").asText("!"))))
                || !"Asia/Seoul".equals(n.path("departureZone").asText())
                || (!geography.isEmpty() && (!geography.has(origin) || !geography.has(airport)
                    || !geography.path(origin).path("timeZone").asText().equals(n.path("departureZone").asText())
                    || !geography.path(airport).path("timeZone").asText().equals(n.path("arrivalZone").asText())))) throw new IllegalArgumentException("Invalid verified route " + flight);
            intervals.add(new LocalDate[]{from,until});
            String did = catalog.stable("destination/" + airport),
                rid = catalog.stable("route/" + origin + "/" + airport + "/" + flight);
            reviewedIds.add(rid);
            s.db.update("INSERT INTO city(id,slug) VALUES(?,?) ON DUPLICATE KEY UPDATE slug=VALUES(slug)", catalog.stable("city/"+city),city);
            s.db.update(
                "INSERT INTO destination VALUES(?,?,?,?) ON DUPLICATE KEY UPDATE"
                    + " name=VALUES(name),city_id=VALUES(city_id)",
                did,
                airport,
                catalog.stable("city/" + city),
                catalog.field(n, "name"));
            s.db.update(
                "INSERT INTO route VALUES(?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE"
                    + " minutes=VALUES(minutes),source_url=VALUES(source_url),valid_from=VALUES(valid_from),valid_until=VALUES(valid_until),version=VALUES(version)",
                rid,
                did,
                origin,
                flight,
                duration,
                url,
                from,
                until,
                revision);
            s.db.update(
                "INSERT INTO route_evidence VALUES(?,?,?) ON DUPLICATE KEY UPDATE"
                    + " representative_seconds=VALUES(representative_seconds),metadata=VALUES(metadata)",
                rid,
                seconds,
                ((com.fasterxml.jackson.databind.node.ObjectNode) n.deepCopy())
                    .put("durationMethod",n.path("durationMethod").asText("SINGLE"))
                    .put("sampleCount",n.path("sampleCount").asInt(1))
                    .put("aggregation",n.path("aggregation").asText("scheduled arrival UTC minus departure UTC"))
                    .put("routeDurationMs", Math.multiplyExact(seconds, 1000L))
                    .toString());
            s.db.update("INSERT IGNORE INTO route_revision VALUES(?,?,?)",rid,revision,n.toString());
          }
        });
    publishedIds = Set.copyOf(reviewedIds);
  }

  static ZonedDateTime verifiedLocal(JsonNode n,String date,String zone) {
    var declared=OffsetDateTime.parse(n.path(date).asText());
    var local=declared.atZoneSameInstant(ZoneId.of(n.path(zone).asText()));
    if (!local.getOffset().equals(declared.getOffset())) throw new IllegalArgumentException("Schedule offset does not match IANA zone");
    return local;
  }

  static boolean validDuration(JsonNode n,ZonedDateTime start,ZonedDateTime end,long seconds) {
    if ("SINGLE".equals(n.path("durationMethod").asText("SINGLE")))
      return !n.has("samples") && n.path("sampleCount").asInt(1)==1 && Duration.between(start,end).getSeconds()==seconds;
    if (!"MEAN".equals(n.path("durationMethod").asText()) || n.path("aggregation").asText().isBlank()) return false;
    Set<String> flights=new HashSet<>();
    long total=0;
    boolean represented=false;
    for (var sample:n.path("samples")) {
      String flight=sample.path("flightNumber").asText();
      if (!flight.startsWith(n.path("operatingCarrier").asText("!")) || !flights.add(flight)) return false;
      var times=sample.deepCopy();
      if (!(times instanceof com.fasterxml.jackson.databind.node.ObjectNode row)) return false;
      row.put("departureZone",n.path("departureZone").asText()).put("arrivalZone",n.path("arrivalZone").asText());
      var a=verifiedLocal(row,"scheduledDepartureLocal","departureZone");
      var b=verifiedLocal(row,"scheduledArrivalLocal","arrivalZone");
      long duration=Duration.between(a,b).getSeconds();
      if(!a.toLocalDate().equals(start.toLocalDate()) || duration<=0 || duration>86400 || duration!=sample.path("seconds").asLong()) return false;
      total+=duration;
      represented |= flight.equals(n.path("flightNumber").asText()) && a.equals(start) && b.equals(end);
    }
    return represented && flights.size()>=2 && flights.size()==n.path("sampleCount").asInt()
        && Math.round(total/(double)flights.size())==seconds;
  }

  Map<String,Object> decorate(Map<String,Object> row) {
    var facts=s.decode((String)row.remove("routeMetadata"));
    facts.putAll(row);
    if(geography!=null && geography.has((String)facts.get("arrivalAirport"))) {
      var arrival=geography.path((String)facts.get("arrivalAirport"));
      facts.put("originAirportInfo", geography.path((String)facts.get("origin")));
      facts.put("arrivalAirportInfo", arrival);
      facts.put("countryCode",arrival.path("countryCode").asText());
      facts.put("countryName",arrival.path("countryName").asText());
    }
    // Preserve older single-service revision hashes and unconsumed drafts.
    facts.putIfAbsent("durationMethod","SINGLE");
    facts.putIfAbsent("sampleCount",1);
    facts.putIfAbsent("aggregation","scheduled arrival UTC minus departure UTC");
    facts.putIfAbsent("routePath",Map.of("kind","GREAT_CIRCLE"));
    facts.put("matchMinimumMinutes",Math.max(0,matchMinimumMinutes));
    facts.put("matchPercent",Math.max(0,matchPercent));
    return facts;
  }

  static final String ROUTE =
      "SELECT r.id,r.destination_id AS destinationId,r.origin,d.airport AS arrivalAirport,d.city_id"
          + " AS arrivalCityId,d.name,r.flight_number AS flightNumber,r.minutes AS"
          + " durationMinutes,ev.representative_seconds AS"
          + " representativeDurationSeconds,CAST(JSON_UNQUOTE(JSON_EXTRACT(ev.metadata,'$.routeDurationMs'))"
          + " AS UNSIGNED) AS routeDurationMs,r.source_url AS sourceUrl,r.valid_from AS"
          + " validFrom,r.valid_until AS validUntil,r.version AS routeVersion,CAST(ev.metadata AS CHAR) AS routeMetadata FROM route r JOIN"
          + " destination d ON d.id=r.destination_id JOIN route_evidence ev ON ev.route_id=r.id ";
  static final String VALID =
      "DATE(TIMESTAMPADD(HOUR,9,UTC_TIMESTAMP())) BETWEEN r.valid_from AND"
          + " r.valid_until";
  static final String DRAFT =
      "SELECT id,user_id AS userId,route_id AS routeId,route_version AS"
          + " routeVersion,version,seat_id AS confirmedSeatId,layout_version AS"
          + " layoutVersion,ticket_id AS ticketId,(SELECT issued_ms FROM ticket_issuance ti WHERE ti.ticket_id=trip_draft.ticket_id) AS ticketIssuedMs,expires_ms AS expiresMs,consumed,bound_mode AS"
          + " focusMode,bound_focus_id AS focusSessionId,bound_state AS"
          + " focusState,COALESCE(planned_target,25) AS targetMinutes, COALESCE(planned_break,0) AS"
          + " plannedBreakMinutes,preferred_space AS destinationSpaceId,start_zone AS"
          + " timezone,preview_seat AS previewSeatId,(SELECT r.destination_id FROM route r WHERE"
          + " r.id=trip_draft.route_id) AS destinationId,(SELECT dst.city_id FROM route r JOIN"
          + " destination dst ON dst.id=r.destination_id WHERE r.id=trip_draft.route_id) AS"
          + " arrivalCityId FROM trip_draft LEFT JOIN ticket_focus ON bound_ticket_id=ticket_id"
          + " LEFT JOIN draft_settings ON settings_draft_id=trip_draft.id ";
  static final String TRIP =
      "SELECT j.id,j.draft_id AS draftId,j.focus_id AS focusId,j.state,j.version,j.start_ms AS"
          + " startedMs,j.end_ms AS endsMs,d.seat_id AS seatId,d.layout_version AS layoutVersion,r.destination_id AS"
          + " destinationId,(j.end_ms-j.start_ms) AS routeDurationMs,preferred_space AS"
          + " destinationSpaceId, COALESCE(planned_target,25) AS"
          + " targetMinutes,COALESCE(planned_break,0) AS plannedBreakMinutes FROM journey j JOIN"
          + " trip_draft d ON d.id=j.draft_id JOIN route r ON r.id=d.route_id LEFT JOIN"
          + " draft_settings ON settings_draft_id=d.id ";

  Map<String, Object> trip(String uid, String id) {
    var row = s.require(TRIP + "WHERE j.id=? AND j.user_id=?", id, uid);
    long now = System.currentTimeMillis(),
        start = ((Number) row.get("startedMs")).longValue(),
        end = ((Number) row.get("endsMs")).longValue();
    if ("ACTIVE".equals(row.get("state")) && end <= now) {
      s.db.update(
          "UPDATE journey SET state='ARRIVED',version=version+1 WHERE id=? AND state='ACTIVE'", id);
      row = s.require(TRIP + "WHERE j.id=? AND j.user_id=?", id, uid);
    }
    setClock(row, now, start, end);
    var party = s.first("SELECT f.id AS partyId,f.name AS partyName FROM study_passenger p JOIN study_flight f ON f.id=p.flight_id WHERE p.journey_id=?", id);
    if (party != null) row.putAll(party);
    if ("LEFT".equals(row.get("state"))) {
      var receipt=s.require("SELECT flight_id AS partyId,left_ms AS leftMs,focused_ms AS focusedMs,CAST(outfit AS CHAR) AS savedLook FROM journey_exit WHERE journey_id=? AND user_id=?",id,uid);
      var look=(String)receipt.remove("savedLook");
      if(look!=null)row.put("exitOutfit",s.decode(look));
      row.putAll(receipt);
    }
    var recorded=s.first("SELECT CAST(metadata AS CHAR) AS metadata FROM journey_route_snapshot WHERE journey_id=?",id);
    if(recorded!=null) row.put("routeSnapshot",s.decode((String)recorded.get("metadata")));
    else {
      var legacy=s.first("SELECT d.route_id AS id,d.route_version AS routeVersion,CAST(v.metadata AS CHAR) AS routeMetadata FROM trip_draft d JOIN route_revision v ON v.route_id=d.route_id AND v.revision=d.route_version WHERE d.id=?",row.get("draftId"));
      if(legacy!=null) {
        var snapshot=decorate(legacy);
        snapshot.put("routeDurationMs",end-start);
        row.put("routeSnapshot",snapshot);
      }
    }
    return row;
  }

  private void setClock(Map<String, Object> row, long now, long start, long end) {
    row.put("phase", "ACTIVE".equals(row.get("state"))
        ? (now - start < departureMs ? "DEPARTURE" : end - now <= landingMs ? "LANDING" : "CRUISE")
        : row.get("state"));
    row.put("serverNow", Instant.ofEpochMilli(now).toString());
  }

  Map<String, Object> active(String uid) {
    var a = s.first("SELECT id FROM journey WHERE active_user=?", uid);
    if (a == null) return null;
    var j = trip(uid, (String) a.get("id"));
    return "ACTIVE".equals(j.get("state")) ? j : null;
  }

  Map<String, Object> currentDraft(String uid) {
    return s.first(
        DRAFT
            + "WHERE user_id=? AND consumed=FALSE AND expires_ms>? ORDER BY expires_ms DESC LIMIT"
            + " 1",
        uid,
        System.currentTimeMillis());
  }

  Map<String, Object> draft(String uid, String id) {
    return s.require(DRAFT + "WHERE id=? AND user_id=?", id, uid);
  }

  void available(Map<String, Object> d, Map<String, Object> b) {
    if (Boolean.TRUE.equals(d.get("consumed"))) throw new Fault(409, "TICKET_REVOKED");
    if (((Number) d.get("expiresMs")).longValue() <= System.currentTimeMillis())
      throw new Fault(410, "DRAFT_EXPIRED");
    if (number(b, b.containsKey("draftVersion") ? "draftVersion" : "expectedVersion")
        != ((Number) d.get("version")).longValue()) throw new Fault(409, "VERSION_CONFLICT");
  }

  Map<String, Object> route(String id, String version) {
    var r = s.first(ROUTE + "WHERE r.id=? AND " + VALID, id);
    if (r == null || !publishedIds.contains(id) || !r.get("routeVersion").equals(version))
      throw new Fault(409, "ROUTE_UNAVAILABLE");
    return decorate(r);
  }

  Map<String, Object> create(String uid, Map<String, Object> b) {
    if (s.first("SELECT id FROM membership WHERE user_id=?", uid) != null)
      throw new Fault(409, "ROOM_LEAVE_REQUIRED");
    if (active(uid) != null) throw new Fault(409, "ACTIVE_JOURNEY_EXISTS");
    var r = route(str(b, "routeId", 36), str(b, "routeVersion", 64));
    if (b.containsKey("destinationId")
        && !Objects.equals(b.get("destinationId"), r.get("destinationId")))
      throw new Fault(422, "DESTINATION_MISMATCH");
    String id = s.id();
    s.db.update(
        "UPDATE trip_draft SET expires_ms=0,ticket_id=NULL WHERE user_id=? AND consumed=FALSE",
        uid);
    s.db.update(
        "INSERT INTO trip_draft(id,user_id,route_id,route_version,expires_ms) VALUES(?,?,?,?,?)",
        id,
        uid,
        r.get("id"),
        r.get("routeVersion"),
        System.currentTimeMillis() + 86_400_000L);
    saveSettings(id, r.get("arrivalCityId"), b);
    return draft(uid, id);
  }

  void saveSettings(String id, Object cityId, Map<String, Object> values) {
    int target = minuteSetting(values, "targetMinutes", 25, 1);
    int pause = minuteSetting(values, "plannedBreakMinutes", 0, 0);
    String pref =
        values.get("destinationSpaceId") == null ? null : str(values, "destinationSpaceId", 36);
    if (pref != null) {
      var space = s.first(Catalog.SPACE + " WHERE sp.id=? AND sp.city_id=?", pref, cityId);
      if (space == null || !Boolean.TRUE.equals(catalog.enrich(space).get("ready")))
        throw new Fault(422, "INVALID_DESTINATION_SPACE");
    }
    String zone = values.get("timezone") == null ? null : str(values, "timezone", 80);
    if (zone != null)
      try {
        ZoneId.of(zone);
      } catch (DateTimeException e) {
        throw new Fault(422, "VALIDATION_FAILED");
      }
    String preview = values.get("previewSeatId") == null ? null : str(values, "previewSeatId", 3);
    if (preview != null && !preview.matches("(0[1-9]|1[0-2])[A-F]"))
      throw new Fault(422, "INVALID_SEAT");
    s.db.update(
        "INSERT INTO draft_settings VALUES(?,?,?,?,?,?) ON DUPLICATE KEY UPDATE"
            + " planned_target=VALUES(planned_target),planned_break=VALUES(planned_break),preferred_space=VALUES(preferred_space),start_zone=VALUES(start_zone),preview_seat=VALUES(preview_seat)",
        id,
        target,
        pause,
        pref,
        zone,
        preview);
  }

  int minuteSetting(Map<String, Object> values, String field, int fallback, int min) {
    if (!values.containsKey(field)) return fallback;
    long n = number(values, field);
    if (n < min || n > 1440) throw new Fault(422, "VALIDATION_FAILED");
    return (int) n;
  }

  Map<String, Object> updateDraft(String uid, String id, Map<String, Object> b) {
    var d = draft(uid, id);
    available(d, b);
    var values = new LinkedHashMap<>(d);
    for (String key :
        List.of(
            "targetMinutes",
            "plannedBreakMinutes",
            "destinationSpaceId",
            "timezone",
            "previewSeatId")) if (b.containsKey(key)) values.put(key, b.get(key));
    saveSettings(id, d.get("arrivalCityId"), values);
    s.db.update("UPDATE trip_draft SET ticket_id=NULL,version=version+1 WHERE id=?", id);
    return draft(uid, id);
  }

  void cabin(String version, String id) {
    if (!id.matches("(0[1-9]|1[0-2])[A-F]")) throw new Fault(422, "INVALID_SEAT");
    try {
      String asset = "6.0.0".equals(version) ? "aircraft-cabin-studio" : "aircraft-cabin";
      var n = s.json.readTree(models.resolve(asset + ".json").toFile());
      if (!version.equals(n.path("version").asText())
          || !Files.isRegularFile(models.resolve(asset + ".glb")))
        throw new Fault(409, "LAYOUT_CHANGED");
      boolean mapped = false;
      for (var seat : n.path("seats")) if (id.equals(seat.path("seatId").asText())) mapped = true;
      if (!mapped) throw new Fault(422, "INVALID_SEAT");
    } catch (java.io.IOException e) {
      throw new Fault(409, "ASSET_NOT_READY");
    }
  }

  Map<String, Object> select(String uid, String id, Map<String, Object> b) {
    var d = draft(uid, id);
    available(d, b);
    String seat = str(b, "confirmedSeatId", 3), ver = str(b, "layoutVersion", 60);
    cabin(ver, seat);
    s.db.update(
        "UPDATE trip_draft SET seat_id=?,layout_version=?,ticket_id=NULL,version=version+1 WHERE"
            + " id=?",
        seat,
        ver,
        id);
    return draft(uid, id);
  }

  Map<String, Object> ticket(String uid, String id, Map<String, Object> b) {
    var d = draft(uid, id);
    available(d, b);
    if (d.get("confirmedSeatId") == null) throw new Fault(422, "INVALID_SEAT");
    var active = focus.active(uid);
    String mode = active == null ? "START_NEW" : "CONTINUE_CURRENT";
    Object focusId = active == null ? null : active.get("id");
    checkFocusSelection(b, mode, focusId, active);
    String ticketId = s.id();
    s.db.update("INSERT INTO ticket_issuance VALUES(?,?)",ticketId,System.currentTimeMillis());
    s.db.update(
        "INSERT INTO ticket_focus VALUES(?,?,?,?)",
        ticketId,
        mode,
        focusId,
        active == null ? null : active.get("state"));
    s.db.update("UPDATE trip_draft SET ticket_id=?,version=version+1 WHERE id=?", ticketId, id);
    return draft(uid, id);
  }

  void checkFocusSelection(
      Map<String, Object> b, String boundMode, Object boundFocusId, Map<String, Object> active) {
    if (b.containsKey("focusMode")
        && !Set.of("START_NEW", "CONTINUE_CURRENT").contains(str(b, "focusMode", 24)))
      throw new Fault(422, "VALIDATION_FAILED");
    if (active != null && "START_NEW".equals(b.getOrDefault("focusMode", boundMode)))
      throw new Fault(409, "ACTIVE_FOCUS_EXISTS", active);
    if ((b.containsKey("focusMode") && !Objects.equals(boundMode, b.get("focusMode")))
        || (b.containsKey("focusSessionId")
            && !Objects.equals(boundFocusId, b.get("focusSessionId"))))
      throw new Fault(409, "VERSION_CONFLICT", active);
    if ("CONTINUE_CURRENT".equals(boundMode)
        && (active == null || !Objects.equals(boundFocusId, active.get("id"))))
      throw new Fault(409, "VERSION_CONFLICT", active);
  }

  Map<String, Object> board(String uid, String id, Map<String, Object> b) {
    var d = draft(uid, id);
    var existing = s.first("SELECT id FROM journey WHERE draft_id=? AND user_id=?", id, uid);
    if (existing != null) return trip(uid, (String) existing.get("id"));
    available(d, b);
    if (s.first("SELECT id FROM membership WHERE user_id=?", uid) != null)
      throw new Fault(409, "ROOM_LEAVE_REQUIRED");
    if (active(uid) != null) throw new Fault(409, "ACTIVE_JOURNEY_EXISTS");
    if (d.get("ticketId") == null || !d.get("ticketId").equals(b.get("ticketId")))
      throw new Fault(409, "TICKET_REVOKED");
    cabin((String) d.get("layoutVersion"), (String) d.get("confirmedSeatId"));
    var r = route((String) d.get("routeId"), (String) d.get("routeVersion"));
    var f = focus.active(uid);
    checkFocusSelection(b, (String) d.get("focusMode"), d.get("focusSessionId"), f);
    String focusId;
    if (f == null) {
      var settings = new LinkedHashMap<>(b);
      settings.put("targetMinutes", d.get("targetMinutes"));
      settings.put(
          "timezone",
          d.get("timezone") != null ? d.get("timezone") : b.getOrDefault("timezone", "Asia/Seoul"));
      focusId = focus.insertAfterActiveCheck(uid, settings);
    } else focusId = (String) f.get("id");
    String jid = s.id();
    long now = System.currentTimeMillis(),
        end = Math.addExact(now, ((Number) r.get("routeDurationMs")).longValue());
    s.db.update(
        "INSERT INTO journey(id,draft_id,user_id,focus_id,start_ms,end_ms,state)"
            + " VALUES(?,?,?,?,?,?,'ACTIVE')",
        jid,
        id,
        uid,
        focusId,
        now,
        end);
    s.db.update("INSERT INTO journey_route_snapshot VALUES(?,?)",jid,s.encode(r));
    s.db.update("UPDATE trip_draft SET consumed=TRUE,version=version+1 WHERE id=?", id);
    // This new solo journey cannot have a party or exit receipt. Keep the
    // canonical projection (including DB defaults), reuse the snapshot we
    // just persisted and retain the normal lookup for retries and old trips.
    var row = s.require(TRIP + "WHERE j.id=? AND j.user_id=?", jid, uid);
    setClock(row, System.currentTimeMillis(), now, end);
    row.put("routeSnapshot", r);
    return row;
  }
}

@RestController
@RequestMapping("/api/v1")
class TripApi {
  final Store s;
  final Journeys j;
  final Catalog catalog;

  final FlightExit exit;
  TripApi(Store s, Journeys j, Catalog c, FlightExit exit) {
    this.exit=exit;
    this.s = s;
    this.j = j;
    this.catalog = c;
  }

  @GetMapping("/routes")
  Object routes(@RequestParam(defaultValue = "") String origin) {
    return s.rows(Journeys.ROUTE + "WHERE " + Journeys.VALID + " AND (?='' OR r.origin=?) ORDER BY r.minutes,d.name,d.airport", origin, origin).stream()
        .filter(r -> j.publishedIds.contains(r.get("id"))).map(j::decorate).toList();
  }

  @GetMapping("/destinations")
  Object destinations() {
    return s.rows("SELECT id,name,airport,city_id AS arrivalCityId FROM destination ORDER BY name");
  }

  @GetMapping("/destinations/{id}")
  Object destination(@PathVariable String id) {
    return s.require(
        "SELECT id,name,airport,city_id AS arrivalCityId FROM destination WHERE id=?", id);
  }

  @GetMapping("/destinations/{id}/spaces")
  Object landing(@PathVariable String id) {
    var d = s.require("SELECT city_id FROM destination WHERE id=?", id);
    return s.rows(Catalog.SPACE + "WHERE sp.city_id=?", d.get("city_id")).stream()
        .map(catalog::enrich)
        .filter(x -> Boolean.TRUE.equals(x.get("ready")))
        .toList();
  }

  @GetMapping("/trip-drafts/{id}")
  Object draft(Principal p, @PathVariable String id) {
    return j.draft(p.getName(), id);
  }

  @GetMapping("/tickets/{id}")
  Object ticket(Principal p, @PathVariable String id) {
    return s.require(Journeys.DRAFT + "WHERE user_id=? AND ticket_id=?", p.getName(), id);
  }

  @PostMapping("/trip-drafts")
  Object create(
      Principal p,
      @RequestHeader("Idempotency-Key") String key,
      @RequestBody Map<String, Object> b) {
    return s.command(p.getName(), "draft", key, b, () -> j.create(p.getName(), b));
  }

  @PutMapping("/trip-drafts/{id}/seat")
  Object seat(
      Principal p,
      @PathVariable String id,
      @RequestHeader("Idempotency-Key") String key,
      @RequestBody Map<String, Object> b) {
    return s.command(p.getName(), "air-seat/" + id, key, b, () -> j.select(p.getName(), id, b));
  }

  @PatchMapping("/trip-drafts/{id}")
  Object update(
      Principal p,
      @PathVariable String id,
      @RequestHeader("Idempotency-Key") String key,
      @RequestBody Map<String, Object> b) {
    return s.command(
        p.getName(), "draft-edit/" + id, key, b, () -> j.updateDraft(p.getName(), id, b));
  }

  @PostMapping("/trip-drafts/{id}/ticket")
  Object issue(
      Principal p,
      @PathVariable String id,
      @RequestHeader("Idempotency-Key") String key,
      @RequestBody Map<String, Object> b) {
    return s.command(p.getName(), "ticket/" + id, key, b, () -> j.ticket(p.getName(), id, b));
  }

  @PostMapping("/trip-drafts/{id}/board-and-start")
  Object board(
      Principal p,
      jakarta.servlet.http.HttpServletResponse response,
      @PathVariable String id,
      @RequestHeader("Idempotency-Key") String key,
      @RequestBody Map<String, Object> b) {
    long start = System.nanoTime();
    var result = s.command(p.getName(), "board/" + id, key, b, () -> j.board(p.getName(), id, b));
    response.setHeader("Server-Timing", "boarding;dur=" + (System.nanoTime() - start) / 1_000_000.0);
    return result;
  }

  @GetMapping("/journeys/{id}")
  Object trip(Principal p, @PathVariable String id) {
    return j.trip(p.getName(), id);
  }

  @PostMapping("/journeys/{id}/cancel")
  Object cancel(
      Principal p,
      @PathVariable String id,
      @RequestHeader("Idempotency-Key") String key,
      @RequestBody Map<String, Object> b) {
    return s.command(
        p.getName(),
        "cancel/" + id,
        key,
        b,
        () -> {
          var t = j.trip(p.getName(), id);
          if (!"ACTIVE".equals(t.get("state"))
              || number(b, "expectedVersion") != ((Number) t.get("version")).longValue())
            throw new Fault(409, "VERSION_CONFLICT");
          if(t.get("partyId")!=null) return exit.exit(p,id);
          s.db.update("UPDATE journey SET state='CANCELLED',version=version+1 WHERE id=? AND state='ACTIVE'", id);
          return j.trip(p.getName(), id);
        });
  }
}
