package kr.zerokm.studio;

import static kr.zerokm.studio.Store.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.*;
import org.springframework.stereotype.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@Component
@org.springframework.core.annotation.Order(1)
class Catalog implements ApplicationRunner {
  final Store s;
  final Path file, modelDir;
  static final List<String[]> SPACES =
      List.of(
          new String[] {"hangang-sunset", "한강 노을 카페", "seoul", "yeouido-hangang-park"},
          new String[] {"gwangalli-ocean", "광안리 오션 카페", "busan", "gwangalli-beach"},
          new String[] {"eiffel-atelier", "에펠 아틀리에", "paris", "eiffel-tower"},
          new String[] {"louvre-secret-study", "루브르 비밀 공부방", "paris", "louvre-museum"});

  Catalog(
      Store s, @Value("${studio.catalog}") String file, @Value("${studio.models}") String models) {
    this.s = s;
    this.file = Path.of(file);
    this.modelDir = Path.of(models);
  }

  String stable(String key) {
    return UUID.nameUUIDFromBytes(("0km-studio-v5/" + key).getBytes(StandardCharsets.UTF_8))
        .toString();
  }

  @Transactional
  public void run(ApplicationArguments args) throws Exception {
    for (String city : List.of("seoul", "busan", "paris"))
      s.db.update(
          "INSERT INTO city VALUES(?,?) ON DUPLICATE KEY UPDATE slug=VALUES(slug)",
          stable("city/" + city),
          city);
    int count = 0;
    if (Files.isRegularFile(file)) {
      JsonNode records = s.json.readTree(file.toFile());
      if (!records.isArray()) throw new IllegalArgumentException("catalog.json must be an array");
      for (JsonNode record : records) {
        importRow(record);
        count++;
      }
    }
    for (String[] row : SPACES) {
      String sid = stable("space/" + row[0]);
      var landmark =
          s.first(
              "SELECT id FROM landmark WHERE slug=? AND city_id=?",
              row[3],
              stable("city/" + row[2]));
      s.db.update(
          "INSERT INTO study_space VALUES(?,?,?,?,?) ON DUPLICATE KEY UPDATE"
              + " primary_landmark_id=COALESCE((SELECT o.landmark_id FROM space_anchor_override o"
              + " WHERE o.space_id=study_space.id),VALUES(primary_landmark_id))",
          sid,
          row[0],
          row[1],
          stable("city/" + row[2]),
          landmark == null ? null : landmark.get("id"));
      s.db.update(
          "INSERT INTO room(id,space_id) VALUES(?,?) ON DUPLICATE KEY UPDATE"
              + " space_id=VALUES(space_id)",
          stable("room/" + row[0]),
          sid);
    }
    System.out.printf(
        "0km import: %d staged, %d normalized landmarks%n",
        count, s.db.queryForObject("SELECT COUNT(*) FROM landmark", Integer.class));
  }

  String field(JsonNode n, String key) {
    var x = n.path(key);
    if (!x.isTextual() || x.asText().isBlank())
      throw new IllegalArgumentException("Catalog field " + key);
    return x.asText();
  }

