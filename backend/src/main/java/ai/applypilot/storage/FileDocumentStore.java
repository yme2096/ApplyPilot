package ai.applypilot.storage;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.UUID;

@Component
@ConditionalOnProperty(name="app.documents.mode", havingValue="filesystem", matchIfMissing=true)
public class FileDocumentStore extends PrivateDocumentStore {
    private final Path root;

    public FileDocumentStore(@Value("${app.upload-dir}") String dir) {
        root = Path.of(dir).toAbsolutePath().normalize();
    }

    @Override protected void writeNew(UUID owner, String key, String hash, byte[] bytes) throws IOException {
        Files.createDirectories(root);
        Path target = checkedPath(key);
        Files.createDirectories(target.getParent());
        Files.write(target, bytes, StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE);
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override public void afterCompletion(int status) {
                    if (status == STATUS_ROLLED_BACK) {
                        try { Files.deleteIfExists(checkedPath(key)); } catch (IOException ignored) { }
                    }
                }
            });
        }
    }

    @Override protected byte[] load(UUID owner, String key, String hash) throws IOException {
        Path file = checkedPath(key);
        try (var input = Files.newInputStream(file, LinkOption.NOFOLLOW_LINKS)) {
            return input.readNBytes(MAX_BYTES + 1);
        }
    }

    private Path checkedPath(String key) throws IOException {
        Path path = root.toRealPath();
        for (String segment : key.split("/")) {
            path = path.resolve(segment);
            if (Files.isSymbolicLink(path)) throw new IOException("Document unavailable.");
        }
        return path;
    }
}
