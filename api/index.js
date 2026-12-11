import crypto from 'node:crypto';
import { ensureSchema, getPool } from './_lib/db.js';

const DEFAULT_TITLE = 'ULC Picnic 2026';
const DEFAULT_ORIGIN = 'University Law College, Bhubaneswar';
const DEFAULT_DESTINATION = 'Jahania';
const DEFAULT_PICNIC_MEMBERS = [
  'Om',
  'Rabi Meher',
  'Sugyan',
  'Krishna',
  'Jyoti',
  'Ansuman Dhal',
  'Kapil',
  'Smruti Ranjan',
  'Pragyan Gamango',
  'Nigam Panda',
  'Diamond',
  'Archita',
  'Arpita',
  'Bishnupriya Maharana',
  'Shakuntala',
  'Smrutirekha',
  'Seemarani',
  'Tickechan',
  'Chandan Kumar',
  'Subhashree',
  'Smita Sahukar',
  'Rahul Sharma',
];

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function getExpectedAdminKey() {
  return process.env.ADMIN_KEY || 'Krish@2008';
}

function verifyAdminKey(key) {
  if (!key) {
    throw new HttpError(401, 'Invalid admin password');
  }
  const a = Buffer.from(key, 'utf8');
  const b = Buffer.from(getExpectedAdminKey(), 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new HttpError(401, 'Invalid admin password');
  }
}

function checkAdmin(req, fallbackKey) {
  const provided = req.headers['x-admin-key'] || fallbackKey;
  const key = Array.isArray(provided) ? provided[0] : provided;
  verifyAdminKey(key);
}

function generatePublicToken() {
  return crypto.randomBytes(24).toString('base64url');
}

function setCorsHeaders(req, res) {
  const allowedOrigin = process.env.FRONTEND_ORIGIN || req.headers.origin || '*';
  res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Admin-Key');
  res.setHeader('Cache-Control', 'no-store');
}

async function readJsonBody(req) {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') {
      const trimmed = req.body.trim();
      if (!trimmed) return {};
      if (req.headers['content-type']?.includes('application/x-www-form-urlencoded')) {
        return Object.fromEntries(new URLSearchParams(trimmed));
      }
      return JSON.parse(trimmed);
    }
    return req.body ?? {};
  }
  if (typeof req[Symbol.asyncIterator] !== 'function') {
    return {};
  }
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  if (req.headers['content-type']?.includes('application/x-www-form-urlencoded')) {
    return Object.fromEntries(new URLSearchParams(raw));
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'Invalid JSON body');
  }
}

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function saveTripLocation(pool, id, lat, lon, speedKph) {
  if (
    !Number.isFinite(lat) || lat < -90 || lat > 90 ||
    !Number.isFinite(lon) || lon < -180 || lon > 180 ||
    (speedKph !== null && !Number.isFinite(speedKph))
  ) {
    throw new HttpError(400, 'Invalid coordinates');
  }

  const tripRes = await pool.query(
    'SELECT id, status FROM picnic_trips WHERE id = $1',
    [id]
  );
  if (tripRes.rowCount === 0) {
    throw new HttpError(404, 'Trip not found');
  }
  if (tripRes.rows[0].status !== 'LIVE') {
    throw new HttpError(409, 'Trip is not live');
  }

  let resolvedSpeed = speedKph;
  if (resolvedSpeed === null) {
    const prevRes = await pool.query(
      `SELECT latitude, longitude, recorded_at
       FROM trip_locations
       WHERE trip_id = $1
       ORDER BY recorded_at DESC, id DESC
       LIMIT 1`,
      [id]
    );
    if (prevRes.rowCount > 0) {
      const prev = prevRes.rows[0];
      const dtSec = (Date.now() - new Date(prev.recorded_at).getTime()) / 1000;
      const distMeters = haversineMeters(
        Number(prev.latitude),
        Number(prev.longitude),
        lat,
        lon
      );
      if (dtSec >= 1 && dtSec <= 300) {
        if (distMeters < 5) {
          resolvedSpeed = 0;
        } else {
          const candidate = (distMeters / 1000) / (dtSec / 3600);
          if (candidate <= 160) {
            resolvedSpeed = Math.round(candidate * 10) / 10;
          }
        }
      }
    }
  }

  const locRes = await pool.query(
    `INSERT INTO trip_locations (trip_id, latitude, longitude, speed_kph, recorded_at)
     VALUES ($1, $2, $3, $4, NOW())
     RETURNING *`,
    [id, lat, lon, resolvedSpeed]
  );
  return toLocationView(locRes.rows[0]);
}

function toTripView(row, includeToken = true) {
  const view = {
    id: Number(row.id),
    title: row.title,
    origin: row.origin,
    destination: row.destination,
    status: row.status,
  };
  if (includeToken) {
    view.publicToken = row.public_token;
  }
  view.createdAt = row.created_at;
  if (row.started_at) view.startedAt = row.started_at;
  if (row.stopped_at) view.stoppedAt = row.stopped_at;
  return view;
}

function toLocationView(row) {
  return {
    id: Number(row.id),
    tripId: Number(row.trip_id),
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    speedKph: row.speed_kph == null ? null : Number(row.speed_kph),
    recordedAt: row.recorded_at,
  };
}

function toMessageView(row) {
  return {
    id: Number(row.id),
    tripId: Number(row.trip_id),
    authorName: row.author_name,
    authorRole: row.author_role,
    body: row.body,
    createdAt: row.created_at,
  };
}

function toAttendanceView(row) {
  return {
    id: Number(row.id),
    tripId: Number(row.trip_id),
    studentName: row.student_name,
    pickupPoint: row.pickup_point,
    status: row.status,
    boardedAt: row.boarded_at,
    createdAt: row.created_at,
  };
}

