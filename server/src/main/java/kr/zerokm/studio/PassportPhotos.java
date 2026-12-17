package kr.zerokm.studio;

import static kr.zerokm.studio.Store.*;

import jakarta.servlet.http.HttpServletRequest;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.security.Principal;
import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageWriteParam;
import javax.imageio.stream.MemoryCacheImageInputStream;
import javax.imageio.stream.MemoryCacheImageOutputStream;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

/** Only an explicitly chosen, flattened frame belongs to a passport page. */
@RestController
@RequestMapping("/api/v1/me/passport/{id}/photo")
class PassportPhotos {
  private static final int LIMIT = 4 * 1024 * 1024;
  private static final String OWNED =
      "SELECT id FROM focus_session WHERE id=? AND user_id=? AND state='ENDED'";
  private final Store store;

  PassportPhotos(Store store) {
    this.store = store;
  }

  @GetMapping
  ResponseEntity<byte[]> get(Principal owner, @PathVariable String id) {
    var row = store.require("""
        SELECT ph.jpeg FROM passport_photo ph JOIN focus_session f ON f.id=ph.session_id
        WHERE f.id=? AND f.user_id=? AND f.state='ENDED'
        """, id, owner.getName());
    return ResponseEntity.ok()
        .contentType(MediaType.IMAGE_JPEG)
        .cacheControl(CacheControl.noStore())
        .body((byte[]) row.get("jpeg"));
  }

  @PutMapping(consumes = MediaType.IMAGE_JPEG_VALUE)
  Object put(Principal owner, @PathVariable String id, @RequestParam long revision,
      @RequestParam String kind, HttpServletRequest request) throws IOException {
    if (revision < 0 || !(kind.equals("SPACE") || kind.equals("HAND")))
      throw new Fault(422, "VALIDATION_FAILED");
    String uid = owner.getName();
    store.require(OWNED, id, uid);
    if (request.getContentLengthLong() > LIMIT) throw new Fault(413, "PHOTO_TOO_LARGE");
    byte[] source = request.getInputStream().readNBytes(LIMIT + 1);
    if (source.length > LIMIT) throw new Fault(413, "PHOTO_TOO_LARGE");
    byte[] jpeg = normalize(source);
    String hash = digest(jpeg);

    // Finish validation before locking the page. A lost response may be retried,
    // but a different image from a stale preview must never replace a newer one.
    return store.tx.execute(tx -> {
      store.require(OWNED + " FOR UPDATE", id, uid);
      var current = store.first("""
          SELECT revision,kind,photo_hash FROM passport_photo WHERE session_id=? FOR UPDATE
          """, id);
      long version = current == null ? 0 : number(current, "revision");
      if (current != null && kind.equals(current.get("kind")) && hash.equals(current.get("photo_hash")))
        return obj("photoRevision", version, "photoKind", kind);
      if (version != revision) throw new Fault(409, "VERSION_CONFLICT");
      store.db.update("""
          INSERT INTO passport_photo(session_id,revision,kind,photo_hash,jpeg) VALUES(?,?,?,?,?)
          ON DUPLICATE KEY UPDATE revision=VALUES(revision),kind=VALUES(kind),
            photo_hash=VALUES(photo_hash),jpeg=VALUES(jpeg)
          """, id, version + 1, kind, hash, jpeg);
      return obj("photoRevision", version + 1, "photoKind", kind);
    });
  }

  // Bound the decoded dimensions before allocating pixels. Decode one image and
  // re-encode its pixels in memory, discarding EXIF, thumbnails and camera data.
  private static byte[] normalize(byte[] source) {
    return normalize(source,true);
  }

  static byte[] normalize(byte[] source, boolean passport) {
    int n = source.length;
    if (n < 4 || source[n - 2] != (byte) 0xff || source[n - 1] != (byte) 0xd9)
      throw new Fault(422, "INVALID_PHOTO");
    var reader = ImageIO.getImageReadersByFormatName("JPEG").next();
    var writer = ImageIO.getImageWritersByFormatName("JPEG").next();
    try (var input = new MemoryCacheImageInputStream(new ByteArrayInputStream(source))) {
      reader.setInput(input, false, true);
      reader.addIIOReadWarningListener((r, warning) -> { throw new Fault(422, "INVALID_PHOTO"); });
      int width=reader.getWidth(0),height=reader.getHeight(0);
      if (width>2048 || height>2048 || (passport && (width!=1440 || height!=960)) || reader.getNumImages(true)!=1)
        throw new Fault(422, "INVALID_PHOTO");
      var pixels = new BufferedImage(width, height, BufferedImage.TYPE_3BYTE_BGR);
      var params = reader.getDefaultReadParam();
      params.setDestination(pixels);
      reader.read(0, params);
      var result = new ByteArrayOutputStream();
      try (var output = new MemoryCacheImageOutputStream(result)) {
        writer.setOutput(output);
        var settings = writer.getDefaultWriteParam();
        settings.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
        settings.setCompressionQuality(.95f);
        writer.write(null, new IIOImage(pixels, null, null), settings);
      }
      return result.toByteArray();
    } catch (IOException | IllegalArgumentException ex) {
      throw new Fault(422, "INVALID_PHOTO");
    } finally {
      reader.dispose();
      writer.dispose();
    }
  }
}
