package ai.applypilot.bundles;

import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface ApplicationBundleRepository extends JpaRepository<ApplicationBundle, UUID> {
    List<ApplicationBundle> findAllByUserIdOrderByCreatedAtDesc(UUID userId);
    List<ApplicationBundle> findAllByUserIdAndJobIdOrderByCreatedAtDesc(UUID userId, UUID jobId);
    List<ApplicationBundle> findAllByUserIdAndStatusOrderByCreatedAtDesc(UUID userId, String status);
    Optional<ApplicationBundle> findByIdAndUserId(UUID id, UUID userId);
    @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    @org.springframework.data.jpa.repository.Query("select b from ApplicationBundle b where b.id=?1 and b.userId=?2")
    Optional<ApplicationBundle> forChange(UUID id, UUID userId);
    boolean existsByUserIdAndJobId(UUID userId, UUID jobId);
    long countByUserId(UUID userId);
    java.util.Optional<ApplicationBundle> findFirstByUserIdAndJobIdOrderByCreatedAtDesc(UUID userId, UUID jobId);
}
