# ULC Picnic Live Tracker — Starter Application

A starter project for tracking the University Law College picnic bus from ULC, Bhubaneswar to Jahania.

## Stack
- Backend: Java 17, Spring Boot 3, Spring Web, Spring Data JPA, PostgreSQL, WebSocket/STOMP
- Frontend: React, Vite, Leaflet, OpenStreetMap
- Admin GPS: browser Geolocation API
- Participants: public tracking URL/token; no app installation required

## Requirements
- Java 17+
- Maven 3.9+
- Node.js 20+
- PostgreSQL 14+

## 1. Start PostgreSQL
Create a database named `ulc_tracker`, then set environment variables:

```bash
export DB_URL=jdbc:postgresql://localhost:5432/ulc_tracker
export DB_USERNAME=postgres
export DB_PASSWORD=your_password
export ADMIN_KEY=change-this-admin-key
```

Or use your own PostgreSQL service. For local testing, `spring.jpa.hibernate.ddl-auto=update` creates the starter tables.

## 2. Run backend

```bash
cd backend
mvn spring-boot:run
```

Backend: `http://localhost:8080`

The admin API uses `X-Admin-Key`. Set the same value in the frontend `.env` file.

## 3. Run frontend

```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

Frontend: `http://localhost:5173`

Edit `.env`:
```env
VITE_API_BASE=http://localhost:8080
VITE_ADMIN_KEY=change-this-admin-key
```

## 4. First trip
1. Open the frontend and select **Admin**.
2. Create a trip. The starter defaults to ULC → Jahania.
3. Start tracking and allow location access.
4. Keep the admin tracking page open, with GPS and internet enabled.
5. Copy the participant link and open it on another phone.

## Important production work before public launch
This is a development starter, not a production-hardened deployment:
- Replace the shared `ADMIN_KEY` with individual admin accounts and proper authentication/authorization.
- Serve over HTTPS; browser geolocation requires a secure context.
- Add rate limiting, input validation, audit logs, retention policies and monitoring.
- Restrict CORS to your deployed frontend domain.
- Mobile browsers may pause GPS in the background. Keep the tracking page visible; use a native app if uninterrupted background tracking is essential.
- ETA is not calculated in this starter. It displays GPS coordinates and last update time.
- Public trip tokens are secrets: do not publish admin endpoints or expose the admin key.

## API overview
- `POST /api/admin/trips` — create trip (admin key)
- `POST /api/admin/trips/{id}/start` — start trip (admin key)
- `POST /api/admin/trips/{id}/location` — upload GPS (admin key)
- `POST /api/admin/trips/{id}/stop` — stop trip (admin key)
- `GET /api/public/trips/{token}` — public trip information
- `GET /api/public/trips/{token}/location` — latest public location
- WebSocket STOMP endpoint: `/ws`; subscribe to `/topic/trips/{tripId}/location`

## Railway deployment outline
Deploy backend and frontend as separate services. Add a Railway PostgreSQL service and configure:
- Backend: `DB_URL`, `DB_USERNAME`, `DB_PASSWORD`, `ADMIN_KEY`, `FRONTEND_ORIGIN`
- Frontend: `VITE_API_BASE`, `VITE_ADMIN_KEY` (do not use this shared-key approach in production)

For Railway PostgreSQL, use the JDBC URL format:
`jdbc:postgresql://HOST:PORT/DATABASE`

The frontend's `VITE_API_BASE` must point to the deployed backend URL. Configure the backend CORS origin to the deployed frontend URL.