  void importRow(JsonNode n) {
    String city = field(n, "citySlug"),
        slug = field(n, "slug"),
        provider = field(n, "provider"),
        dataset = field(n, "datasetId"),
        key = field(n, "sourceId");
    double lat = n.path("latitude").asDouble(Double.NaN),
        lon = n.path("longitude").asDouble(Double.NaN);
    String url = field(n, "sourceUrl"),
        sha = field(n, "rawSha256"),
        fetched = field(n, "retrievedAt"),
        license = field(n, "license");
    if (!List.of("seoul", "busan", "paris").contains(city)
        || !slug.matches("[a-z0-9-]+")
        || !Double.isFinite(lat)
        || !Double.isFinite(lon)
        || Math.abs(lat) > 90
        || Math.abs(lon) > 180
        || !url.startsWith("https://")
        || !sha.matches("[a-f0-9]{64}"))
      throw new IllegalArgumentException("Invalid source record " + slug);
    String rid = stable("source/" + provider + "/" + dataset + "/" + key);
    var linked = s.first("SELECT slug FROM landmark WHERE source_record_id=?", rid);
    if (linked != null && !slug.equals(linked.get("slug")))
      throw new IllegalArgumentException("Conflicting source identity for " + slug);
    Path dataDir =
        Path.of(
                System.getenv()
                    .getOrDefault(
                        "ZKM_V5_DATA_ROOT",
                        file.toAbsolutePath().normalize().getParent().toString()))
            .toAbsolutePath()
            .normalize();
    String rel = field(n, "rawObjectUri");
    if (!rel.matches("data/(?:releases/[a-f0-9]{64}/)?raw/[^/\\\\]+"))
      throw new IllegalArgumentException("Raw path");
    Path raw = dataDir.resolve(rel.substring(5)).normalize();
    try {
      if (!raw.toRealPath().startsWith(dataDir.toRealPath())
          || !sha.equals(digest(Files.readAllBytes(raw))))
        throw new IllegalArgumentException("Raw hash mismatch: " + slug);
    } catch (java.io.IOException e) {
      throw new IllegalArgumentException("Raw evidence missing: " + slug, e);
    }
    var previous = s.first("SELECT retrieved_at FROM source_record WHERE id=? FOR UPDATE", rid);
    if (previous != null
        && java.time.Instant.parse(fetched)
            .isBefore(java.time.Instant.parse((String) previous.get("retrieved_at")))) {
      s.db.update(
          "INSERT IGNORE INTO source_revision VALUES(?,?,?,?)", rid, sha, fetched, n.toString());
      return;
    }
    s.db.update(
        "INSERT INTO source_record VALUES(?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE"
            + " source_url=VALUES(source_url),retrieved_at=VALUES(retrieved_at),raw_sha256=VALUES(raw_sha256),license=VALUES(license)",
        rid,
        provider,
        dataset,
        key,
        url,
        fetched,
        sha,
        license);
    s.db.update(
        "INSERT IGNORE INTO source_revision VALUES(?,?,?,?)", rid, sha, fetched, n.toString());
    s.db.update(
        "INSERT INTO source_provenance VALUES(?,?) ON DUPLICATE KEY UPDATE"
            + " metadata=VALUES(metadata)",
        rid,
        n.toString());
    s.db.update(
        "INSERT INTO landmark VALUES(?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE"
            + " source_record_id=VALUES(source_record_id),name=VALUES(name),latitude=VALUES(latitude),longitude=VALUES(longitude)",
        stable("landmark/" + slug),
        slug,
        stable("city/" + city),
        rid,
        field(n, "name"),
        lat,
        lon);
  }

  final java.util.concurrent.ConcurrentMap<String, JsonNode> layouts =
      new java.util.concurrent.ConcurrentHashMap<>();

  JsonNode layout(String slug) {
    return layouts.computeIfAbsent(
        slug,
        key -> {
          try {
            Path manifest = modelDir.resolve(slug + ".json");
            if (!Files.isRegularFile(manifest)
                || !Files.isRegularFile(modelDir.resolve(slug + ".glb"))) return null;
            var asset = s.json.readTree(manifest.toFile());
            if (!slug.equals(asset.path("slug").asText())
                || asset.path("assetVersion").asText().isEmpty()
                || asset.path("seats").size() != 30) return null;
            // Match the browser's extra footprints for merged architectural fixtures.
            if (asset.path("colliders") instanceof com.fasterxml.jackson.databind.node.ArrayNode boxes)
              asset.path("fixtureBounds").forEach(boxes::add);
            return asset;
          } catch (Exception e) {
            throw new Fault(409, "ASSET_NOT_READY");
          }
        });
  }

