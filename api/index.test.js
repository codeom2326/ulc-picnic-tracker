import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler } from './index.js';

function makeFakePool() {
  const trips = [];
  const locations = [];
  const viewers = [];
  const messages = [];
  const attendance = [];
  let budgetRow = null;
  const expenses = [];
  const members = [];
  let tripSeq = 1;
  let locSeq = 1;
  let msgSeq = 1;
  let attSeq = 1;
  let expSeq = 1;
  let memberSeq = 1;

  return {
    async query(sql, params = []) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized === 'SELECT 1') {
        return { rows: [{ '?column?': 1 }], rowCount: 1 };
      }
      if (normalized.startsWith('INSERT INTO picnic_trips')) {
        const [title, origin, destination, public_token] = params;
        const row = {
          id: tripSeq++,
          title,
          origin,
          destination,
          public_token,
          status: 'CREATED',
          created_at: new Date().toISOString(),
          started_at: null,
          stopped_at: null,
          members_seeded: false,
        };
        trips.push(row);
        return { rows: [row], rowCount: 1 };
      }
      if (normalized.startsWith('UPDATE picnic_trips SET members_seeded = TRUE')) {
        const trip = trips.find((t) => t.id === params[0] && !t.members_seeded);
        if (!trip) return { rows: [], rowCount: 0 };
        trip.members_seeded = true;
        return { rows: [{ id: trip.id }], rowCount: 1 };
      }
      if (normalized === 'SELECT student_name FROM trip_attendance WHERE trip_id = $1') {
        const rows = attendance
          .filter((a) => a.trip_id === params[0])
          .map((a) => ({ student_name: a.student_name }));
        return { rows, rowCount: rows.length };
      }
      if (normalized.startsWith('UPDATE picnic_trips SET status = \'LIVE\'')) {
        const trip = trips.find((t) => t.id === params[0]);
        if (!trip) return { rows: [], rowCount: 0 };
        trip.status = 'LIVE';
        trip.started_at = new Date().toISOString();
        return { rows: [trip], rowCount: 1 };
      }
      if (
        normalized.startsWith("UPDATE picnic_trips SET status = 'COMPLETED', stopped_at = NOW() WHERE status = 'LIVE' AND id <> $1") ||
        normalized.startsWith("UPDATE picnic_trips SET status = 'COMPLETED', stopped_at = NOW() WHERE status = 'LIVE' AND id < $1")
      ) {
        const isLt = normalized.includes('id < $1');
        let count = 0;
        for (const t of trips) {
          if (t.status === 'LIVE' && (isLt ? t.id < params[0] : t.id !== params[0])) {
            t.status = 'COMPLETED';
            t.stopped_at = new Date().toISOString();
            count++;
          }
        }
        return { rows: [], rowCount: count };
      }
      if (normalized.startsWith("UPDATE picnic_trips SET status = 'COMPLETED'")) {
        const trip = trips.find((t) => t.id === params[0]);
        if (!trip) return { rows: [], rowCount: 0 };
        trip.status = 'COMPLETED';
        trip.stopped_at = new Date().toISOString();
        return { rows: [trip], rowCount: 1 };
      }
      if (normalized === 'SELECT id, status FROM picnic_trips WHERE id = $1' || normalized === 'SELECT id FROM picnic_trips WHERE id = $1') {
        const trip = trips.find((t) => t.id === params[0]);
        return { rows: trip ? [trip] : [], rowCount: trip ? 1 : 0 };
      }
      if (normalized.startsWith('INSERT INTO trip_viewers')) {
        const [trip_id, viewer_id, name] = params;
        const existing = viewers.find((v) => v.trip_id === trip_id && v.viewer_id === viewer_id);
        if (existing) {
          existing.name = name;
          existing.last_seen_at = new Date().toISOString();
          return { rows: [existing], rowCount: 1 };
        }
        const row = { trip_id, viewer_id, name, last_seen_at: new Date().toISOString() };
        viewers.push(row);
        return { rows: [row], rowCount: 1 };
      }
      if (normalized.startsWith('SELECT viewer_id, name, last_seen_at FROM trip_viewers')) {
        const rows = viewers.filter((v) => v.trip_id === params[0]).reverse();
        return { rows, rowCount: rows.length };
      }
      if (normalized.startsWith('INSERT INTO trip_messages')) {
        const [trip_id, author_name, body] = params;
        const author_role = normalized.includes("'admin'") ? 'admin' : 'participant';
        const row = {
          id: msgSeq++,
          trip_id,
          author_name,
          author_role,
          body,
          created_at: new Date().toISOString(),
        };
        messages.push(row);
        return { rows: [row], rowCount: 1 };
      }
      if (normalized.startsWith('SELECT id, trip_id, author_name, author_role, body, created_at FROM (')) {
        const rows = messages.slice(-50);
        return { rows, rowCount: rows.length };
      }
      if (normalized.startsWith('DELETE FROM trip_messages')) {
        const idx = messages.findIndex((m) => m.id === params[0]);
        if (idx === -1) return { rows: [], rowCount: 0 };
        const [removed] = messages.splice(idx, 1);
        return { rows: [{ id: removed.id }], rowCount: 1 };
      }
      if (normalized.startsWith('INSERT INTO trip_attendance')) {
        const [trip_id, student_name, pickup_point, status] = params;
        const row = {
          id: attSeq++,
          trip_id,
          student_name,
          pickup_point,
          status,
          boarded_at: status === 'BOARDED' ? new Date().toISOString() : null,
          created_at: new Date().toISOString(),
        };
        attendance.push(row);
        return { rows: [row], rowCount: 1 };
      }
      if (normalized.startsWith('SELECT id, trip_id, student_name, pickup_point, status, boarded_at, created_at FROM trip_attendance')) {
        const rows = attendance.filter((a) => a.trip_id === params[0]);
        return { rows, rowCount: rows.length };
      }
      if (normalized.startsWith('UPDATE trip_attendance SET status = $2')) {
        const [tripId, nextStatus] = params;
        for (const row of attendance) {
          if (row.trip_id === tripId) {
            row.status = nextStatus;
            row.boarded_at = nextStatus === 'BOARDED' ? row.boarded_at || new Date().toISOString() : null;
          }
        }
        return { rows: [], rowCount: 0 };
      }
      if (normalized.startsWith('UPDATE trip_attendance SET status =')) {
        const row = attendance.find((a) => a.id === params[0] && a.trip_id === params[1]);
        if (!row) return { rows: [], rowCount: 0 };
        row.status = row.status === 'BOARDED' ? 'WAITING' : 'BOARDED';
        row.boarded_at = row.status === 'BOARDED' ? new Date().toISOString() : null;
        return { rows: [row], rowCount: 1 };
      }
      if (normalized.startsWith('DELETE FROM trip_attendance WHERE trip_id = $1 AND LOWER(student_name)')) {
        const [tripId, name] = params;
        for (let i = attendance.length - 1; i >= 0; i--) {
          if (attendance[i].trip_id === tripId && attendance[i].student_name.toLowerCase() === String(name).toLowerCase()) {
            attendance.splice(i, 1);
          }
        }
        return { rows: [], rowCount: 0 };
      }
      if (normalized.startsWith('DELETE FROM trip_attendance')) {
        const idx = attendance.findIndex((a) => a.id === params[0] && a.trip_id === params[1]);
        if (idx === -1) return { rows: [], rowCount: 0 };
        const [removed] = attendance.splice(idx, 1);
        return { rows: [{ id: removed.id }], rowCount: 1 };
      }
      if (normalized.startsWith('INSERT INTO trip_locations')) {
        const [trip_id, latitude, longitude, speed_kph] = params;
        const row = {
          id: locSeq++,
          trip_id,
          latitude,
          longitude,
          speed_kph,
          recorded_at: new Date().toISOString(),
        };
        locations.push(row);
        return { rows: [row], rowCount: 1 };
      }
      if (normalized.startsWith("SELECT id FROM picnic_trips WHERE status = 'LIVE' AND id <> $1")) {
        const found = trips.find((t) => t.status === 'LIVE' && t.id !== params[0]);
        return { rows: found ? [{ id: found.id }] : [], rowCount: found ? 1 : 0 };
      }
      if (normalized.startsWith("SELECT * FROM picnic_trips WHERE status = 'LIVE'")) {
        const liveTrips = trips.filter((t) => t.status === 'LIVE');
        const latest = liveTrips[liveTrips.length - 1];
        return { rows: latest ? [latest] : [], rowCount: latest ? 1 : 0 };
      }
      if (
        normalized.startsWith('SELECT * FROM picnic_trips ORDER BY (status =') ||
        normalized.startsWith('SELECT id FROM picnic_trips ORDER BY (status =')
      ) {
        const sorted = [...trips].sort((a, b) => {
          if (a.status === 'LIVE' && b.status !== 'LIVE') return -1;
          if (b.status === 'LIVE' && a.status !== 'LIVE') return 1;
          return b.id - a.id;
        });
        return { rows: sorted.slice(0, 1), rowCount: sorted.length ? 1 : 0 };
      }
      if (normalized === 'SELECT * FROM picnic_trips WHERE public_token = $1') {
        const trip = trips.find((t) => t.public_token === params[0]);
        return { rows: trip ? [trip] : [], rowCount: trip ? 1 : 0 };
      }
      if (normalized === 'SELECT id FROM picnic_trips WHERE public_token = $1') {
        const trip = trips.find((t) => t.public_token === params[0]);
        return { rows: trip ? [{ id: trip.id }] : [], rowCount: trip ? 1 : 0 };
      }
      if (normalized.startsWith('SELECT id, trip_id, latitude, longitude, speed_kph, recorded_at FROM (')) {
        const tripLocs = locations.filter((l) => l.trip_id === params[0]).slice(-200);
        return { rows: tripLocs, rowCount: tripLocs.length };
      }
      if (
        normalized.startsWith('SELECT * FROM trip_locations WHERE trip_id = $1') ||
        normalized.startsWith('SELECT latitude, longitude, recorded_at FROM trip_locations WHERE trip_id = $1')
      ) {
        const tripLocs = locations.filter((l) => l.trip_id === params[0]);
        const latest = tripLocs[tripLocs.length - 1];
        return { rows: latest ? [latest] : [], rowCount: latest ? 1 : 0 };
      }
      if (normalized.startsWith('INSERT INTO picnic_budget')) {
        if (!budgetRow) {
          budgetRow = {
            id: 1,
            total_collection: 19800,
            target_budget: 19800,
            member_count: 22,
            seeded: false,
            members_seeded: false,
            updated_at: new Date().toISOString(),
          };
        }
        return { rows: [], rowCount: 0 };
      }
      if (normalized.startsWith('UPDATE picnic_budget SET seeded = TRUE')) {
        if (!budgetRow || budgetRow.seeded) return { rows: [], rowCount: 0 };
        budgetRow.seeded = true;
        return { rows: [{ id: 1 }], rowCount: 1 };
      }
      if (normalized.startsWith('UPDATE picnic_budget SET members_seeded = TRUE')) {
        if (!budgetRow || budgetRow.members_seeded) return { rows: [], rowCount: 0 };
        budgetRow.members_seeded = true;
        return { rows: [{ id: 1 }], rowCount: 1 };
      }
      if (normalized === 'SELECT id FROM picnic_members LIMIT 1') {
        return { rows: members.slice(0, 1).map((m) => ({ id: m.id })), rowCount: members.length ? 1 : 0 };
      }
      if (normalized.startsWith('INSERT INTO picnic_members')) {
        const [name, feeAmount, foodPref] = params;
        const nowIso = new Date().toISOString();
        const row = {
          id: memberSeq++,
          name,
          fee_amount: feeAmount,
          food_preference: foodPref || 'UNSET',
          updated_at: nowIso,
          created_at: nowIso,
        };
        members.push(row);
        return { rows: [row], rowCount: 1 };
      }
      if (normalized.startsWith('SELECT id, name, fee_amount, food_preference, updated_at, created_at FROM picnic_members')) {
        return { rows: [...members], rowCount: members.length };
      }
      if (normalized.startsWith('SELECT COALESCE(SUM(fee_amount), 0) AS total_collection')) {
        const total = members.reduce((s, m) => s + m.fee_amount, 0);
        return { rows: [{ total_collection: total, member_count: members.length }], rowCount: 1 };
      }
      if (normalized.startsWith('SELECT id, name, food_preference FROM picnic_members WHERE id = $1')) {
        const m = members.find((x) => x.id === params[0]);
        return { rows: m ? [m] : [], rowCount: m ? 1 : 0 };
      }
      if (normalized.startsWith('UPDATE picnic_members SET food_preference =')) {
        const [foodPreference, id] = params;
        const m = members.find((x) => x.id === id);
        if (!m) return { rows: [], rowCount: 0 };
        m.food_preference = foodPreference;
        m.updated_at = new Date().toISOString();
        return { rows: [m], rowCount: 1 };
      }
      if (normalized.startsWith('UPDATE picnic_members SET fee_amount =')) {
        const [feeAmount, id] = params;
        const m = members.find((x) => x.id === id);
        if (!m) return { rows: [], rowCount: 0 };
        m.fee_amount = feeAmount;
        m.updated_at = new Date().toISOString();
        return { rows: [m], rowCount: 1 };
      }
      if (normalized.startsWith('DELETE FROM picnic_members')) {
        const idx = members.findIndex((m) => m.id === params[0]);
        if (idx === -1) return { rows: [], rowCount: 0 };
        const [removed] = members.splice(idx, 1);
        return { rows: [removed], rowCount: 1 };
      }
      if (normalized.startsWith('UPDATE picnic_budget SET total_collection = $1, member_count = $2')) {
        const [totalCollection, memberCount] = params;
        budgetRow.total_collection = totalCollection;
        budgetRow.member_count = memberCount;
        budgetRow.updated_at = new Date().toISOString();
        return { rows: [budgetRow], rowCount: 1 };
      }
      if (normalized === 'SELECT id FROM picnic_expenses LIMIT 1') {
        return { rows: expenses.slice(0, 1).map((e) => ({ id: e.id })), rowCount: expenses.length ? 1 : 0 };
      }
      if (normalized.startsWith('INSERT INTO picnic_expenses')) {
        const [title, category, amount, status] = params;
        const row = {
          id: expSeq++,
          title,
          category,
          amount,
          status,
          spent_at: new Date().toISOString(),
        };
        expenses.push(row);
        return { rows: [row], rowCount: 1 };
      }
      if (normalized.startsWith('SELECT id, total_collection, target_budget, member_count, updated_at FROM picnic_budget')) {
        return { rows: budgetRow ? [budgetRow] : [], rowCount: budgetRow ? 1 : 0 };
      }
      if (normalized.startsWith('SELECT id, title, category, amount, status, spent_at FROM picnic_expenses')) {
        const rows = [...expenses].reverse();
        return { rows, rowCount: rows.length };
      }
      if (normalized.startsWith('UPDATE picnic_budget SET total_collection =')) {
        const [totalCollection, targetBudget, memberCount] = params;
        budgetRow.total_collection = totalCollection;
        budgetRow.target_budget = targetBudget;
        budgetRow.member_count = memberCount;
        budgetRow.updated_at = new Date().toISOString();
        return { rows: [budgetRow], rowCount: 1 };
      }
      if (normalized.startsWith('DELETE FROM picnic_expenses')) {
        const idx = expenses.findIndex((e) => e.id === params[0]);
        if (idx === -1) return { rows: [], rowCount: 0 };
        const [removed] = expenses.splice(idx, 1);
        return { rows: [{ id: removed.id }], rowCount: 1 };
      }
      throw new Error(`Unexpected SQL in mock: ${normalized}`);
    },
  };
}

