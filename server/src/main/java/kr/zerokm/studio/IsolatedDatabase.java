package kr.zerokm.studio;

import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import org.springframework.context.annotation.*;

/** Both the HTTP service and the offline importer must use the project's own local schema. */
@Configuration
class IsolatedDatabase {
  static String password() {
    return Objects.requireNonNull(
        System.getenv("ZKM_V5_DB_PASSWORD"), "Set ZKM_V5_DB_PASSWORD or use start-api.ps1");
  }

  static String url() {
    int port = Integer.parseInt(System.getenv().getOrDefault("ZKM_V5_DB_PORT", "13385"));
    if (port < 1024 || port > 65535)
      throw new IllegalArgumentException("Invalid project database port");
    String url =
        "jdbc:mysql://127.0.0.1:"
            + port
            + "/zkm_v5_studio?characterEncoding=UTF-8&connectionTimeZone=UTC";
    Path state = Path.of(System.getenv().getOrDefault("ZKM_V5_RUNTIME", ".runtime"));
    Path pem = state.resolve("mysql/public_key.pem").toAbsolutePath().normalize();
    if (Files.isRegularFile(pem))
      url +=
          "&sslMode=DISABLED&serverRSAPublicKeyFile="
              + URLEncoder.encode(pem.toString(), StandardCharsets.UTF_8);
    return url;
  }

  @Bean(destroyMethod = "close")
  HikariDataSource dataSource() {
    HikariConfig cfg = new HikariConfig();
    cfg.setJdbcUrl(url());
    cfg.setUsername("zkm_v5_app");
    cfg.setPassword(password());
    cfg.setTransactionIsolation("TRANSACTION_READ_COMMITTED");
    cfg.setPoolName("0km-v5-db");
    return new HikariDataSource(cfg);
  }
}
