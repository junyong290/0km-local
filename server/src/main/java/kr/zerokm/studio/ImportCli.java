package kr.zerokm.studio;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Import official catalog files without starting a second HTTP server or touching membership
 * recovery.
 */
public class ImportCli {
  public static void main(String[] args) throws Exception {
    var datasource =
        new DriverManagerDataSource(
            IsolatedDatabase.url(), "zkm_v5_app", IsolatedDatabase.password());
    var db = new JdbcTemplate(datasource);
    var tx = new TransactionTemplate(new DataSourceTransactionManager(datasource));
    var mapper = new ObjectMapper().findAndRegisterModules();
    var store = new Store(db, mapper, tx);
    if (!"zkm_v5_studio".equals(db.queryForObject("SELECT DATABASE()", String.class)))
      throw new IllegalStateException("Unexpected database");
    new ResourceDatabasePopulator(new ClassPathResource("schema.sql")).execute(datasource);
    var catalog =
        new Catalog(
            store,
            System.getenv().getOrDefault("ZKM_V5_CATALOG", "../data/catalog.json"),
            System.getenv().getOrDefault("ZKM_V5_MODELS", "../client/public/models"));
    var before = snapshot(store);
    tx.executeWithoutResult(
        status -> {
          try {
            catalog.run(null);
          } catch (Exception ex) {
            throw new IllegalStateException("Catalog import failed", ex);
          }
        });
    var report =
        Store.obj(
            "before",
            before,
            "after",
            snapshot(store),
            "database",
            db.queryForObject("SELECT DATABASE()", String.class),
            "mysql",
            db.queryForObject("SELECT VERSION()", String.class),
            "at",
            java.time.Instant.now().toString());
    String result = mapper.writerWithDefaultPrettyPrinter().writeValueAsString(report);
    if (args.length == 1) Files.writeString(Path.of(args[0]), result, StandardCharsets.UTF_8);
    else System.out.println(result);
  }

  private static Map<String, Object> snapshot(Store s) {
    var rows =
        s.rows(
            "SELECT l.slug,l.id AS landmarkId,l.source_record_id AS sourceRecordId,l.city_id AS"
                + " cityId,r.provider,r.dataset_id AS datasetId,r.source_key AS"
                + " sourceId,r.raw_sha256 AS rawSha256,sp.id AS spaceId,room.id AS roomId FROM"
                + " landmark l JOIN source_record r ON r.id=l.source_record_id LEFT JOIN"
                + " study_space sp ON sp.primary_landmark_id=l.id LEFT JOIN room ON"
                + " room.space_id=sp.id ORDER BY l.slug");
    var result = Store.obj("rowCount", rows.size(), "landmarks", rows);
    var linked =
        s.rows(
            "SELECT 'REVIEW' AS kind,id AS recordId,user_id AS ownerId,space_id AS targetId FROM"
                + " review UNION ALL SELECT 'FAVORITE',target_type,user_id,target_id FROM favorite"
                + " ORDER BY kind,recordId,ownerId,targetId");
    result.put("reviewAndFavoriteCount", linked.size());
    var visits =
        s.rows(
            "SELECT user_id AS ownerId,space_id AS spaceId FROM visit ORDER BY user_id,space_id");
    result.put("spaceVisitCount", visits.size());
    result.put(
        "spaceVisitFingerprint", Store.digest(s.encode(visits).getBytes(StandardCharsets.UTF_8)));
    result.put(
        "sourceRevisions",
        s.rows(
            "SELECT l.slug,v.source_record_id AS sourceRecordId,v.sha256,v.retrieved_at AS"
                + " retrievedAt FROM source_revision v JOIN landmark l ON"
                + " l.source_record_id=v.source_record_id ORDER BY"
                + " l.slug,v.retrieved_at,v.sha256"));
    result.put(
        "reviewAndFavoriteFingerprint",
        Store.digest(s.encode(linked).getBytes(StandardCharsets.UTF_8)));
    return result;
  }
}