  static final String SPACE =
      "SELECT sp.id,sp.slug,sp.name,sp.city_id AS cityId,c.slug AS citySlug,sp.primary_landmark_id"
          + " AS primaryLandmarkId,r.id AS roomId,30 AS capacity,(SELECT COUNT(*) FROM review rev"
          + " WHERE rev.space_id=sp.id AND NOT EXISTS(SELECT 1 FROM hidden_review h WHERE"
          + " h.review_id=rev.id)) AS reviewCount,(SELECT AVG(rev.rating) FROM review rev WHERE"
          + " rev.space_id=sp.id AND NOT EXISTS(SELECT 1 FROM hidden_review h WHERE"
          + " h.review_id=rev.id)) AS averageRating,(SELECT COUNT(*) FROM membership m WHERE"
          + " m.room_id=r.id) AS occupancy FROM study_space sp JOIN city c ON c.id=sp.city_id JOIN"
          + " room r ON r.space_id=sp.id AND NOT EXISTS(SELECT 1 FROM hidden_content h WHERE"
          + " h.content_id=sp.id OR h.content_id=sp.primary_landmark_id) ";

  Map<String, Object> enrich(Map<String, Object> space) {
    JsonNode layout = layout((String) space.get("slug"));
    space.put(
        "viewTag",
        switch ((String) space.get("slug")) {
          case "hangang-sunset" -> "RIVER";
          case "gwangalli-ocean" -> "OCEAN";
          default -> "LANDMARK";
        });
    space.put(
        "spaceType", "louvre-secret-study".equals(space.get("slug")) ? "BOOTH_STUDY" : "VIEW_CAFE");
    space.put("ready", layout != null && space.get("primaryLandmarkId") != null);
    space.put("assetVersion", layout == null ? null : layout.path("assetVersion").asText());
    return space;
  }

  static final String LANDMARK =
      "SELECT l.id,l.slug,l.name,l.latitude,l.longitude,l.city_id AS cityId,c.slug AS"
          + " citySlug,sr.id AS sourceRecordId,sr.provider,sr.dataset_id AS datasetId,sr.source_key"
          + " AS sourceId,sr.source_url AS sourceUrl,sr.retrieved_at AS retrievedAt,sr.raw_sha256"
          + " AS rawSha256,sr.license FROM landmark l JOIN city c ON c.id=l.city_id JOIN"
          + " source_record sr ON sr.id=l.source_record_id AND NOT EXISTS(SELECT 1 FROM"
          + " hidden_content h WHERE h.content_id=l.id) ";
}

@RestController
@RequestMapping("/api/v1")
class CatalogApi {
  final Catalog catalog;
  final Store s;

  CatalogApi(Catalog c, Store s) {
    catalog = c;
    this.s = s;
  }

  @GetMapping("/spaces")
  Object spaces(@RequestParam Map<String, String> query, java.security.Principal principal) {
    String city = cityId(query),
        anchor = query.getOrDefault("landmarkId", ""),
        q = "%" + query.getOrDefault("q", "") + "%";
    String availability =
        query
            .getOrDefault(
                "availability", Boolean.parseBoolean(query.get("available")) ? "AVAILABLE" : "ALL")
            .toUpperCase(Locale.ROOT);
    String tag = query.getOrDefault("viewTag", ""), type = query.getOrDefault("spaceType", "");
    boolean favorite = Boolean.parseBoolean(query.get("favorite"));
    if (favorite && principal == null) throw new Fault(401, "AUTH_REQUIRED");
    var result =
        s
            .rows(
                Catalog.SPACE
                    + "LEFT JOIN landmark l ON l.id=sp.primary_landmark_id WHERE (?='' OR"
                    + " sp.city_id=?) AND (?='' OR sp.primary_landmark_id=?) AND (sp.name LIKE ? OR"
                    + " sp.slug LIKE ? OR l.name LIKE ? OR c.slug LIKE ? OR CASE c.slug WHEN"
                    + " 'seoul' THEN '서울' WHEN 'busan' THEN '부산' WHEN 'paris' THEN '파리' END LIKE ?)"
                    + " AND (?=FALSE OR EXISTS(SELECT 1 FROM favorite f WHERE f.user_id=? AND"
                    + " f.target_type='SPACE' AND f.target_id=sp.id)) ORDER BY"
                    + " FIELD(sp.slug,'hangang-sunset','gwangalli-ocean','eiffel-atelier','louvre-secret-study')",
                city,
                city,
                anchor,
                anchor,
                q,
                q,
                q,
                q,
                q,
                favorite,
                principal == null ? "" : principal.getName())
            .stream()
            .map(catalog::enrich)
            .filter(
                v -> {
                  boolean ready = Boolean.TRUE.equals(v.get("ready")),
                      full = ((Number) v.get("occupancy")).intValue() >= 30;
                  return (tag.isEmpty() || tag.equals(v.get("viewTag")))
                      && (type.isEmpty() || type.equals(v.get("spaceType")))
                      && switch (availability) {
                        case "ALL" -> true;
                        case "AVAILABLE", "OPEN" -> ready && !full;
                        case "FULL" -> ready && full;
                        case "UNAVAILABLE" -> !ready;
                        default -> throw new Fault(422, "VALIDATION_FAILED");
                      };
                })
            .toList();
    return page(query, result);
  }

