package kr.zerokm.studio;

import static kr.zerokm.studio.Store.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.file.*;
import java.security.Principal;
import java.util.*;
import java.util.concurrent.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Async;
import org.springframework.scheduling.annotation.EnableAsync;
import org.springframework.stereotype.Service;
import org.springframework.web.bind.annotation.*;

@Service
@EnableAsync
class Staging {
  final Store s;
  final Catalog catalog;
  final Path sourceFile;

  Staging(Store s, Catalog c, @Value("${studio.catalog}") String file) {
    this.s = s;
    this.catalog = c;
    this.sourceFile = Path.of(file);
  }

  @Async
  public void stage(String id) {
    try {
      byte[] bytes = Files.readAllBytes(sourceFile);
      JsonNode rows = s.json.readTree(bytes);
      if (!rows.isArray() || rows.isEmpty()) throw new IllegalArgumentException();
      // Apply validation and DB constraints against the same transactional import path, then
      // discard staged writes.
      s.tx.executeWithoutResult(
          tx -> {
            for (var row : rows) catalog.importRow(row);
            tx.setRollbackOnly();
          });
      s.db.update(
          "UPDATE import_run SET status='VALIDATED',record_count=?,sha256=?,staged_json=? WHERE"
              + " id=?",
          rows.size(),
          digest(bytes),
          rows.toString(),
          id);
    } catch (Exception e) {
      s.db.update("UPDATE import_run SET status='FAILED' WHERE id=?", id);
    }
  }

  void publish(String id) {
    s.tx.executeWithoutResult(
        tx -> {
          var run =
              s.require("SELECT status,staged_json FROM import_run WHERE id=? FOR UPDATE", id);
          if ("PUBLISHED".equals(run.get("status"))) return;
          if (!"VALIDATED".equals(run.get("status"))) throw new Fault(409, "IMPORT_NOT_VALIDATED");
          try {
            for (var row : s.json.readTree((String) run.get("staged_json"))) catalog.importRow(row);
          } catch (java.io.IOException e) {
            throw new Fault(422, "INVALID_SOURCE");
          }
          for (var row : Catalog.SPACES)
            s.db.update(
                "UPDATE study_space SET primary_landmark_id=(SELECT id FROM landmark WHERE slug=?"
                    + " AND city_id=?) WHERE slug=? AND NOT EXISTS(SELECT 1 FROM"
                    + " space_anchor_override o WHERE o.space_id=study_space.id)",
                row[3],
                catalog.stable("city/" + row[2]),
                row[0]);
          s.db.update("UPDATE import_run SET status='PUBLISHED' WHERE id=?", id);
        });
  }
}

@RestController
@RequestMapping("/api/v1/admin")
class ContentAdmin {
  final Store s;
  final Staging stage;
  final String admin;

  ContentAdmin(Store s, Staging stage, @Value("${ZKM_V5_ADMIN_ID:}") String admin) {
    this.s = s;
    this.stage = stage;
    this.admin = admin;
  }

  void allowed(Principal p) {
    if (admin.isBlank() || !admin.equals(p.getName())) throw new Fault(403, "FORBIDDEN");
  }

  @PostMapping("/import-runs")
  Object create(Principal p) {
    allowed(p);
    String id = s.id();
    s.db.update(
        "INSERT INTO import_run(id,status,record_count,sha256,staged_json)"
            + " VALUES(?,'STAGING',0,'','[]')",
        id);
    stage.stage(id);
    return Map.of("id", id, "status", "STAGING");
  }

  @PatchMapping("/reviews/{id}")
  Object moderateReview(Principal p, @PathVariable String id, @RequestBody Map<String, Object> b) {
    allowed(p);
    if (!(b.get("visible") instanceof Boolean visible)) throw new Fault(422, "VALIDATION_FAILED");
    String reason = str(b, "reason", 500);
    return s.tx.execute(
        status -> {
          s.require("SELECT id FROM review WHERE id=? FOR UPDATE", id);
          int changed =
              visible
                  ? s.db.update("DELETE FROM hidden_review WHERE review_id=?", id)
                  : s.db.update("INSERT IGNORE INTO hidden_review VALUES(?)", id);
          if (changed > 0)
            s.db.update(
                "INSERT INTO review_moderation(review_id,actor_id,visible,reason) VALUES(?,?,?,?)",
                id,
                p.getName(),
                visible,
                reason);
          return Map.of("id", id, "visible", visible);
        });
  }

  @GetMapping("/reviews/{id}/moderation")
  Object moderationHistory(Principal p, @PathVariable String id) {
    allowed(p);
    return s.rows(
        "SELECT sequence_id AS sequenceId,visible,reason,created_at AS createdAt FROM"
            + " review_moderation WHERE review_id=? ORDER BY sequence_id",
        id);
  }

  @PatchMapping("/{kind:landmarks|spaces}/{id}")
  Object manage(
      Principal p,
      @PathVariable String kind,
      @PathVariable String id,
      @RequestBody Map<String, Object> changes) {
    allowed(p);
    return s.tx.execute(
        tx -> {
          String table = kind.equals("landmarks") ? "landmark" : "study_space";
          var record = s.require("SELECT id,city_id FROM " + table + " WHERE id=? FOR UPDATE", id);
          if (changes.get("visible") instanceof Boolean visible) {
            if (visible) s.db.update("DELETE FROM hidden_content WHERE content_id=?", id);
            else s.db.update("INSERT IGNORE INTO hidden_content VALUES(?)", id);
          }
          if (kind.equals("spaces") && changes.containsKey("primaryLandmarkId")) {
            String anchor = str(changes, "primaryLandmarkId", 36);
            s.require(
                "SELECT id FROM landmark WHERE id=? AND city_id=?", anchor, record.get("city_id"));
            s.db.update("UPDATE study_space SET primary_landmark_id=? WHERE id=?", anchor, id);
            s.db.update(
                "INSERT INTO space_anchor_override(space_id,landmark_id,actor_id) VALUES(?,?,?) ON"
                    + " DUPLICATE KEY UPDATE"
                    + " landmark_id=VALUES(landmark_id),actor_id=VALUES(actor_id),changed_at=CURRENT_TIMESTAMP(3)",
                id,
                anchor,
                p.getName());
          }
          return obj(
              "id",
              id,
              "visible",
              s.first("SELECT content_id FROM hidden_content WHERE content_id=?", id) == null);
        });
  }

  @GetMapping("/import-runs/{id}")
  Object status(Principal p, @PathVariable String id) {
    allowed(p);
    return s.require(
        "SELECT id,status,record_count AS recordCount,sha256,created_at AS createdAt FROM"
            + " import_run WHERE id=?",
        id);
  }

  @PostMapping("/import-runs/{id}/publish")
  Object publish(Principal p, @PathVariable String id) {
    allowed(p);
    stage.publish(id);
    return status(p, id);
  }
}