async function invoke(handler, { method = 'GET', url, headers = {}, body } = {}) {
  let statusCode = 200;
  let payload;
  const outHeaders = {};
  const req = { method, url, headers, body };
  const res = {
    setHeader(k, v) {
      outHeaders[k.toLowerCase()] = v;
    },
    status(code) {
      statusCode = code;
      return this;
    },
    json(data) {
      payload = data;
      return this;
    },
    end() {
      return this;
    },
  };
  await handler(req, res);
  return { status: statusCode, headers: outHeaders, data: payload };
}

test('full trip lifecycle via Vercel API handler', async () => {
  process.env.ADMIN_KEY = 'test-secret';
  let fakeNowMs = Date.parse('2026-12-11T07:00:00.000Z'); // 12:30 PM IST (before midnight freeze)
  const pool = makeFakePool();
  const handler = createHandler({
    getPool: () => pool,
    ensureSchema: async () => {},
    now: () => fakeNowMs,
  });

  // 1. Health check
  const health = await invoke(handler, { url: '/api/index.js?route=health' });
  assert.equal(health.status, 200);
  assert.equal(health.data.ok, true);

  // 2. Unauthorized create rejected
  const unauth = await invoke(handler, {
    method: 'POST',
    url: '/api/index.js?route=admin/trips',
    body: {},
  });
  assert.equal(unauth.status, 401);

  // 3. Create trip
  const created = await invoke(handler, {
    method: 'POST',
    url: '/api/index.js?route=admin/trips',
    headers: { 'x-admin-key': 'test-secret' },
    body: { title: 'Test Picnic', origin: 'ULC', destination: 'Jahania' },
  });
  assert.equal(created.status, 200);
  assert.equal(created.data.status, 'CREATED');
  assert.ok(created.data.publicToken);

  const { id, publicToken } = created.data;

  // 4. Location upload before start returns 409
  const preStartLoc = await invoke(handler, {
    method: 'POST',
    url: `/api/index.js?route=admin/trips/${id}/location`,
    headers: { 'x-admin-key': 'test-secret' },
    body: { latitude: 20.2961, longitude: 85.8245 },
  });
  assert.equal(preStartLoc.status, 409);

  // 5. Start trip
  const started = await invoke(handler, {
    method: 'POST',
    url: `/api/index.js?route=admin/trips/${id}/start`,
    headers: { 'x-admin-key': 'test-secret' },
  });
  assert.equal(started.status, 200);
  assert.equal(started.data.status, 'LIVE');

  // 6. Upload invalid coordinates returns 400
  const badLoc = await invoke(handler, {
    method: 'POST',
    url: `/api/index.js?route=admin/trips/${id}/location`,
    headers: { 'x-admin-key': 'test-secret' },
    body: { latitude: 120, longitude: 85 },
  });
  assert.equal(badLoc.status, 400);

  // 7. Upload valid location
  const okLoc = await invoke(handler, {
    method: 'POST',
    url: `/api/index.js?route=admin/trips/${id}/location`,
    headers: { 'x-admin-key': 'test-secret' },
    body: { latitude: 20.2961, longitude: 85.8245, speedKph: 42.5 },
  });
  assert.equal(okLoc.status, 200);
  assert.equal(okLoc.data.latitude, 20.2961);

  // 8. Public trip endpoint omits publicToken
  const pubTrip = await invoke(handler, {
    url: `/api/index.js?route=public/trips/${publicToken}`,
  });
  assert.equal(pubTrip.status, 200);
  assert.equal(pubTrip.data.publicToken, undefined);
  assert.equal(pubTrip.data.status, 'LIVE');

  // 9. Public location returns latest coordinates
  const pubLoc = await invoke(handler, {
    url: `/api/index.js?route=public/trips/${publicToken}/location`,
  });
  assert.equal(pubLoc.status, 200);
  assert.equal(pubLoc.data.longitude, 85.8245);

  // 9b. Second location + combined /live feed returns trail + latest location
  const okLoc2 = await invoke(handler, {
    method: 'POST',
    url: `/api/index.js?route=admin/trips/${id}/location`,
    headers: { 'x-admin-key': 'test-secret' },
    body: { latitude: 20.301, longitude: 85.831, speedKph: 50 },
  });
  assert.equal(okLoc2.status, 200);

  const live = await invoke(handler, {
    url: `/api/index.js?route=public/trips/${publicToken}/live`,
  });
  assert.equal(live.status, 200);
  assert.equal(live.data.trip.publicToken, undefined);
  assert.equal(live.data.location.latitude, 20.301);
  assert.equal(live.data.trail.length, 2);
  assert.equal(live.data.trail[0].latitude, 20.2961);
  assert.equal(live.data.trail[1].latitude, 20.301);

  // 9c. Traccar Client GET/POST & OwnTracks HTTP mode background updates
  const badBg = await invoke(handler, {
    method: 'POST',
    url: `/api/index.js?route=bg/traccar/${id}/wrong-key&lat=20.305&lon=85.835`,
  });
  assert.equal(badBg.status, 401);

  const traccarRes = await invoke(handler, {
    method: 'POST',
    url: `/api/index.js?route=bg/traccar/${id}/test-secret&id=bus1&lat=20.305&lon=85.835&speed=20`,
  });
  assert.equal(traccarRes.status, 200);
  assert.equal(traccarRes.data.ok, true);
  assert.equal(traccarRes.data.location.latitude, 20.305);
  assert.ok(Math.abs(traccarRes.data.location.speedKph - 37.04) < 0.01);

  const otPing = await invoke(handler, {
    method: 'POST',
    url: `/api/index.js?route=bg/owntracks/${id}/test-secret`,
    body: { _type: 'transition', event: 'enter' },
  });
  assert.equal(otPing.status, 200);
  assert.deepEqual(otPing.data, []);

  const otLoc = await invoke(handler, {
    method: 'POST',
    url: `/api/index.js?route=bg/owntracks/${id}/test-secret`,
    body: { _type: 'location', lat: 20.312, lon: 85.842, vel: 48 },
  });
  assert.equal(otLoc.status, 200);
  assert.deepEqual(otLoc.data, []);

  const liveAfterBg = await invoke(handler, {
    url: `/api/index.js?route=public/trips/${publicToken}/live`,
  });
  assert.equal(liveAfterBg.status, 200);
  assert.equal(liveAfterBg.data.location.latitude, 20.312);
  assert.equal(liveAfterBg.data.location.speedKph, 48);
  assert.equal(liveAfterBg.data.trail.length, 4);

  // 9d. Automatic Haversine speed fallback when speedKph is null
  pool._locations = undefined;
  const speedFallbackTrip = await invoke(handler, {
    method: 'POST',
    url: '/api/index.js?route=admin/trips',
    headers: { 'x-admin-key': 'test-secret' },
    body: {},
  });
  const sId = speedFallbackTrip.data.id;
  await invoke(handler, {
    method: 'POST',
    url: `/api/index.js?route=admin/trips/${sId}/start`,
    headers: { 'x-admin-key': 'test-secret' },
  });
  const origQuery = pool.query.bind(pool);
  let customFirstRecorded = new Date(Date.now() - 10000).toISOString();
  await invoke(handler, {
    method: 'POST',
    url: `/api/index.js?route=admin/trips/${sId}/location`,
    headers: { 'x-admin-key': 'test-secret' },
    body: { latitude: 20.300, longitude: 85.820 },
  });
  pool.query = async (sql, params) => {
    const res = await origQuery(sql, params);
    if (sql.includes('SELECT latitude, longitude, recorded_at')) {
      return {
        rows: [{ ...res.rows[0], recorded_at: customFirstRecorded }],
        rowCount: res.rowCount,
      };
    }
    return res;
  };
  const secondFix = await invoke(handler, {
    method: 'POST',
    url: `/api/index.js?route=admin/trips/${sId}/location`,
    headers: { 'x-admin-key': 'test-secret' },
    body: { latitude: 20.301, longitude: 85.820 },
  });
  assert.equal(secondFix.status, 200);
  assert.ok(secondFix.data.speedKph > 35 && secondFix.data.speedKph < 45);
  pool.query = origQuery;

  // Starting sId completed trip id and signals newerLiveAvailable on old token
  const oldTripLive = await invoke(handler, {
    url: `/api/index.js?route=public/trips/${publicToken}/live`,
  });
  assert.equal(oldTripLive.status, 200);
  assert.equal(oldTripLive.data.trip.status, 'COMPLETED');
  assert.equal(oldTripLive.data.newerLiveAvailable, true);

  // Re-activate trip id for remaining assertions
  await invoke(handler, {
    method: 'POST',
    url: `/api/index.js?route=admin/trips/${id}/start`,
    headers: { 'x-admin-key': 'test-secret' },
  });

  // 9e. Traccar Client v9+ JSON payload (coords.speed in m/s -> km/h)
  const traccarV9 = await invoke(handler, {
    method: 'POST',
    url: `/api/index.js?route=bg/traccar/${id}/test-secret`,
    body: {
      device_id: 'bus-phone',
      location: {
        timestamp: new Date().toISOString(),
        coords: {
          latitude: 20.315,
          longitude: 85.845,
          speed: 12.5,
        },
      },
    },
  });
  assert.equal(traccarV9.status, 200);
  assert.equal(traccarV9.data.ok, true);
  assert.equal(traccarV9.data.location.latitude, 20.315);
  assert.equal(traccarV9.data.location.speedKph, 45);

  // 9f. Participant viewer presence tracking & admin viewers list
  const unauthViewers = await invoke(handler, {
    url: `/api/index.js?route=admin/trips/${id}/viewers`,
  });
  assert.equal(unauthViewers.status, 401);

  await invoke(handler, {
    url: `/api/index.js?route=public/trips/${publicToken}/live&viewerId=v1&viewerName=Rahul`,
  });
  await invoke(handler, {
    url: `/api/index.js?route=public/trips/${publicToken}/live&viewerId=v2&viewerName=Priya`,
  });
  await invoke(handler, {
    url: `/api/index.js?route=public/trips/${publicToken}/live&viewerId=v1&viewerName=Rahul%20M`,
  });

  const viewersRes = await invoke(handler, {
    url: `/api/index.js?route=admin/trips/${id}/viewers`,
    headers: { 'x-admin-key': 'test-secret' },
  });
  assert.equal(viewersRes.status, 200);
  assert.equal(viewersRes.data.total, 2);
  assert.equal(viewersRes.data.activeCount, 2);
  assert.equal(viewersRes.data.viewers[0].name, 'Priya');
  assert.equal(viewersRes.data.viewers[1].name, 'Rahul M');

  // 9g. Public active live preview endpoint records viewer name & returns active trip without publicToken
  const unauthActiveAdmin = await invoke(handler, {
    url: '/api/index.js?route=admin/trips/active',
  });
  assert.equal(unauthActiveAdmin.status, 401);

  const activeAdmin = await invoke(handler, {
    url: '/api/index.js?route=admin/trips/active',
    headers: { 'x-admin-key': 'test-secret' },
  });
  assert.equal(activeAdmin.status, 200);
  assert.equal(activeAdmin.data.status, 'LIVE');
  assert.ok(activeAdmin.data.publicToken);

  const activePreview = await invoke(handler, {
    url: '/api/index.js?route=public/trips/active/live&viewerId=v3&viewerName=Sneha',
  });
  assert.equal(activePreview.status, 200);
  assert.equal(activePreview.data.trip.status, 'LIVE');
  assert.equal(activePreview.data.trip.publicToken, undefined);
  assert.ok(activePreview.data.location);

  const viewersAfterPreview = await invoke(handler, {
    url: `/api/index.js?route=admin/trips/${activeAdmin.data.id}/viewers`,
    headers: { 'x-admin-key': 'test-secret' },
  });
  assert.equal(viewersAfterPreview.status, 200);
  assert.ok(viewersAfterPreview.data.viewers.some((v) => v.name === 'Sneha'));

  // 9h. Admin messages, visitor comments, and boarding attendance (including Pipili flyover)
  const adminMsg = await invoke(handler, {
    method: 'POST',
    url: `/api/index.js?route=admin/trips/${id}/messages`,
    headers: { 'x-admin-key': 'test-secret' },
    body: { body: 'Picking up 2 students near Pipili flyover' },
  });
  assert.equal(adminMsg.status, 200);
  assert.equal(adminMsg.data.authorRole, 'admin');

  const visitorComment = await invoke(handler, {
    method: 'POST',
    url: `/api/index.js?route=public/trips/${publicToken}/messages`,
    body: { authorName: 'Rahul M', body: 'We are waiting at Pipili flyover!' },
  });
  assert.equal(visitorComment.status, 200);
  assert.equal(visitorComment.data.authorRole, 'participant');

  const att1 = await invoke(handler, {
    method: 'POST',
    url: `/api/index.js?route=admin/trips/${id}/attendance`,
    headers: { 'x-admin-key': 'test-secret' },
    body: { studentName: 'Aarav', pickupPoint: 'ULC Campus', status: 'BOARDED' },
  });
  assert.equal(att1.status, 200);
  assert.equal(att1.data.status, 'BOARDED');

  const att2 = await invoke(handler, {
    method: 'POST',
    url: `/api/index.js?route=admin/trips/${id}/attendance`,
    headers: { 'x-admin-key': 'test-secret' },
    body: { studentName: 'Kiran', pickupPoint: 'Pipili Flyover', status: 'WAITING' },
  });
  assert.equal(att2.status, 200);
  assert.equal(att2.data.status, 'WAITING');

  const toggledAtt2 = await invoke(handler, {
    method: 'POST',
    url: `/api/index.js?route=admin/trips/${id}/attendance/${att2.data.id}/toggle`,
    headers: { 'x-admin-key': 'test-secret' },
  });
  assert.equal(toggledAtt2.status, 200);
  assert.equal(toggledAtt2.data.status, 'BOARDED');

  const liveExtras = await invoke(handler, {
    url: `/api/index.js?route=public/trips/${publicToken}/live`,
  });
  assert.equal(liveExtras.status, 200);
  assert.equal(liveExtras.data.messages.length, 2);
  assert.equal(liveExtras.data.attendance.length, 24);
  assert.ok(liveExtras.data.attendance.some((a) => a.studentName === 'Om'));
  assert.ok(liveExtras.data.attendance.some((a) => a.studentName === 'Rahul Sharma'));
  assert.ok(liveExtras.data.attendance.some((a) => a.studentName === 'Aarav'));
  assert.ok(liveExtras.data.attendance.some((a) => a.studentName === 'Kiran' && a.status === 'BOARDED'));

  const markAllRes = await invoke(handler, {
    method: 'POST',
    url: `/api/index.js?route=admin/trips/${id}/attendance/mark-all`,
    headers: { 'x-admin-key': 'test-secret' },
    body: { status: 'BOARDED' },
  });
  assert.equal(markAllRes.status, 200);
  assert.equal(markAllRes.data.attendance.length, 24);
  assert.ok(markAllRes.data.attendance.every((a) => a.status === 'BOARDED'));

  // 10. Stop trip & confirm latest trip endpoint still returns it for Admin attendance control
  const stopped = await invoke(handler, {
    method: 'POST',
    url: `/api/index.js?route=admin/trips/${id}/stop`,
    headers: { 'x-admin-key': 'test-secret' },
  });
  assert.equal(stopped.status, 200);
  assert.equal(stopped.data.status, 'COMPLETED');

  const latestAfterStop = await invoke(handler, {
    url: '/api/index.js?route=admin/trips/latest',
    headers: { 'x-admin-key': 'test-secret' },
  });
  assert.equal(latestAfterStop.status, 200);
  assert.equal(latestAfterStop.data.id, sId);

  // 11. Admin auth endpoint & default password Krish@2008
  delete process.env.ADMIN_KEY;
  const badAuth = await invoke(handler, {
    url: '/api/index.js?route=admin/auth',
    headers: { 'x-admin-key': 'wrong' },
  });
  assert.equal(badAuth.status, 401);

  const okAuth = await invoke(handler, {
    url: '/api/index.js?route=admin/auth',
    headers: { 'x-admin-key': 'Krish@2008' },
  });
  assert.equal(okAuth.status, 200);
  assert.equal(okAuth.data.ok, true);

  // 12. Picnic collection, budget, and expenses tracker endpoints
  const initialFinance = await invoke(handler, {
    url: '/api/index.js?route=public/finance',
  });
  assert.equal(initialFinance.status, 200);
  assert.equal(initialFinance.data.totals.totalCollection, 19800);
  assert.equal(initialFinance.data.totals.totalExpenses, 3000);
  assert.equal(initialFinance.data.totals.remainingFromCollection, 16800);

  const unauthBudget = await invoke(handler, {
    method: 'POST',
    url: '/api/index.js?route=admin/finance/budget',
    body: { totalCollection: 20000, targetBudget: 22000, memberCount: 23 },
  });
  assert.equal(unauthBudget.status, 401);

  const updatedBudget = await invoke(handler, {
    method: 'POST',
    url: '/api/index.js?route=admin/finance/budget',
    headers: { 'x-admin-key': 'Krish@2008' },
    body: { totalCollection: 20700, targetBudget: 22000, memberCount: 23 },
  });
  assert.equal(updatedBudget.status, 200);
  assert.equal(updatedBudget.data.budget.targetBudget, 22000);

  const addedExpense = await invoke(handler, {
    method: 'POST',
    url: '/api/index.js?route=admin/finance/expenses',
    headers: { 'x-admin-key': 'Krish@2008' },
    body: { title: 'Snacks & Water', category: 'Food & Refreshments', amount: 2500, status: 'PAID' },
  });
  assert.equal(addedExpense.status, 200);
  assert.equal(addedExpense.data.finance.totals.totalExpenses, 5500);
  assert.equal(addedExpense.data.finance.totals.budgetUsedPct, 25);

  const delExpense = await invoke(handler, {
    method: 'POST',
    url: `/api/index.js?route=admin/finance/expenses/${addedExpense.data.expense.id}/delete`,
    headers: { 'x-admin-key': 'Krish@2008' },
  });
  assert.equal(delExpense.status, 200);
  assert.equal(delExpense.data.finance.totals.totalExpenses, 3000);

  // 13. Admin member fee register (not exposed publicly; public only exposes memberNames without fee)
  const pubAfter = await invoke(handler, { url: '/api/index.js?route=public/finance' });
  assert.equal(pubAfter.data.members, undefined);
  assert.equal(pubAfter.data.memberNames.length, 22);
  assert.equal(pubAfter.data.memberNames[0].name, 'Om');
  assert.equal(pubAfter.data.memberNames[0].feeAmount, undefined);

  const adminFinanceRes = await invoke(handler, {
    url: '/api/index.js?route=admin/finance',
    headers: { 'x-admin-key': 'Krish@2008' },
  });
  assert.equal(adminFinanceRes.status, 200);
  assert.equal(adminFinanceRes.data.members.length, 22);
  assert.equal(adminFinanceRes.data.members[0].feeAmount, 900);

  const addedMemberFee = await invoke(handler, {
    method: 'POST',
    url: '/api/index.js?route=admin/finance/members',
    headers: { 'x-admin-key': 'Krish@2008' },
    body: { name: 'Priya Nair', feeAmount: 500 },
  });
  assert.equal(addedMemberFee.status, 200);
  assert.equal(addedMemberFee.data.finance.members.length, 23);
  assert.equal(addedMemberFee.data.finance.totals.totalCollection, 20300);

  const updatedMemberFee = await invoke(handler, {
    method: 'POST',
    url: `/api/index.js?route=admin/finance/members/${addedMemberFee.data.member.id}/fee`,
    headers: { 'x-admin-key': 'Krish@2008' },
    body: { feeAmount: 1000 },
  });
  assert.equal(updatedMemberFee.status, 200);
  assert.equal(updatedMemberFee.data.member.feeAmount, 1000);
  assert.equal(updatedMemberFee.data.finance.totals.totalCollection, 20800);

  const deletedMemberFee = await invoke(handler, {
    method: 'POST',
    url: `/api/index.js?route=admin/finance/members/${addedMemberFee.data.member.id}/delete`,
    headers: { 'x-admin-key': 'Krish@2008' },
  });
  assert.equal(deletedMemberFee.status, 200);
  assert.equal(deletedMemberFee.data.finance.members.length, 22);
  assert.equal(deletedMemberFee.data.finance.totals.totalCollection, 19800);

  // 14. Global event-wide messaging works even when no trip is LIVE or across different trips
  const pubPostedMsg = await invoke(handler, {
    method: 'POST',
    url: '/api/index.js?route=public/messages',
    body: { authorName: 'Smita', body: 'Where is the bus right now?' },
  });
  assert.equal(pubPostedMsg.status, 200);
  assert.equal(pubPostedMsg.data.authorRole, 'participant');

  const pubMessagesList = await invoke(handler, {
    url: '/api/index.js?route=public/messages',
  });
  assert.equal(pubMessagesList.status, 200);
  assert.ok(pubMessagesList.data.messages.some((m) => m.body === 'Where is the bus right now?'));

  const newTripDetails = await invoke(handler, {
    url: `/api/index.js?route=admin/trips/${sId}/details`,
    headers: { 'x-admin-key': 'Krish@2008' },
  });
  assert.equal(newTripDetails.status, 200);
  assert.ok(newTripDetails.data.messages.some((m) => m.body === 'Where is the bus right now?'));

  const delPubMsg = await invoke(handler, {
    method: 'POST',
    url: `/api/index.js?route=admin/messages/${pubPostedMsg.data.id}/delete`,
    headers: { 'x-admin-key': 'Krish@2008' },
  });
  assert.equal(delPubMsg.status, 200);

  // 15. Veg / Non-Veg choices: editable until tonight midnight, then frozen; tomorrow choices freeze immediately
  const invalidPublicFood = await invoke(handler, {
    method: 'POST',
    url: '/api/index.js?route=public/members/1/food',
    body: { foodPreference: 'UNSET' },
  });
  assert.equal(invalidPublicFood.status, 400);

  const pubVeg = await invoke(handler, {
    method: 'POST',
    url: '/api/index.js?route=public/members/1/food',
    body: { foodPreference: 'VEG' },
  });
  assert.equal(pubVeg.status, 200);
  assert.equal(pubVeg.data.member.foodPreference, 'VEG');
  assert.equal(pubVeg.data.member.foodLocked, false);
  assert.equal(pubVeg.data.member.feeAmount, undefined);
  assert.equal(pubVeg.data.finance.foodSummary.vegCount, 1);

  // Can still edit today before midnight
  const pubEditBeforeMidnight = await invoke(handler, {
    method: 'POST',
    url: '/api/index.js?route=public/members/1/food',
    body: { foodPreference: 'NON_VEG' },
  });
  assert.equal(pubEditBeforeMidnight.status, 200);
  assert.equal(pubEditBeforeMidnight.data.member.foodPreference, 'NON_VEG');
  assert.equal(pubEditBeforeMidnight.data.member.foodLocked, false);

  // Advance clock past midnight (2026-12-12 00:00:01 IST)
  fakeNowMs = Date.parse('2026-12-11T18:30:01.000Z');

  // Existing choice made earlier is now locked
  const lockedOmEdit = await invoke(handler, {
    method: 'POST',
    url: '/api/index.js?route=public/members/1/food',
    body: { foodPreference: 'VEG' },
  });
  assert.equal(lockedOmEdit.status, 403);

  // Tomorrow: member who hasn't chosen yet can choose once, and it freezes immediately
  const tomorrowFirstChoice = await invoke(handler, {
    method: 'POST',
    url: '/api/index.js?route=public/members/2/food',
    body: { foodPreference: 'VEG' },
  });
  assert.equal(tomorrowFirstChoice.status, 200);
  assert.equal(tomorrowFirstChoice.data.member.foodPreference, 'VEG');
  assert.equal(tomorrowFirstChoice.data.member.foodLocked, true);
  assert.equal(tomorrowFirstChoice.data.finance.foodPolicy.freezePassed, true);

  // Immediately trying to change tomorrow's choice fails with 403
  const tomorrowSecondEdit = await invoke(handler, {
    method: 'POST',
    url: '/api/index.js?route=public/members/2/food',
    body: { foodPreference: 'NON_VEG' },
  });
  assert.equal(tomorrowSecondEdit.status, 403);

  const adminResetFood = await invoke(handler, {
    method: 'POST',
    url: '/api/index.js?route=admin/finance/members/1/food',
    headers: { 'x-admin-key': 'Krish@2008' },
    body: { foodPreference: 'UNSET' },
  });
  assert.equal(adminResetFood.status, 200);
  assert.equal(adminResetFood.data.finance.foodSummary.nonVegCount, 0);
});