async function ensureDefaultMembersSeeded(pool, tripId) {
  const claimRes = await pool.query(
    `UPDATE picnic_trips
     SET members_seeded = TRUE
     WHERE id = $1 AND members_seeded = FALSE
     RETURNING id`,
    [tripId]
  );
  if (claimRes.rowCount === 0) return;

  const existingRes = await pool.query(
    'SELECT student_name FROM trip_attendance WHERE trip_id = $1',
    [tripId]
  );
  const existingNames = new Set(
    existingRes.rows.map((r) => String(r.student_name || '').trim().toLowerCase())
  );
  for (const name of DEFAULT_PICNIC_MEMBERS) {
    if (existingNames.has(name.toLowerCase())) continue;
    await pool.query(
      `INSERT INTO trip_attendance (trip_id, student_name, pickup_point, status, boarded_at, created_at)
       VALUES ($1, $2, $3, $4, CASE WHEN $4 = 'BOARDED' THEN NOW() ELSE NULL END, NOW())
       RETURNING *`,
      [tripId, name, 'ULC Campus', 'WAITING']
    );
  }
}

function toExpenseView(row) {
  return {
    id: Number(row.id),
    title: row.title,
    category: row.category || 'Other',
    amount: Number(row.amount),
    status: row.status === 'PLANNED' ? 'PLANNED' : 'PAID',
    spentAt: row.spent_at,
  };
}

const FOOD_FREEZE_AT_ISO = '2026-12-11T18:30:00.000Z';
const FOOD_FREEZE_AT_MS = Date.parse(FOOD_FREEZE_AT_ISO);

function normalizeFoodPreference(raw) {
  const val = String(raw || '').trim().toUpperCase();
  if (val === 'VEG') return 'VEG';
  if (val === 'NON_VEG' || val === 'NON-VEG' || val === 'NONVEG') return 'NON_VEG';
  return 'UNSET';
}

function isMemberFoodLocked(foodPreference, nowMs = Date.now()) {
  const pref = normalizeFoodPreference(foodPreference);
  return (pref === 'VEG' || pref === 'NON_VEG') && nowMs >= FOOD_FREEZE_AT_MS;
}

function toMemberView(row, nowMs = Date.now()) {
  const foodPreference = normalizeFoodPreference(row.food_preference);
  return {
    id: Number(row.id),
    name: row.name,
    feeAmount: Number(row.fee_amount || 0),
    foodPreference,
    foodLocked: isMemberFoodLocked(foodPreference, nowMs),
    updatedAt: row.updated_at,
    createdAt: row.created_at,
  };
}

async function ensureFinanceInitialized(pool) {
  await pool.query(
    `INSERT INTO picnic_budget (id, total_collection, target_budget, member_count, seeded, members_seeded, updated_at)
     VALUES (1, 19800, 19800, 22, FALSE, FALSE, NOW())
     ON CONFLICT (id) DO NOTHING`
  );
  const claimRes = await pool.query(
    `UPDATE picnic_budget
     SET seeded = TRUE
     WHERE id = 1 AND seeded = FALSE
     RETURNING id`
  );
  if (claimRes.rowCount > 0) {
    const existing = await pool.query('SELECT id FROM picnic_expenses LIMIT 1');
    if (existing.rowCount === 0) {
      await pool.query(
        `INSERT INTO picnic_expenses (title, category, amount, status, spent_at)
         VALUES ($1, $2, $3, $4, NOW())
         RETURNING *`,
        ['Traveller booking payment', 'Transport', 3000, 'PAID']
      );
    }
  }

  const claimMembersRes = await pool.query(
    `UPDATE picnic_budget
     SET members_seeded = TRUE
     WHERE id = 1 AND members_seeded = FALSE
     RETURNING id`
  );
  if (claimMembersRes.rowCount > 0) {
    const existingMembers = await pool.query('SELECT id FROM picnic_members LIMIT 1');
    if (existingMembers.rowCount === 0) {
      for (const name of DEFAULT_PICNIC_MEMBERS) {
        await pool.query(
          `INSERT INTO picnic_members (name, fee_amount, updated_at, created_at)
           VALUES ($1, $2, NOW(), NOW())
           RETURNING *`,
          [name, 900]
        );
      }
    }
  }
}

async function syncBudgetTotalsFromMembers(pool) {
  const aggRes = await pool.query(
    'SELECT COALESCE(SUM(fee_amount), 0) AS total_collection, COUNT(*) AS member_count FROM picnic_members'
  );
  const totalCollection = Number(aggRes.rows[0]?.total_collection || 0);
  const memberCount = Number(aggRes.rows[0]?.member_count || 0);
  await pool.query(
    `UPDATE picnic_budget
     SET total_collection = $1, member_count = $2, updated_at = NOW()
     WHERE id = 1`,
    [totalCollection, memberCount]
  );
}

