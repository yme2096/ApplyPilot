package ai.applypilot.jobs;

import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface SavedJobRepository extends JpaRepository<SavedJob, UUID> {
    List<SavedJob> findAllByUserIdOrderBySavedAtDesc(UUID userId);
    List<SavedJob> findAllByUserIdAndStatusOrderBySavedAtDesc(UUID userId, String status);
    Optional<SavedJob> findByIdAndUserId(UUID id, UUID userId);
    long countByUserId(UUID userId);
    long countByUserIdAndStatusAndSourceStartingWith(UUID userId, String status, String source);

    @org.springframework.data.jpa.repository.Query(value = """
        SELECT j.* FROM saved_jobs j WHERE j.user_id=:userId AND j.status='saved'
          AND (j.deadline_at IS NULL OR j.deadline_at > CURRENT_TIMESTAMP)
          AND NOT EXISTS (SELECT 1 FROM application_bundles b WHERE b.user_id=j.user_id AND b.job_id=j.id)
          AND NOT EXISTS (SELECT 1 FROM application_tracking a WHERE a.user_id=j.user_id AND a.job_id=j.id
             AND a.status NOT IN ('SAVED','PREPARING','READY_FOR_REVIEW'))
        ORDER BY j.saved_at DESC LIMIT 100
        """,nativeQuery = true)
    List<SavedJob> findPreparationCandidates(@org.springframework.data.repository.query.Param("userId") UUID userId);

    Optional<SavedJob> findByUserIdAndSourceAndExternalJobId(UUID userId, String source, String externalJobId);
    Optional<SavedJob> findByUserIdAndJobUrl(UUID userId, String jobUrl);
    Optional<SavedJob> findByUserIdAndTitleIgnoreCaseAndCompanyIgnoreCase(UUID userId, String title, String company);
}
