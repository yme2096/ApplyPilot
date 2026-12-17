package ai.applypilot.storage;

import ai.applypilot.certifications.CertificationMalwareScanner;
import ai.applypilot.certifications.CertificationVaultService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.HexFormat;
import java.util.UUID;

import static org.assertj.core.api.Assertions.*;

class PostgresDocumentStoreTest {
    // H2 exercises the migration DDL and JDBC contract without a real server or credentials.
    private final SingleConnectionDataSource database = new SingleConnectionDataSource(
        "jdbc:h2:mem:" + UUID.randomUUID() + ";MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE", true);
    private final JdbcTemplate jdbc = new JdbcTemplate(database);
    private final UUID owner = UUID.randomUUID();
    private final UUID other = UUID.randomUUID();
    private final String key = owner + "/" + UUID.randomUUID() + "/original.pdf";
    private final String encryptionKey = randomKey();
    private final byte[] pdf = "%PDF-1.4\nSynthetic document\n%%EOF\n".getBytes(StandardCharsets.US_ASCII);
    private final PostgresDocumentStore store = new PostgresDocumentStore(jdbc, encryptionKey);

    private static String randomKey() {
        byte[] random = new byte[32];
        new SecureRandom().nextBytes(random);
        return Base64.getEncoder().encodeToString(random);
    }

    @BeforeEach void initialize() {
        jdbc.execute("CREATE TABLE users(id UUID PRIMARY KEY)");
        jdbc.update("INSERT INTO users VALUES (?), (?)", owner, other);
        new ResourceDatabasePopulator(new ClassPathResource(
            "db/cardless/V17__encrypted_private_documents.sql")).execute(database);
    }

    @AfterEach void closeDatabase() { database.destroy(); }

    @Test void persistsOriginalAndExportAsDistinctImmutableCiphertexts() throws Exception {
        String hash = store.create(owner, key, pdf);
        String export = owner + "/" + UUID.randomUUID() + "/export-v2.pdf";
        assertThat(store.create(owner, export, pdf)).isEqualTo(hash);
        assertThat(hash).isEqualTo(HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(pdf)));
        var rows = jdbc.queryForList("SELECT nonce,ciphertext FROM private_documents");
        assertThat(rows).hasSize(2);
        assertThat((byte[])rows.getFirst().get("nonce")).hasSize(12).isNotEqualTo(rows.getLast().get("nonce"));
        byte[] ciphertext = (byte[])rows.getFirst().get("ciphertext");
        assertThat(ciphertext).hasSize(pdf.length + 16).isNotEqualTo(rows.getLast().get("ciphertext"));
        assertThat(new String(ciphertext, StandardCharsets.ISO_8859_1)).doesNotContain("Synthetic document");
        assertThatThrownBy(() -> store.create(owner, key, pdf)).isInstanceOf(DuplicateKeyException.class);
        var reopened = new PostgresDocumentStore(jdbc, encryptionKey);
        assertThat(reopened.read(owner, key, hash)).isEqualTo(pdf);
        assertThat(reopened.read(owner, export, hash)).isEqualTo(pdf);
    }

    @Test void rejectsWrongOwnerBadKeyMissingRowsAndInvalidSizes() throws Exception {
        String hash = store.create(owner, key, pdf);
        assertThatThrownBy(() -> store.read(other, key, hash)).isInstanceOf(IOException.class);
        assertThatThrownBy(() -> store.create(other, key, pdf)).isInstanceOf(IOException.class);
        assertThatThrownBy(() -> store.create(owner, owner + "/../original.pdf", pdf)).isInstanceOf(IOException.class);
        assertThatThrownBy(() -> store.read(other, other + "/" + UUID.randomUUID() + "/original.docx", hash))
            .isInstanceOf(IOException.class);
        assertThatThrownBy(() -> store.create(owner, key, new byte[0])).isInstanceOf(IOException.class);
        assertThatThrownBy(() -> store.create(owner, key, new byte[PrivateDocumentStore.MAX_BYTES + 1]))
            .isInstanceOf(IOException.class);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM private_documents", Integer.class)).isOne();
    }

    @Test void rejectsMetadataChangesCiphertextTamperingAndWrongSecrets() throws Exception {
        String hash = store.create(owner, key, pdf);
        assertThatThrownBy(() -> store.read(owner, key, "0".repeat(64))).isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> new PostgresDocumentStore(jdbc, randomKey()).read(owner, key, hash))
            .isInstanceOf(ResponseStatusException.class);
        String forged = owner + "/" + UUID.randomUUID() + "/original.pdf";
        jdbc.update("UPDATE private_documents SET storage_key=?", forged);
        assertThatThrownBy(() -> store.read(owner, forged, hash)).isInstanceOf(ResponseStatusException.class);
        jdbc.update("UPDATE private_documents SET storage_key=?,ciphertext=?", key, new byte[pdf.length + 16]);
        assertThatThrownBy(() -> store.read(owner, key, hash)).isInstanceOf(ResponseStatusException.class);
        for (String invalid : new String[]{"", "synthetic-invalid!", "YWFh"}) {
            assertThatThrownBy(() -> new PostgresDocumentStore(jdbc, invalid))
                .isInstanceOf(IllegalStateException.class).hasNoCause()
                .hasMessage("PostgreSQL document storage requires a Base64-encoded 32-byte key.");
        }
    }

    @Test void rollsBackWithFailedMetadataTransaction() {
        var transaction = new TransactionTemplate(new DataSourceTransactionManager(database));
        transaction.executeWithoutResult(status -> {
            assertThatCode(() -> store.create(owner, key, pdf)).doesNotThrowAnyException();
            status.setRollbackOnly();
        });
        assertThat(jdbc.queryForObject("SELECT count(*) FROM private_documents", Integer.class)).isZero();
    }

    @Test void certificateUploadAndDownloadRemainOwnerScopedAndImmutable() {
        jdbc.execute("""
            CREATE TABLE certifications (
              id UUID PRIMARY KEY, user_id UUID NOT NULL, archived_at TIMESTAMP, certificate_storage_key VARCHAR(256),
              certificate_file_name VARCHAR(256), certificate_sha256 VARCHAR(64), certificate_size_bytes BIGINT,
              certificate_scan_status VARCHAR(40))
            """);
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO certifications(id,user_id) VALUES (?,?)", id, owner);
        var service = new CertificationVaultService(jdbc, store, bytes ->
            new CertificationMalwareScanner.ScanResult(CertificationMalwareScanner.Verdict.UNAVAILABLE,"NOT_CONFIGURED"));
        var upload = new MockMultipartFile("file","synthetic.pdf","application/pdf",pdf);
        var saved = service.upload(owner, id, upload);
        assertThat(service.download(owner, id).content()).isEqualTo(pdf);
        assertThat(service.download(owner, id).sha256()).isEqualTo(saved.certificateSha256());
        assertThatThrownBy(() -> service.download(other, id)).isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> service.upload(owner, id, upload)).isInstanceOf(ResponseStatusException.class);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM private_documents", Integer.class)).isOne();
    }
}