async function fetchFinanceState(pool, { includeMembers = false, nowMs = Date.now() } = {}) {
  await ensureFinanceInitialized(pool);
  const [budgetRes, expensesRes, membersRes] = await Promise.all([
    pool.query('SELECT id, total_collection, target_budget, member_count, updated_at FROM picnic_budget WHERE id = 1'),
    pool.query('SELECT id, title, category, amount, status, spent_at FROM picnic_expenses ORDER BY spent_at DESC, id DESC'),
    pool.query('SELECT id, name, fee_amount, food_preference, updated_at, created_at FROM picnic_members ORDER BY id ASC'),
  ]);
  const b = budgetRes.rows[0] || {
    total_collection: 19800,
    target_budget: 19800,
    member_count: 22,
    updated_at: new Date().toISOString(),
  };
  const expenses = expensesRes.rows.map(toExpenseView);
  const totalCollection = Number(b.total_collection);
  const targetBudget = Number(b.target_budget);
  const memberCount = Number(b.member_count);
  const totalExpenses = expenses.reduce((sum, e) => sum + e.amount, 0);
  const paidExpenses = expenses
    .filter((e) => e.status === 'PAID')
    .reduce((sum, e) => sum + e.amount, 0);
  const remainingFromCollection = totalCollection - totalExpenses;
  const remainingBudget = targetBudget - totalExpenses;
  const denominator = targetBudget > 0 ? targetBudget : totalCollection;
  const budgetUsedPct =
    denominator > 0 ? Math.round(((totalExpenses / denominator) * 100) * 10) / 10 : 0;

  const memberNames = membersRes.rows.map((r) => {
    const foodPreference = normalizeFoodPreference(r.food_preference);
    return {
      id: Number(r.id),
      name: r.name,
      foodPreference,
      foodLocked: isMemberFoodLocked(foodPreference, nowMs),
      addedAt: r.created_at,
    };
  });
  const vegCount = memberNames.filter((m) => m.foodPreference === 'VEG').length;
  const nonVegCount = memberNames.filter((m) => m.foodPreference === 'NON_VEG').length;
  const unsetCount = memberNames.length - vegCount - nonVegCount;

  const state = {
    budget: {
      totalCollection,
      targetBudget,
      memberCount,
      updatedAt: b.updated_at,
    },
    expenses,
    memberNames,
    foodSummary: {
      vegCount,
      nonVegCount,
      unsetCount,
    },
    foodPolicy: {
      freezeAt: FOOD_FREEZE_AT_ISO,
      freezePassed: nowMs >= FOOD_FREEZE_AT_MS,
    },
    totals: {
      totalCollection,
      targetBudget,
      totalExpenses,
      paidExpenses,
      remainingFromCollection,
      remainingBudget,
      budgetUsedPct,
    },
  };
  if (includeMembers) {
    state.members = membersRes.rows.map((r) => toMemberView(r, nowMs));
  }
  return state;
}

async function fetchRecentMessages(pool) {
  const msgRes = await pool.query(
    `SELECT id, trip_id, author_name, author_role, body, created_at
     FROM (
       SELECT id, trip_id, author_name, author_role, body, created_at
       FROM trip_messages
       ORDER BY created_at DESC, id DESC
       LIMIT 50
     ) recent
     ORDER BY created_at ASC, id ASC`
  );
  return msgRes.rows.map(toMessageView);
}

async function resolveOptionalLatestTripId(pool) {
  const latestRes = await pool.query(
    `SELECT id FROM picnic_trips ORDER BY (status = 'LIVE') DESC, id DESC LIMIT 1`
  );
  return latestRes.rowCount > 0 ? latestRes.rows[0].id : null;
}

async function fetchTripExtras(pool, tripId) {
  await ensureDefaultMembersSeeded(pool, tripId);
  const [messages, attRes] = await Promise.all([
    fetchRecentMessages(pool),
    pool.query(
      `SELECT id, trip_id, student_name, pickup_point, status, boarded_at, created_at
       FROM trip_attendance
       WHERE trip_id = $1
       ORDER BY created_at ASC, id ASC`,
      [tripId]
    ),
  ]);
  return {
    messages,
    attendance: attRes.rows.map(toAttendanceView),
  };
}

async function resolvePublicTrip(pool, token) {
  const tripRes = token === 'active'
    ? await pool.query(
        `SELECT * FROM picnic_trips
         WHERE status = 'LIVE'
         ORDER BY started_at DESC NULLS LAST, id DESC
         LIMIT 1`
      )
    : await pool.query(
        'SELECT * FROM picnic_trips WHERE public_token = $1',
        [token]
      );
  if (tripRes.rowCount === 0) {
    throw new HttpError(404, token === 'active' ? 'No active live trip' : 'Trip not found');
  }
  return tripRes.rows[0];
}

function parseTripId(rawId) {
  if (!/^\d+$/.test(rawId)) {
    throw new HttpError(400, 'Invalid trip id');
  }
  return Number(rawId);
}

/**
 * Creates a request handler bound to the provided database dependencies (injectable for tests).
 */
