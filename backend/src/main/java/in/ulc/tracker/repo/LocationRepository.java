package in.ulc.tracker.repo;
import in.ulc.tracker.entity.TripLocation;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.Optional;
public interface LocationRepository extends JpaRepository<TripLocation, Long> {
    Optional<TripLocation> findTopByTripIdOrderByRecordedAtDesc(Long tripId);
}
