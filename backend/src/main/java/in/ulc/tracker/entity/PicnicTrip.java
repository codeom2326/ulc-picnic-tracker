package in.ulc.tracker.entity;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "picnic_trips")
public class PicnicTrip {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    private String title;
    private String origin;
    private String destination;
    @Column(nullable = false, unique = true, length = 64)
    private String publicToken;
    private String status = "CREATED";
    private Instant createdAt = Instant.now();
    private Instant startedAt;
    private Instant stoppedAt;

    public Long getId(){ return id; }
    public String getTitle(){ return title; }
    public void setTitle(String v){ title=v; }
    public String getOrigin(){ return origin; }
    public void setOrigin(String v){ origin=v; }
    public String getDestination(){ return destination; }
    public void setDestination(String v){ destination=v; }
    public String getPublicToken(){ return publicToken; }
    public void setPublicToken(String v){ publicToken=v; }
    public String getStatus(){ return status; }
    public void setStatus(String v){ status=v; }
    public Instant getCreatedAt(){ return createdAt; }
    public Instant getStartedAt(){ return startedAt; }
    public void setStartedAt(Instant v){ startedAt=v; }
    public Instant getStoppedAt(){ return stoppedAt; }
    public void setStoppedAt(Instant v){ stoppedAt=v; }
}
