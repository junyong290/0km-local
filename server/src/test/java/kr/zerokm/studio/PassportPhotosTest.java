package kr.zerokm.studio;

import static kr.zerokm.studio.LiveFlowTest.*;
import static org.junit.jupiter.api.Assertions.*;

import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Arrays;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

@EnabledIfEnvironmentVariable(named = "ZKM_V5_LIVE_TEST", matches = "true")
class PassportPhotosTest {
  private static final String MARKER = "synthetic-camera-comment";

  // A synthetic two-tone image with a JPEG comment. No device or file access.
  private static byte[] jpeg(int width, int color) throws Exception {
    var image = new BufferedImage(width, 960, BufferedImage.TYPE_INT_RGB);
    for (int x = 0; x < width / 2; x++)
      for (int y = 0; y < 960; y++) image.setRGB(x, y, color);
    var buffer = new ByteArrayOutputStream();
    assertTrue(ImageIO.write(image, "jpeg", buffer));
    byte[] encoded = buffer.toByteArray();
    buffer.reset();
    buffer.write(encoded, 0, 2);
    buffer.write(new byte[]{(byte) 0xff, (byte) 0xfe, 0, (byte) (MARKER.length() + 2)});
    buffer.write(MARKER.getBytes(StandardCharsets.US_ASCII));
    buffer.write(encoded, 2, encoded.length - 2);
    return buffer.toByteArray();
  }

  private HttpResponse<byte[]> photo(Person p, String path, byte[] jpeg, int expected)
      throws Exception {
    var request = HttpRequest.newBuilder(URI.create(BASE + "/api/v1" + path))
        .timeout(Duration.ofSeconds(30));
    if (jpeg != null) {
      request.header("X-CSRF-TOKEN", p.csrf)
          .header("Content-Type", "image/jpeg")
          .PUT(HttpRequest.BodyPublishers.ofByteArray(jpeg));
    }
    var result = p.http.send(request.build(), HttpResponse.BodyHandlers.ofByteArray());
    assertEquals(expected, result.statusCode());
    return result;
  }

  @Test void onlyOwnedEndedSessionCanHaveOneChosenPhoto() throws Exception {
    assertEquals("13388", System.getenv("ZKM_V5_DB_PORT"));
    assertEquals("18389", System.getenv("ZKM_V5_SERVER_PORT"));
    var owner = new Person();
    var other = new Person();
    var item = owner.call("POST", "/me/diary/tasks",
        b("title","읽기","scheduled","2026-12-16"), 200);
    owner.call("PUT", "/me/diary/selection", b("itemId",item.path("id")), 200);
    var active = owner.call("POST", "/focus-sessions",
        b("timezone","Asia/Seoul","targetMinutes",25), 200);
    String id = active.path("id").asText();
    String page = "/me/passport?id=" + id;
    String path = "/me/passport/" + id + "/photo";
    String choose = path + "?revision=0&kind=SPACE";
    byte[] space = jpeg(1440, 0xfedcba);
    photo(owner, choose, space, 404);
    owner.call("POST","/focus-sessions/"+id+"/end", b("expectedVersion",1),200);
    owner.call("PUT", "/me/passport/"+id+"/memo", b("memo","한 줄"), 200);
    var before = owner.call("GET", page, null, 200);
    assertEquals(0, before.path("photoRevision").asLong(-1));
    assertFalse(before.hasNonNull("photoKind"));
    photo(owner, path, null, 404);
    var saved = json.readTree(photo(owner, choose, space, 200).body());
    assertEquals(1, saved.path("photoRevision").asLong());
    assertEquals("SPACE", saved.path("photoKind").asText());
    assertEquals(saved, json.readTree(photo(owner, choose, space, 200).body()));
    var initial = photo(owner, path, null, 200);
    assertTrue(initial.headers().firstValue("Cache-Control").orElseThrow().contains("no-store"));
    assertTrue(initial.headers().firstValue("Content-Type").orElseThrow().startsWith("image/jpeg"));
    assertFalse(new String(initial.body(), StandardCharsets.ISO_8859_1).contains(MARKER));
    BufferedImage image = ImageIO.read(new ByteArrayInputStream(initial.body()));
    assertEquals(1440, image.getWidth());
    assertEquals(960, image.getHeight());
    assertTrue((image.getRGB(100, 100) & 255) > 100);
    assertTrue((image.getRGB(1300, 100) & 255) < 10);

    String change = path + "?revision=1&kind=HAND";
    byte[] hand = jpeg(1440, 0x113355);
    photo(other, path, null, 404);
    photo(other, change, hand, 404);
    photo(owner, choose, hand, 409);
    photo(owner, change, Arrays.copyOf(hand, hand.length - 2), 422);
    photo(owner, change, jpeg(720, 0xaaaabb), 422);
    photo(owner, path + "?revision=1&kind=RAW", hand, 422);
    assertArrayEquals(initial.body(), photo(owner, path, null, 200).body());

    photo(owner, change, hand, 200);
    assertFalse(Arrays.equals(initial.body(), photo(owner, path, null, 200).body()));
    var after = owner.call("GET", page, null, 200);
    assertEquals(2, after.path("photoRevision").asLong());
    assertEquals("HAND", after.path("photoKind").asText());
    assertEquals(1, after.path("total").asInt());
    assertEquals("한 줄", after.path("memo").asText());
    assertEquals(before.path("outfit"), after.path("outfit"));
    assertEquals(before.path("focusedSeconds"), after.path("focusedSeconds"));
    assertEquals(0, after.path("completed").size());
    assertFalse(owner.call("GET", "/me/diary/tasks", null, 200).get(0).path("done").asBoolean());
  }
}
