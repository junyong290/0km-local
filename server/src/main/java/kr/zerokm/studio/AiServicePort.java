package kr.zerokm.studio;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/** Reserved for the partner contract. No runtime provider is registered. */
public interface AiServicePort {
  record Request(
      String schemaVersion,
      UUID requestId,
      Set<String> consentedFields,
      Map<String, Object> input,
      Duration timeout) {
    public Request {
      consentedFields = Set.copyOf(consentedFields);
      input = Map.copyOf(input);
      if (!consentedFields.containsAll(input.keySet()) || timeout.isNegative() || timeout.isZero())
        throw new IllegalArgumentException("Unapproved AI request scope or timeout");
    }
  }

  record ContentReference(String type, UUID internalId) {}

  record Result(
      String schemaVersion,
      UUID requestId,
      Map<String, Object> resultMetadata,
      List<ContentReference> references,
      Map<String, Object> output) {}

  enum Error {
    DISABLED,
    TIMEOUT,
    INVALID_RESPONSE,
    UNAVAILABLE,
    INVALID_CONTENT_REFERENCE
  }

  Result invoke(Request request);
}
