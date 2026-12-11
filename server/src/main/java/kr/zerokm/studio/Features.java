package kr.zerokm.studio;

import java.util.Map;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.*;

@RestController
class Features {
  private final boolean requested;
  private final ObjectProvider<AiServicePort> service;

  Features(
      @Value("${studio.ai-enabled:false}") boolean requested,
      ObjectProvider<AiServicePort> service) {
    this.requested = requested;
    this.service = service;
  }

  @GetMapping("/api/v1/features")
  Map<String, Object> features() {
    return Map.of("aiServiceEnabled", requested && service.getIfAvailable() != null);
  }
}
