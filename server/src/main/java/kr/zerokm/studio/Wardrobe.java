package kr.zerokm.studio;

import static kr.zerokm.studio.Store.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.security.Principal;
import java.util.*;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/me/wardrobe")
class Wardrobe {
  final Store s;
  final java.nio.file.Path models;
  final RoomSocket socket;

  Wardrobe(
      Store s,
      @org.springframework.beans.factory.annotation.Value("${studio.models}") String models,
      RoomSocket socket) {
    this.s = s;
    this.models = java.nio.file.Path.of(models);
    this.socket = socket;
  }

  @GetMapping
  Object get(Principal p) {
    return apply(p.getName(), Map.of());
  }

  @PutMapping
  Object save(Principal p, @RequestBody Map<String, Object> body) {
    Object result = apply(p.getName(), body);
    var room = s.first("SELECT room_id FROM membership WHERE user_id=?", p.getName());
    if (room != null && body.containsKey("outfit")) {
      String id = room.get("room_id").toString();
      socket.send(id, "OUTFIT_CHANGED", Map.of(), socket.version(id));
    }
    return result;
  }

  long total(String sql, String user) {
    return s.db.queryForObject(sql, Long.class, user);
  }

  Object apply(String user, Map<String, Object> body) {
    final JsonNode config;
    try {
      config = s.json.readTree(models.resolve("wardrobe.json").toFile());
    } catch (java.io.IOException e) {
      throw new Fault(503, "WARDROBE_UNAVAILABLE");
    }
    return s.tx.execute(
        tx -> {
          // Serialize purchases, unlocks and presets per member. Never trust a client balance.
          s.require("SELECT id FROM member WHERE id=? FOR UPDATE", user);
          long seconds =
              total(
                  "SELECT"
                      + " COALESCE(SUM(GREATEST(0,COALESCE(i.end_ms,UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))*1000)-i.start_ms)),0)"
                      + " DIV 1000 FROM focus_interval i JOIN focus_session f ON f.id=i.session_id"
                      + " WHERE f.user_id=?",
                  user);
          long trips =
              total("SELECT COUNT(*) FROM journey WHERE user_id=? AND state='ARRIVED'", user);
          long paris =
              total(
                  "SELECT COUNT(*) FROM journey j JOIN trip_draft d ON d.id=j.draft_id JOIN route r"
                      + " ON r.id=d.route_id JOIN destination a ON a.id=r.destination_id JOIN city"
                      + " c ON c.id=a.city_id WHERE j.user_id=? AND j.state='ARRIVED' AND"
                      + " (c.slug='paris' OR a.airport IN ('CDG','ORY'))",
                  user);
          long louvre =
              total(
                  "SELECT COUNT(*) FROM visit v JOIN study_space sp ON sp.id=v.space_id WHERE"
                      + " v.user_id=? AND sp.slug='louvre-secret-study'",
                  user);
          var metrics =
              Map.of("hours", seconds / 3600, "trips", trips, "paris", paris, "louvre", louvre);
          long points = seconds / 600 + trips * 20;
          Set<String> owned = new TreeSet<>();
          for (var row : s.rows("SELECT item,cost FROM atlas_owned WHERE user_id=?", user)) {
            owned.add(row.get("item").toString());
            points -= ((Number) row.get("cost")).longValue();
          }
          var rules = config.path("rules");
          for (var it = rules.fields(); it.hasNext(); ) {
            var entry = it.next();
            var rule = entry.getValue();
            if (rule.has("metric")
                && metrics.getOrDefault(rule.path("metric").asText(), -1L)
                    >= rule.path("min").asInt()
                && owned.add(entry.getKey()))
              s.db.update("INSERT INTO atlas_owned VALUES(?,?,0)", user, entry.getKey());
          }
          if (body.containsKey("buy")) {
            String item = str(body, "buy", 32);
            int price = rules.path(item).path("price").asInt(-1);
            if (price < 1) throw new Fault(422, "NOT_FOR_SALE");
            if (owned.add(item)) {
              if (points < price) throw new Fault(409, "INSUFFICIENT_POINTS");
              s.db.update("INSERT INTO atlas_owned VALUES(?,?,?)", user, item, price);
              points -= price;
            }
          }
          var row = s.first("SELECT outfit,presets FROM atlas_outfit WHERE user_id=?", user);
          var outfit =
              row == null
                  ? s.decode(config.path("defaults").toString())
                  : s.decode(row.get("outfit").toString());
          Map<String, Object> presets =
              row == null ? new LinkedHashMap<>() : s.decode(row.get("presets").toString());
          // Return new fields for pre-2.0 records without writing over purchased looks.
          for (String key : List.of("bottom", "foot")) {
            if (config.path("defaults").has(key))
              outfit.putIfAbsent(key,config.path("defaults").path(key).asText());
          }
          if (body.containsKey("outfit")) {
            if (!(body.get("outfit") instanceof Map<?, ?> requested)
                || requested.size() != config.path("slots").size())
              throw new Fault(422, "INVALID_OUTFIT");
            outfit.clear();
            for (var it = config.path("slots").fields(); it.hasNext(); ) {
              var entry = it.next();
              var raw = requested.get(entry.getKey());
              if (!(raw instanceof String value) || !entry.getValue().has(value))
                throw new Fault(422, "INVALID_OUTFIT");
              if (rules.has(value) && !owned.contains(value)) throw new Fault(403, "ITEM_LOCKED");
              outfit.put(entry.getKey(), value);
            }
            var blocked = config.path("exclusions").path((String) outfit.get("kind"));
            for (var slot : outfit.entrySet()) {
              for (var conflict : blocked.path(slot.getKey())) {
                if (conflict.asText().equals(slot.getValue())) throw new Fault(422, "INCOMPATIBLE_OUTFIT");
              }
            }
            if (!"none".equals(outfit.get("hat")) && !"none".equals(outfit.get("audio")))
              throw new Fault(422, "INCOMPATIBLE_OUTFIT");
            if (body.containsKey("preset")) {
              String slot = str(body, "preset", 1);
              if (!Set.of("1", "2", "3").contains(slot)) throw new Fault(422, "INVALID_PRESET");
              presets.put(slot, outfit);
            }
            s.db.update(
                "INSERT INTO atlas_outfit VALUES(?,?,?) ON DUPLICATE KEY UPDATE outfit=?,presets=?",
                user,
                s.encode(outfit),
                s.encode(presets),
                s.encode(outfit),
                s.encode(presets));
          }
          return obj(
              "outfit", outfit, "presets", presets, "owned", owned, "points", points, "metrics",
              metrics);
        });
  }
}
