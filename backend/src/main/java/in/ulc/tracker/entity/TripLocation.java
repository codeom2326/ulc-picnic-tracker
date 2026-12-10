package in.ulc.tracker.entity;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "trip_locations", indexes = @Index(name="idx_trip_recorded", columnList="tripId, recordedAt"))
public class TripLocation {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(nullable=false) private Long tripId;
    @Column(nullable=false) private double latitude;
    @Column(nullable=false) private double longitude;
    private Double speedKph;
    @Column(nullable=false) private Instant recordedAt = Instant.now();

    public TripLocation() {}
    public TripLocation(Long tripId, double lat, double lon, Double speedKph) {
        this.tripId=tripId; this.latitude=lat; this.longitude=lon; this.speedKph=speedKph;
    }
    public Long getId(){ return id; }
    public Long getTripId(){ return tripId; }
    public double getLatitude(){ return latitude; }
    public double getLongitude(){ return longitude; }
    public Double getSpeedKph(){ return speedKph; }
    public Instant getRecordedAt(){ return recordedAt; }
}
