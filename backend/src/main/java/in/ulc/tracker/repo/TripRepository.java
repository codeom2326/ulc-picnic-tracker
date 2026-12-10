package in.ulc.tracker.repo;
import in.ulc.tracker.entity.PicnicTrip;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.Optional;
public interface TripRepository extends JpaRepository<PicnicTrip, Long> {
    Optional<PicnicTrip> findByPublicToken(String token);
}
