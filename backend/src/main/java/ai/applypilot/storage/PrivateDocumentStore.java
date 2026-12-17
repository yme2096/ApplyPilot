package ai.applypilot.storage;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.UUID;
import java.util.regex.Pattern;

/** Only opaque, server-created storage keys are accepted. Callers check record ownership first. */
public abstract class PrivateDocumentStore {
    public static final int MAX_BYTES = 10 * 1024 * 1024;
    private static final String ID = "[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}";
    private static final Pattern RESUME = Pattern.compile(ID + "/(?:original|export-v[1-9][0-9]{0,9})\\.(?:pdf|docx)");
    private static final Pattern CERTIFICATE = Pattern.compile(ID + "/" + ID + "\\.pdf");

    public final String create(UUID owner, String key, byte[] bytes) throws IOException {
        requireOwned(owner, key);
        if (bytes == null || bytes.length == 0 || bytes.length > MAX_BYTES)
            throw new IOException("Document size is outside the supported range.");
        String hash = sha256(bytes);
        writeNew(owner, key, hash, bytes);
        return hash;
    }

    public final byte[] read(UUID owner, String key, String hash) throws IOException {
        requireOwned(owner, key);
        if (hash == null || !hash.matches("[a-f0-9]{64}")) throw integrityFailure();
        byte[] bytes = load(owner, key, hash);
        if (bytes.length == 0 || bytes.length > MAX_BYTES || !sha256(bytes).equals(hash))
            throw integrityFailure();
        return bytes;
    }

    protected abstract void writeNew(UUID owner, String key, String hash, byte[] bytes) throws IOException;
    protected abstract byte[] load(UUID owner, String key, String hash) throws IOException;

    private static void requireOwned(UUID owner, String key) throws IOException {
        if (owner != null && key != null && key.length() <= 256) {
            String resume = owner + "/";
            String certificate = "certifications/" + resume;
            if (key.startsWith(resume) && RESUME.matcher(key.substring(resume.length())).matches()) return;
            if (key.startsWith(certificate) && CERTIFICATE.matcher(key.substring(certificate.length())).matches()) return;
        }
        throw new IOException("Document unavailable.");
    }

    protected static ResponseStatusException integrityFailure() {
        return new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Stored document integrity check failed.");
    }

    private static String sha256(byte[] bytes) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)); }
        catch (NoSuchAlgorithmException ex) { throw new IllegalStateException("SHA-256 unavailable."); }
    }
}
