package ai.applypilot.storage;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.dao.EmptyResultDataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Base64;
import java.util.UUID;

/** Shares the surrounding resume/certificate metadata transaction. Never falls back to disk. */
@Component
@ConditionalOnProperty(name="app.documents.mode", havingValue="postgres")
public class PostgresDocumentStore extends PrivateDocumentStore {
    private static final SecureRandom RANDOM = new SecureRandom();
    private final JdbcTemplate jdbc;
    private final SecretKeySpec encryptionKey;
    @Value("${app.realcloud:false}") private boolean realCloud;

    public PostgresDocumentStore(JdbcTemplate jdbc, @Value("${app.documents.key:}") String encodedKey) {
        this.jdbc = jdbc;
        byte[] decoded = null;
        try {
            decoded = Base64.getDecoder().decode(encodedKey);
            if (decoded.length != 32) throw new IllegalArgumentException();
            encryptionKey = new SecretKeySpec(decoded, "AES");
        } catch (IllegalArgumentException ex) {
            throw new IllegalStateException("PostgreSQL document storage requires a Base64-encoded 32-byte key.");
        } finally {
            if (decoded != null) Arrays.fill(decoded, (byte) 0);
        }
    }

    @Override protected void writeNew(UUID owner, String key, String hash, byte[] bytes) {
        if (realCloud) {
            // The enclosing document operation is transactional. Serialize quota checks across writers.
            jdbc.queryForList("SELECT pg_advisory_xact_lock(81429204)");
            Long total=jdbc.queryForObject("SELECT coalesce(sum(octet_length(ciphertext)),0) FROM private_documents",Long.class);
            Long owned=jdbc.queryForObject("SELECT coalesce(sum(octet_length(ciphertext)),0) FROM private_documents WHERE user_id=?",Long.class,owner);
            if (total == null || owned == null || total+bytes.length+16 > (512L<<20) || owned+bytes.length+16 > (32L<<20))
                throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.INSUFFICIENT_STORAGE,
                    "The free document storage quota has been reached.");
        }
        byte[] nonce = new byte[12];
        RANDOM.nextBytes(nonce);
        byte[] ciphertext = crypt(Cipher.ENCRYPT_MODE, owner, key, hash, nonce, bytes);
        jdbc.update("INSERT INTO private_documents(user_id,storage_key,nonce,ciphertext) VALUES (?,?,?,?)",
            owner, key, nonce, ciphertext);
    }

    @Override protected byte[] load(UUID owner, String key, String hash) throws IOException {
        try {
            return jdbc.queryForObject(
                "SELECT nonce,ciphertext FROM private_documents WHERE user_id=? AND storage_key=?",
                (rs, row) -> crypt(Cipher.DECRYPT_MODE, owner, key, hash, rs.getBytes(1), rs.getBytes(2)),
                owner, key);
        } catch (EmptyResultDataAccessException missing) {
            throw new IOException("Document unavailable.");
        }
    }

    private byte[] crypt(int mode, UUID owner, String key, String hash, byte[] nonce, byte[] input) {
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(mode, encryptionKey, new GCMParameterSpec(128, nonce));
            cipher.updateAAD(("applypilot-v1\0" + owner + "\0" + key + "\0" + hash).getBytes(StandardCharsets.UTF_8));
            return cipher.doFinal(input);
        } catch (GeneralSecurityException ex) {
            throw integrityFailure();
        }
    }
}