export function createHandler(deps = {}) {
  const resolvePool = deps.getPool || getPool;
  const initSchema = deps.ensureSchema || ensureSchema;
  const getNowMs = deps.now || (() => Date.now());

  return async function handler(req, res) {
    setCorsHeaders(req, res);

    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }

    try {
      const url = new URL(req.url, 'http://localhost');
      const routeParam = url.searchParams.get('route');
      const route = (routeParam != null ? routeParam : url.pathname.replace(/^\/api\/?/, ''))
        .replace(/^\/+|\/+$/g, '');

      const pool = resolvePool();
      await initSchema(pool);

      if (req.method === 'GET' && route === 'health') {
        await pool.query('SELECT 1');
        return res.status(200).json({ ok: true, database: 'connected' });
      }

      if (req.method === 'GET' && route === 'admin/auth') {
        checkAdmin(req);
        return res.status(200).json({ ok: true });
      }

      if (req.method === 'POST' && route === 'admin/trips') {
        checkAdmin(req);
        const body = await readJsonBody(req);
        const title = body.title || DEFAULT_TITLE;
        const origin = body.origin || DEFAULT_ORIGIN;
        const destination = body.destination || DEFAULT_DESTINATION;
        const publicToken = generatePublicToken();

        const result = await pool.query(
          `INSERT INTO picnic_trips (title, origin, destination, public_token, status, created_at)
           VALUES ($1, $2, $3, $4, 'CREATED', NOW())
           RETURNING *`,
          [title, origin, destination, publicToken]
        );
        await ensureDefaultMembersSeeded(pool, result.rows[0].id);
        return res.status(200).json(toTripView(result.rows[0], true));
      }

      if (req.method === 'GET' && route === 'admin/trips/active') {
        checkAdmin(req);
        const result = await pool.query(
          `SELECT * FROM picnic_trips
           WHERE status = 'LIVE'
           ORDER BY started_at DESC NULLS LAST, id DESC
           LIMIT 1`
        );
        if (result.rowCount === 0) {
          throw new HttpError(404, 'No active live trip');
        }
        return res.status(200).json(toTripView(result.rows[0], true));
      }

      if (req.method === 'GET' && route === 'admin/trips/latest') {
        checkAdmin(req);
        const result = await pool.query(
          `SELECT * FROM picnic_trips
           ORDER BY (status = 'LIVE') DESC, id DESC
           LIMIT 1`
        );
        if (result.rowCount === 0) {
          throw new HttpError(404, 'No trips found');
        }
        return res.status(200).json(toTripView(result.rows[0], true));
      }

      let match = route.match(/^admin\/trips\/([^/]+)\/start$/);
      if (req.method === 'POST' && match) {
        checkAdmin(req);
        const id = parseTripId(match[1]);
        const result = await pool.query(
          `UPDATE picnic_trips
           SET status = 'LIVE', started_at = NOW()
           WHERE id = $1
           RETURNING *`,
          [id]
        );
        if (result.rowCount === 0) {
          throw new HttpError(404, 'Trip not found');
        }
        await pool.query(
          `UPDATE picnic_trips
           SET status = 'COMPLETED', stopped_at = NOW()
           WHERE status = 'LIVE' AND id <> $1`,
          [id]
        );
        return res.status(200).json(toTripView(result.rows[0], true));
      }

      match = route.match(/^admin\/trips\/([^/]+)\/stop$/);
      if (req.method === 'POST' && match) {
        checkAdmin(req);
        const id = parseTripId(match[1]);
        const result = await pool.query(
          `UPDATE picnic_trips
           SET status = 'COMPLETED', stopped_at = NOW()
           WHERE id = $1
           RETURNING *`,
          [id]
        );
        if (result.rowCount === 0) {
          throw new HttpError(404, 'Trip not found');
        }
        await pool.query(
          `UPDATE picnic_trips
           SET status = 'COMPLETED', stopped_at = NOW()
           WHERE status = 'LIVE' AND id < $1`,
          [id]
        );
        return res.status(200).json(toTripView(result.rows[0], true));
      }

      match = route.match(/^admin\/trips\/([^/]+)\/viewers$/);
      if (req.method === 'GET' && match) {
        checkAdmin(req);
        const id = parseTripId(match[1]);
        const tripRes = await pool.query('SELECT id FROM picnic_trips WHERE id = $1', [id]);
        if (tripRes.rowCount === 0) {
          throw new HttpError(404, 'Trip not found');
        }
        const viewersRes = await pool.query(
          `SELECT viewer_id, name, last_seen_at
           FROM trip_viewers
           WHERE trip_id = $1
           ORDER BY last_seen_at DESC
           LIMIT 200`,
          [id]
        );
        const now = Date.now();
        const viewers = viewersRes.rows.map((v) => {
          const ageMs = now - new Date(v.last_seen_at).getTime();
          return {
            viewerId: v.viewer_id,
            name: v.name,
            lastSeenAt: v.last_seen_at,
            active: ageMs <= 45000,
          };
        });
        return res.status(200).json({
          total: viewers.length,
          activeCount: viewers.filter((v) => v.active).length,
          viewers,
        });
      }

      match = route.match(/^admin\/trips\/([^/]+)\/details$/);
      if (req.method === 'GET' && match) {
        checkAdmin(req);
        const id = parseTripId(match[1]);
        const tripRes = await pool.query('SELECT id FROM picnic_trips WHERE id = $1', [id]);
        if (tripRes.rowCount === 0) {
          throw new HttpError(404, 'Trip not found');
        }
        const extras = await fetchTripExtras(pool, id);
        return res.status(200).json(extras);
      }

      match = route.match(/^admin\/trips\/([^/]+)\/messages$/);
      if (req.method === 'POST' && match) {
        checkAdmin(req);
        const id = parseTripId(match[1]);
        const tripRes = await pool.query('SELECT id FROM picnic_trips WHERE id = $1', [id]);
        if (tripRes.rowCount === 0) {
          throw new HttpError(404, 'Trip not found');
        }
        const body = await readJsonBody(req);
        const messageText = String(body.body || '').trim().slice(0, 500);
        const authorName = String(body.authorName || 'Trip Admin').trim().slice(0, 120) || 'Trip Admin';
        if (!messageText) {
          throw new HttpError(400, 'Message cannot be empty');
        }
        const msgRes = await pool.query(
          `INSERT INTO trip_messages (trip_id, author_name, author_role, body, created_at)
           VALUES ($1, $2, 'admin', $3, NOW())
           RETURNING *`,
          [id, authorName, messageText]
        );
        return res.status(200).json(toMessageView(msgRes.rows[0]));
      }

      match = route.match(/^admin\/trips\/([^/]+)\/messages\/([^/]+)(?:\/delete)?$/);
      if ((req.method === 'DELETE' || req.method === 'POST') && match) {
        checkAdmin(req);
        parseTripId(match[1]);
        const msgId = parseTripId(match[2]);
        const delRes = await pool.query(
          'DELETE FROM trip_messages WHERE id = $1 RETURNING id',
          [msgId]
        );
        if (delRes.rowCount === 0) {
          throw new HttpError(404, 'Message not found');
        }
        return res.status(200).json({ ok: true, id: msgId });
      }

      if (req.method === 'POST' && route === 'admin/messages') {
        checkAdmin(req);
        const body = await readJsonBody(req);
        const messageText = String(body.body || '').trim().slice(0, 500);
        const authorName = String(body.authorName || 'Trip Admin').trim().slice(0, 120) || 'Trip Admin';
        if (!messageText) {
          throw new HttpError(400, 'Message cannot be empty');
        }
        const linkedTripId = await resolveOptionalLatestTripId(pool);
        const msgRes = await pool.query(
          `INSERT INTO trip_messages (trip_id, author_name, author_role, body, created_at)
           VALUES ($1, $2, 'admin', $3, NOW())
           RETURNING *`,
          [linkedTripId, authorName, messageText]
        );
        return res.status(200).json(toMessageView(msgRes.rows[0]));
      }

      match = route.match(/^admin\/messages\/([^/]+)(?:\/delete)?$/);
      if ((req.method === 'DELETE' || req.method === 'POST') && match) {
        checkAdmin(req);
        const msgId = parseTripId(match[1]);
        const delRes = await pool.query(
          'DELETE FROM trip_messages WHERE id = $1 RETURNING id',
          [msgId]
        );
        if (delRes.rowCount === 0) {
          throw new HttpError(404, 'Message not found');
        }
        return res.status(200).json({ ok: true, id: msgId });
      }

      match = route.match(/^admin\/trips\/([^/]+)\/attendance$/);
      if (req.method === 'POST' && match) {
        checkAdmin(req);
        const id = parseTripId(match[1]);
        const tripRes = await pool.query('SELECT id FROM picnic_trips WHERE id = $1', [id]);
        if (tripRes.rowCount === 0) {
          throw new HttpError(404, 'Trip not found');
        }
        const body = await readJsonBody(req);
        const studentName = String(body.studentName || '').trim().slice(0, 120);
        const pickupPoint = String(body.pickupPoint || '').trim().slice(0, 160);
        const status = body.status === 'BOARDED' ? 'BOARDED' : 'WAITING';
        if (!studentName || !pickupPoint) {
          throw new HttpError(400, 'Passenger name and pickup point are required');
        }
        const attRes = await pool.query(
          `INSERT INTO trip_attendance (trip_id, student_name, pickup_point, status, boarded_at, created_at)
           VALUES ($1, $2, $3, $4, CASE WHEN $4 = 'BOARDED' THEN NOW() ELSE NULL END, NOW())
           RETURNING *`,
          [id, studentName, pickupPoint, status]
        );
        return res.status(200).json(toAttendanceView(attRes.rows[0]));
      }

      match = route.match(/^admin\/trips\/([^/]+)\/attendance\/mark-all$/);
      if (req.method === 'POST' && match) {
        checkAdmin(req);
        const id = parseTripId(match[1]);
        const tripRes = await pool.query('SELECT id FROM picnic_trips WHERE id = $1', [id]);
        if (tripRes.rowCount === 0) {
          throw new HttpError(404, 'Trip not found');
        }
        const body = await readJsonBody(req);
        const nextStatus = body.status === 'WAITING' ? 'WAITING' : 'BOARDED';
        await pool.query(
          `UPDATE trip_attendance
           SET status = $2,
               boarded_at = CASE WHEN $2 = 'BOARDED' THEN COALESCE(boarded_at, NOW()) ELSE NULL END
           WHERE trip_id = $1`,
          [id, nextStatus]
        );
        const attRes = await pool.query(
          `SELECT id, trip_id, student_name, pickup_point, status, boarded_at, created_at
           FROM trip_attendance
           WHERE trip_id = $1
           ORDER BY created_at ASC, id ASC`,
          [id]
        );
        return res.status(200).json({ attendance: attRes.rows.map(toAttendanceView) });
      }

      match = route.match(/^admin\/trips\/([^/]+)\/attendance\/([^/]+)\/toggle$/);
      if (req.method === 'POST' && match) {
        checkAdmin(req);
        const id = parseTripId(match[1]);
        const attId = parseTripId(match[2]);
        const attRes = await pool.query(
          `UPDATE trip_attendance
           SET status = CASE WHEN status = 'BOARDED' THEN 'WAITING' ELSE 'BOARDED' END,
               boarded_at = CASE WHEN status = 'BOARDED' THEN NULL ELSE NOW() END
           WHERE id = $1 AND trip_id = $2
           RETURNING *`,
          [attId, id]
        );
        if (attRes.rowCount === 0) {
          throw new HttpError(404, 'Attendance record not found');
        }
        return res.status(200).json(toAttendanceView(attRes.rows[0]));
      }

      match = route.match(/^admin\/trips\/([^/]+)\/attendance\/([^/]+)(?:\/delete)?$/);
      if ((req.method === 'DELETE' || req.method === 'POST') && match) {
        checkAdmin(req);
        const id = parseTripId(match[1]);
        const attId = parseTripId(match[2]);
        const delRes = await pool.query(
          'DELETE FROM trip_attendance WHERE id = $1 AND trip_id = $2 RETURNING id',
          [attId, id]
        );
        if (delRes.rowCount === 0) {
          throw new HttpError(404, 'Attendance record not found');
        }
        return res.status(200).json({ ok: true, id: attId });
      }

      match = route.match(/^admin\/trips\/([^/]+)\/location$/);
      if (req.method === 'POST' && match) {
        checkAdmin(req);
        const id = parseTripId(match[1]);
        const body = await readJsonBody(req);
        const lat = Number(body.latitude);
        const lon = Number(body.longitude);
        const speedKph = body.speedKph == null ? null : Number(body.speedKph);
        const loc = await saveTripLocation(pool, id, lat, lon, speedKph);
        return res.status(200).json(loc);
      }

      // Traccar Client (v9+ JSON & legacy OsmAnd) / GPSLogger background endpoint
      match = route.match(/^bg\/traccar\/([^/]+)(?:\/([^/]+))?$/);
      if ((req.method === 'GET' || req.method === 'POST') && match) {
        const id = parseTripId(match[1]);
        const pathKey = match[2] ? decodeURIComponent(match[2]) : null;
        checkAdmin(req, pathKey || url.searchParams.get('key'));

        const qLat = url.searchParams.get('lat') ?? url.searchParams.get('latitude');
        const qLon = url.searchParams.get('lon') ?? url.searchParams.get('lng') ?? url.searchParams.get('longitude');
        const body = req.method === 'POST' && (qLat == null || qLon == null)
          ? await readJsonBody(req)
          : {};

        let rawLat = qLat;
        let rawLon = qLon;
        let speedKph = null;

        if (rawLat == null || rawLon == null) {
          const item = Array.isArray(body)
            ? body[body.length - 1]
            : Array.isArray(body?.location)
              ? body.location[body.location.length - 1]
              : body?.location || body;
          const coords = item?.coords || item;
          rawLat = coords?.latitude ?? coords?.lat;
          rawLon = coords?.longitude ?? coords?.lon ?? coords?.lng;

          if (item?.coords && coords?.speed != null && Number(coords.speed) >= 0) {
            // Traccar Client v9+ reports coords.speed in m/s (-1 when unknown)
            speedKph = Number(coords.speed) * 3.6;
          } else if (coords?.speedKph != null && coords.speedKph !== '') {
            speedKph = Number(coords.speedKph);
          } else if (coords?.speed != null && coords.speed !== '' && Number(coords.speed) >= 0) {
            speedKph = Number(coords.speed) * 1.852;
          }
        } else {
          const rawSpeedKph = url.searchParams.get('speedKph');
          const rawSpeedKnots = url.searchParams.get('speed');
          speedKph =
            rawSpeedKph != null && rawSpeedKph !== ''
              ? Number(rawSpeedKph)
              : rawSpeedKnots != null && rawSpeedKnots !== ''
                ? Number(rawSpeedKnots) * 1.852
                : null;
        }

        if (rawLat == null || rawLon == null) {
          throw new HttpError(400, 'Missing lat or lon');
        }

        const loc = await saveTripLocation(pool, id, Number(rawLat), Number(rawLon), speedKph);
        return res.status(200).json({ ok: true, location: loc });
      }

      // OwnTracks HTTP mode background endpoint (works with locked phone)
      match = route.match(/^bg\/owntracks\/([^/]+)(?:\/([^/]+))?$/);
      if (req.method === 'POST' && match) {
        const id = parseTripId(match[1]);
        const pathKey = match[2] ? decodeURIComponent(match[2]) : null;
        checkAdmin(req, pathKey || url.searchParams.get('key'));

        const body = await readJsonBody(req);
        if (body._type && body._type !== 'location') {
          return res.status(200).json([]);
        }
        if (body.lat == null || body.lon == null) {
          throw new HttpError(400, 'Missing lat or lon');
        }
        const speedKph = body.vel == null ? null : Number(body.vel);
        await saveTripLocation(pool, id, Number(body.lat), Number(body.lon), speedKph);
        return res.status(200).json([]);
      }

      if (req.method === 'GET' && route === 'public/finance') {
        const finance = await fetchFinanceState(pool, { includeMembers: false, nowMs: getNowMs() });
        return res.status(200).json(finance);
      }

      if (req.method === 'GET' && route === 'admin/finance') {
        checkAdmin(req);
        const finance = await fetchFinanceState(pool, { includeMembers: true, nowMs: getNowMs() });
        return res.status(200).json(finance);
      }

      if (req.method === 'POST' && route === 'admin/finance/members') {
        checkAdmin(req);
        await ensureFinanceInitialized(pool);
        const body = await readJsonBody(req);
        const name = String(body.name || '').trim().slice(0, 120);
        const rawFee = body.feeAmount == null || body.feeAmount === '' ? 0 : Number(body.feeAmount);
        const feeAmount = Math.round(rawFee);
        const foodPreference = normalizeFoodPreference(body.foodPreference);
        const pickupPoint = String(body.pickupPoint || 'ULC Campus').trim().slice(0, 160) || 'ULC Campus';
        if (!name || !Number.isFinite(feeAmount) || feeAmount < 0) {
          throw new HttpError(400, 'Member name and non-negative fee amount are required');
        }
        const memberRes = await pool.query(
          `INSERT INTO picnic_members (name, fee_amount, food_preference, updated_at, created_at)
           VALUES ($1, $2, $3, NOW(), NOW())
           RETURNING *`,
          [name, feeAmount, foodPreference]
        );
        await syncBudgetTotalsFromMembers(pool);

        const latestTripRes = await pool.query(
          `SELECT id FROM picnic_trips ORDER BY (status = 'LIVE') DESC, id DESC LIMIT 1`
        );
        if (latestTripRes.rowCount > 0) {
          const latestTripId = latestTripRes.rows[0].id;
          const existingAttRes = await pool.query(
            'SELECT student_name FROM trip_attendance WHERE trip_id = $1',
            [latestTripId]
          );
          const alreadyOnBoard = existingAttRes.rows.some(
            (r) => String(r.student_name || '').trim().toLowerCase() === name.toLowerCase()
          );
          if (!alreadyOnBoard) {
            await pool.query(
              `INSERT INTO trip_attendance (trip_id, student_name, pickup_point, status, boarded_at, created_at)
               VALUES ($1, $2, $3, $4, CASE WHEN $4 = 'BOARDED' THEN NOW() ELSE NULL END, NOW())
               RETURNING *`,
              [latestTripId, name, pickupPoint, 'WAITING']
            );
          }
        }

        const finance = await fetchFinanceState(pool, { includeMembers: true });
        return res.status(200).json({ member: toMemberView(memberRes.rows[0]), finance });
      }

      match = route.match(/^admin\/finance\/members\/([^/]+)\/food$/);
      if (req.method === 'POST' && match) {
        checkAdmin(req);
        await ensureFinanceInitialized(pool);
        const memberId = parseTripId(match[1]);
        const body = await readJsonBody(req);
        const foodPreference = normalizeFoodPreference(body.foodPreference);
        const updRes = await pool.query(
          `UPDATE picnic_members
           SET food_preference = $1, updated_at = NOW()
           WHERE id = $2
           RETURNING *`,
          [foodPreference, memberId]
        );
        if (updRes.rowCount === 0) {
          throw new HttpError(404, 'Member not found');
        }
        const finance = await fetchFinanceState(pool, { includeMembers: true });
        return res.status(200).json({ member: toMemberView(updRes.rows[0]), finance });
      }

      match = route.match(/^public\/members\/([^/]+)\/food$/);
      if (req.method === 'POST' && match) {
        await ensureFinanceInitialized(pool);
        const memberId = parseTripId(match[1]);
        const body = await readJsonBody(req);
        const foodPreference = normalizeFoodPreference(body.foodPreference);
        if (foodPreference === 'UNSET') {
          throw new HttpError(400, 'Please choose Veg or Non-Veg');
        }
        const existingRes = await pool.query(
          'SELECT id, name, food_preference FROM picnic_members WHERE id = $1',
          [memberId]
        );
        if (existingRes.rowCount === 0) {
          throw new HttpError(404, 'Member not found');
        }
        const nowMs = getNowMs();
        if (isMemberFoodLocked(existingRes.rows[0].food_preference, nowMs)) {
          throw new HttpError(403, 'Food choice is frozen and can no longer be edited.');
        }
        const updRes = await pool.query(
          `UPDATE picnic_members
           SET food_preference = $1, updated_at = NOW()
           WHERE id = $2
           RETURNING id, name, food_preference, created_at`,
          [foodPreference, memberId]
        );
        const row = updRes.rows[0];
        const savedPref = normalizeFoodPreference(row.food_preference);
        const finance = await fetchFinanceState(pool, { includeMembers: false, nowMs });
        return res.status(200).json({
          member: {
            id: Number(row.id),
            name: row.name,
            foodPreference: savedPref,
            foodLocked: isMemberFoodLocked(savedPref, nowMs),
            addedAt: row.created_at,
          },
          finance,
        });
      }

      match = route.match(/^admin\/finance\/members\/([^/]+)\/fee$/);
      if (req.method === 'POST' && match) {
        checkAdmin(req);
        await ensureFinanceInitialized(pool);
        const memberId = parseTripId(match[1]);
        const body = await readJsonBody(req);
        const feeAmount = Math.round(Number(body.feeAmount));
        if (!Number.isFinite(feeAmount) || feeAmount < 0) {
          throw new HttpError(400, 'Fee amount must be zero or positive');
        }
        const updRes = await pool.query(
          `UPDATE picnic_members
           SET fee_amount = $1, updated_at = NOW()
           WHERE id = $2
           RETURNING *`,
          [feeAmount, memberId]
        );
        if (updRes.rowCount === 0) {
          throw new HttpError(404, 'Member not found');
        }
        await syncBudgetTotalsFromMembers(pool);
        const finance = await fetchFinanceState(pool, { includeMembers: true });
        return res.status(200).json({ member: toMemberView(updRes.rows[0]), finance });
      }

      match = route.match(/^admin\/finance\/members\/([^/]+)(?:\/delete)?$/);
      if ((req.method === 'DELETE' || req.method === 'POST') && match) {
        checkAdmin(req);
        await ensureFinanceInitialized(pool);
        const memberId = parseTripId(match[1]);
        const delRes = await pool.query(
          'DELETE FROM picnic_members WHERE id = $1 RETURNING id, name',
          [memberId]
        );
        if (delRes.rowCount === 0) {
          throw new HttpError(404, 'Member not found');
        }
        await syncBudgetTotalsFromMembers(pool);
        const deletedName = delRes.rows[0].name;
        const latestTripRes = await pool.query(
          `SELECT id FROM picnic_trips ORDER BY (status = 'LIVE') DESC, id DESC LIMIT 1`
        );
        if (latestTripRes.rowCount > 0 && deletedName) {
          await pool.query(
            'DELETE FROM trip_attendance WHERE trip_id = $1 AND LOWER(student_name) = LOWER($2)',
            [latestTripRes.rows[0].id, deletedName]
          );
        }
        const finance = await fetchFinanceState(pool, { includeMembers: true });
        return res.status(200).json({ ok: true, id: memberId, finance });
      }

      if (req.method === 'POST' && route === 'admin/finance/budget') {
        checkAdmin(req);
        await ensureFinanceInitialized(pool);
        const body = await readJsonBody(req);
        const totalCollection = Math.round(Number(body.totalCollection));
        const targetBudget = Math.round(Number(body.targetBudget));
        const memberCount = Math.round(Number(body.memberCount));
        if (
          !Number.isFinite(totalCollection) || totalCollection < 0 ||
          !Number.isFinite(targetBudget) || targetBudget < 0 ||
          !Number.isFinite(memberCount) || memberCount < 0
        ) {
          throw new HttpError(400, 'Collection, budget, and member count must be non-negative numbers');
        }
        await pool.query(
          `UPDATE picnic_budget
           SET total_collection = $1, target_budget = $2, member_count = $3, updated_at = NOW()
           WHERE id = 1`,
          [totalCollection, targetBudget, memberCount]
        );
        const finance = await fetchFinanceState(pool, { includeMembers: true });
        return res.status(200).json(finance);
      }

      if (req.method === 'POST' && route === 'admin/finance/expenses') {
        checkAdmin(req);
        await ensureFinanceInitialized(pool);
        const body = await readJsonBody(req);
        const title = String(body.title || '').trim().slice(0, 160);
        const category = String(body.category || 'Transport').trim().slice(0, 64) || 'Other';
        const amount = Math.round(Number(body.amount));
        const status = body.status === 'PLANNED' ? 'PLANNED' : 'PAID';
        if (!title || !Number.isFinite(amount) || amount <= 0) {
          throw new HttpError(400, 'Expense title and positive amount are required');
        }
        const expRes = await pool.query(
          `INSERT INTO picnic_expenses (title, category, amount, status, spent_at)
           VALUES ($1, $2, $3, $4, NOW())
           RETURNING *`,
          [title, category, amount, status]
        );
        const finance = await fetchFinanceState(pool, { includeMembers: true });
        return res.status(200).json({ expense: toExpenseView(expRes.rows[0]), finance });
      }

      match = route.match(/^admin\/finance\/expenses\/([^/]+)(?:\/delete)?$/);
      if ((req.method === 'DELETE' || req.method === 'POST') && match) {
        checkAdmin(req);
        const expId = parseTripId(match[1]);
        const delRes = await pool.query(
          'DELETE FROM picnic_expenses WHERE id = $1 RETURNING id',
          [expId]
        );
        if (delRes.rowCount === 0) {
          throw new HttpError(404, 'Expense not found');
        }
        const finance = await fetchFinanceState(pool, { includeMembers: true });
        return res.status(200).json({ ok: true, id: expId, finance });
      }

      if (req.method === 'GET' && route === 'public/messages') {
        const messages = await fetchRecentMessages(pool);
        return res.status(200).json({ messages });
      }

      if (req.method === 'POST' && route === 'public/messages') {
        const body = await readJsonBody(req);
        const authorName = String(body.authorName || '').trim().slice(0, 120);
        const messageText = String(body.body || '').trim().slice(0, 500);
        if (!authorName || !messageText) {
          throw new HttpError(400, 'Name and comment are required');
        }
        const linkedTripId = await resolveOptionalLatestTripId(pool);
        const msgRes = await pool.query(
          `INSERT INTO trip_messages (trip_id, author_name, author_role, body, created_at)
           VALUES ($1, $2, 'participant', $3, NOW())
           RETURNING *`,
          [linkedTripId, authorName, messageText]
        );
        return res.status(200).json(toMessageView(msgRes.rows[0]));
      }

      match = route.match(/^public\/trips\/([^/]+)$/);
      if (req.method === 'GET' && match) {
        const token = decodeURIComponent(match[1]);
        const result = await pool.query(
          'SELECT * FROM picnic_trips WHERE public_token = $1',
          [token]
        );
        if (result.rowCount === 0) {
          throw new HttpError(404, 'Trip not found');
        }
        return res.status(200).json(toTripView(result.rows[0], false));
      }

      match = route.match(/^public\/trips\/([^/]+)\/messages$/);
      if (req.method === 'POST' && match) {
        const token = decodeURIComponent(match[1]);
        const trip = await resolvePublicTrip(pool, token);
        const body = await readJsonBody(req);
        const authorName = String(body.authorName || '').trim().slice(0, 120);
        const messageText = String(body.body || '').trim().slice(0, 500);
        if (!authorName || !messageText) {
          throw new HttpError(400, 'Name and comment are required');
        }
        const msgRes = await pool.query(
          `INSERT INTO trip_messages (trip_id, author_name, author_role, body, created_at)
           VALUES ($1, $2, 'participant', $3, NOW())
           RETURNING *`,
          [trip.id, authorName, messageText]
        );
        return res.status(200).json(toMessageView(msgRes.rows[0]));
      }

      match = route.match(/^public\/trips\/([^/]+)\/live$/);
      if (req.method === 'GET' && match) {
        const token = decodeURIComponent(match[1]);
        const trip = await resolvePublicTrip(pool, token);
        const rawViewerId = (url.searchParams.get('viewerId') || '').trim().slice(0, 64);
        const rawViewerName = (url.searchParams.get('viewerName') || '').trim().slice(0, 120);
        if (rawViewerId && rawViewerName) {
          await pool.query(
            `INSERT INTO trip_viewers (trip_id, viewer_id, name, last_seen_at)
             VALUES ($1, $2, $3, NOW())
             ON CONFLICT (trip_id, viewer_id)
             DO UPDATE SET name = EXCLUDED.name, last_seen_at = NOW()`,
            [trip.id, rawViewerId, rawViewerName]
          );
        }

        const [trailRes, extras, newerLiveRes] = await Promise.all([
          pool.query(
            `SELECT id, trip_id, latitude, longitude, speed_kph, recorded_at
             FROM (
               SELECT id, trip_id, latitude, longitude, speed_kph, recorded_at
               FROM trip_locations
               WHERE trip_id = $1
               ORDER BY recorded_at DESC, id DESC
               LIMIT 200
             ) recent
             ORDER BY recorded_at ASC, id ASC`,
            [trip.id]
          ),
          fetchTripExtras(pool, trip.id),
          trip.status !== 'LIVE'
            ? pool.query(
                `SELECT id FROM picnic_trips WHERE status = 'LIVE' AND id <> $1 LIMIT 1`,
                [trip.id]
              )
            : Promise.resolve({ rowCount: 0 }),
        ]);
        const trail = trailRes.rows.map(toLocationView);
        const location = trail.length ? trail[trail.length - 1] : null;
        return res.status(200).json({
          trip: toTripView(trip, false),
          location,
          trail,
          messages: extras.messages,
          attendance: extras.attendance,
          newerLiveAvailable: newerLiveRes.rowCount > 0,
        });
      }

      match = route.match(/^public\/trips\/([^/]+)\/location$/);
      if (req.method === 'GET' && match) {
        const token = decodeURIComponent(match[1]);
        const tripRes = await pool.query(
          'SELECT id FROM picnic_trips WHERE public_token = $1',
          [token]
        );
        if (tripRes.rowCount === 0) {
          throw new HttpError(404, 'Trip not found');
        }
        const locRes = await pool.query(
          `SELECT * FROM trip_locations
           WHERE trip_id = $1
           ORDER BY recorded_at DESC, id DESC
           LIMIT 1`,
          [tripRes.rows[0].id]
        );
        return res.status(200).json(locRes.rowCount ? toLocationView(locRes.rows[0]) : null);
      }

      throw new HttpError(404, 'Endpoint not found');
    } catch (err) {
      const status = err.status || err.statusCode || 500;
      const message = status >= 500 && !err.statusCode
        ? 'Internal server error'
        : err.message;
      return res.status(status).json({ error: message });
    }
  };
}

export default createHandler();
