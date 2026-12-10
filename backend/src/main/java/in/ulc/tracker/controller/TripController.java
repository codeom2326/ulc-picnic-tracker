package in.ulc.tracker.controller;

import in.ulc.tracker.dto.LocationRequest;
import in.ulc.tracker.entity.*;
import in.ulc.tracker.repo.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.*;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.web.bind.annotation.*;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.*;

@RestController
public class TripController {
    private final TripRepository trips;
    private final LocationRepository locations;
    private final SimpMessagingTemplate messaging;
    private final SecureRandom random = new SecureRandom();
    @Value("${app.admin-key}") private String adminKey;

    public TripController(TripRepository trips, LocationRepository locations, SimpMessagingTemplate messaging) {
        this.trips=trips; this.locations=locations; this.messaging=messaging;
    }

    private void checkAdmin(String key) {
        if (key == null || !java.security.MessageDigest.isEqual(
                key.getBytes(java.nio.charset.StandardCharsets.UTF_8),
                adminKey.getBytes(java.nio.charset.StandardCharsets.UTF_8))) {
            throw new org.springframework.web.server.ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid admin key");
        }
    }
    private String token() {
        byte[] bytes = new byte[24]; random.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    @PostMapping("/api/admin/trips")
    public Map<String,Object> create(@RequestHeader(value="X-Admin-Key", required=false) String key,
             @RequestBody(required=false) Map<String,String> body) {
        checkAdmin(key);
        PicnicTrip t = new PicnicTrip();
        t.setTitle(body == null ? "ULC Picnic 2026" : body.getOrDefault("title","ULC Picnic 2026"));
        t.setOrigin(body == null ? "University Law College, Bhubaneswar" : body.getOrDefault("origin","University Law College, Bhubaneswar"));
        t.setDestination(body == null ? "Jahania" : body.getOrDefault("destination","Jahania"));
        t.setPublicToken(token()); t.setStatus("CREATED");
        trips.save(t);
        return tripView(t);
    }

    @PostMapping("/api/admin/trips/{id}/start")
    public Map<String,Object> start(@RequestHeader(value="X-Admin-Key", required=false) String key, @PathVariable Long id) {
        checkAdmin(key); PicnicTrip t = getTrip(id);
        t.setStatus("LIVE"); t.setStartedAt(Instant.now()); trips.save(t);
        return tripView(t);
    }

    @PostMapping("/api/admin/trips/{id}/stop")
    public Map<String,Object> stop(@RequestHeader(value="X-Admin-Key", required=false) String key, @PathVariable Long id) {
        checkAdmin(key); PicnicTrip t = getTrip(id);
        t.setStatus("COMPLETED"); t.setStoppedAt(Instant.now()); trips.save(t);
        return tripView(t);
    }

    @PostMapping("/api/admin/trips/{id}/location")
    public TripLocation updateLocation(@RequestHeader(value="X-Admin-Key", required=false) String key,
             @PathVariable Long id, @RequestBody LocationRequest request) {
        checkAdmin(key);
        if (request.latitude() < -90 || request.latitude() > 90 || request.longitude() < -180 || request.longitude() > 180)
            throw new org.springframework.web.server.ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid coordinates");
        PicnicTrip t=getTrip(id);
        if (!"LIVE".equals(t.getStatus())) throw new org.springframework.web.server.ResponseStatusException(HttpStatus.CONFLICT,"Trip is not live");
        TripLocation loc=locations.save(new TripLocation(id,request.latitude(),request.longitude(),request.speedKph()));
        messaging.convertAndSend("/topic/trips/"+id+"/location", loc);
        return loc;
    }

    @GetMapping("/api/public/trips/{token}")
    public Map<String,Object> publicTrip(@PathVariable String token) {
        PicnicTrip t=trips.findByPublicToken(token).orElseThrow(() ->
                new org.springframework.web.server.ResponseStatusException(HttpStatus.NOT_FOUND));
        Map<String,Object> result=tripView(t);
        result.remove("publicToken");
        return result;
    }

    @GetMapping("/api/public/trips/{token}/location")
    public Object publicLocation(@PathVariable String token) {
        PicnicTrip t=trips.findByPublicToken(token).orElseThrow(() ->
                new org.springframework.web.server.ResponseStatusException(HttpStatus.NOT_FOUND));
        return locations.findTopByTripIdOrderByRecordedAtDesc(t.getId()).orElse(null);
    }

    private PicnicTrip getTrip(Long id) {
        return trips.findById(id).orElseThrow(() ->
                new org.springframework.web.server.ResponseStatusException(HttpStatus.NOT_FOUND,"Trip not found"));
    }
    private Map<String,Object> tripView(PicnicTrip t) {
        Map<String,Object> m=new LinkedHashMap<>();
        m.put("id",t.getId()); m.put("title",t.getTitle()); m.put("origin",t.getOrigin());
        m.put("destination",t.getDestination()); m.put("status",t.getStatus());
        m.put("publicToken",t.getPublicToken()); m.put("createdAt",t.getCreatedAt());
        return m;
    }
}