  String cityId(Map<String, String> query) {
    String slug = query.getOrDefault("citySlug", query.getOrDefault("city", ""));
    if (slug.isEmpty()) return "";
    var city = s.first("SELECT id FROM city WHERE slug=?", slug);
    if (city == null) throw new Fault(422, "UNKNOWN_CITY");
    return (String) city.get("id");
  }

  Object page(Map<String, String> q, List<Map<String, Object>> entries) {
    try {
      long page = Long.parseLong(q.getOrDefault("page", "0"));
      int size = Integer.parseInt(q.getOrDefault("pageSize", "20"));
      if (page < 0 || page > Integer.MAX_VALUE || size < 1 || size > 100)
        throw new Fault(422, "VALIDATION_FAILED");
      return entries.stream().skip(page * size).limit(size).toList();
    } catch (NumberFormatException e) {
      throw new Fault(422, "VALIDATION_FAILED");
    }
  }

  @GetMapping("/spaces/{id}")
  Object space(@PathVariable String id) {
    return catalog.enrich(s.require(Catalog.SPACE + "WHERE sp.id=? OR sp.slug=?", id, id));
  }

  @GetMapping("/rooms/{id}/summary")
  Object room(@PathVariable String id) {
    return catalog.enrich(s.require(Catalog.SPACE + "WHERE r.id=?", id));
  }

  @GetMapping("/landmarks")
  Object landmarks(@RequestParam Map<String, String> query) {
    String city = cityId(query), q = "%" + query.getOrDefault("q", "") + "%";
    return page(
        query,
        s.rows(
            Catalog.LANDMARK
                + "WHERE (?='' OR l.city_id=?) AND (l.name LIKE ? OR l.slug LIKE ? OR c.slug LIKE"
                + " ?) ORDER BY l.name,l.id",
            city,
            city,
            q,
            q,
            q));
  }

  @GetMapping("/landmarks/{id}")
  Object landmark(@PathVariable String id) {
    return s.require(Catalog.LANDMARK + "WHERE l.id=? OR l.slug=?", id, id);
  }

  @GetMapping("/landmarks/{id}/provenance")
  Object provenance(@PathVariable String id) {
    var l = s.require(Catalog.LANDMARK + "WHERE l.id=? OR l.slug=?", id, id);
    var row =
        s.require(
            "SELECT metadata FROM source_provenance WHERE source_record_id=?",
            l.get("sourceRecordId"));
    var metadata = s.decode((String) row.get("metadata"));
    for (String field :
        List.of("sourceIdKind", "coordinateRole", "officialCrossCheckUrl", "fieldProvenance"))
      if (metadata.containsKey(field)) l.put(field, metadata.get(field));
    return l;
  }

  @GetMapping("/landmarks/{id}/spaces")
  Object linked(@PathVariable String id) {
    return s.rows(Catalog.SPACE + "WHERE sp.primary_landmark_id=?", id).stream()
        .map(catalog::enrich)
        .toList();
  }
}
