import { Response, NextFunction } from 'express';
import { pool } from '../db';
import { AuthRequest } from '../middleware/auth';
import { RidePostDto, RidePostType } from '../types/ride';
import { RIDE_FEED_SELECT_SQL, parsePositiveIntParam } from './ridesFeedSql';

//Allowed values for the optional ?type= query filter
const VALID_POST_TYPES: ReadonlySet<RidePostType> = new Set(['request', 'offer']);

interface ParsedTimestamp {
  provided: boolean;
  valid: boolean;
  value?: string;
  ms?: number;
}

// Validates an optional ISO-8601 timestamp query param (?from= or ?to=).
// - Missing or blank strings are treated as "not provided" (filter skipped).
// - Non-strings (e.g. duplicate query params) or unparseable dates are marked invalid.
function parseTimestampQuery(rawValue: unknown): ParsedTimestamp {
  if (rawValue === undefined) {
    return { provided: false, valid: true };
  }
  if (typeof rawValue !== 'string') {
    return { provided: true, valid: false };
  }
  const trimmed = rawValue.trim();
  if (trimmed === '') {
    return { provided: false, valid: true };
  }
  // Date.parse returns epoch milliseconds, or NaN if the string is not a valid date
  const ms = Date.parse(trimmed);
  if (Number.isNaN(ms)) {
    return { provided: true, valid: false };
  }
  return { provided: true, valid: true, value: trimmed, ms };
}

// GET /api/communities/:id/rides
// Returns all non-cancelled ('open' and 'matched') ride posts in the community,
// supporting optional ?type, ?search, ?from, and ?to query filters.
export async function listCommunityRides(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    // Defensive check: requireAuth should have already set req.userId
    const userId = req.userId;
    if (!userId) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    // Defensive check: requireApprovedMember already validates :id,
    // but we parse it cleanly here so TypeScript knows it is a positive number
    const communityId = parsePositiveIntParam(req.params.id);
    if (communityId === null) {
      res.status(400).json({ error: 'Invalid community ID.' });
      return;
    }

    // Parameterized SQL inputs:
    // $1 = caller's userId (used inside RIDE_FEED_SELECT_SQL for isAuthor & hasResponded)
    // $2 = target communityId
    const params: unknown[] = [userId, communityId];
    const conditions: string[] = [
      'rp.community_id = $2',
      "rp.status <> 'cancelled'", // Keep 'open' and 'matched' posts and hide cancelled rides
    ];

    // Optional ?type=request|offer filter
    if (req.query.type !== undefined) {
      if (typeof req.query.type !== 'string') {
        res.status(400).json({ error: "Invalid type filter. Must be 'request' or 'offer'." });
        return;
      }
      const trimmedType = req.query.type.trim();
      if (trimmedType !== '') {
        if (!VALID_POST_TYPES.has(trimmedType as RidePostType)) {
          res.status(400).json({ error: "Invalid type filter. Must be 'request' or 'offer'." });
          return;
        }
        params.push(trimmedType);
        conditions.push(`rp.post_type = $${params.length}`);
      }
    }

    // Optional ?search=<text> filter (legacy single-field search across origin or destination).
    // Whitespace-only values trim to '' and are ignored so no unnecessary ILIKE clause is added.
    if (typeof req.query.search === 'string') {
      const trimmedSearch = req.query.search.trim();
      if (trimmedSearch.length > 0) {
        //wraps the text in %...% so "haifa" matches "Haifa Merkaz" or "Hof HaCarmel, Haifa"
        params.push(`%${trimmedSearch}%`);
        //storing params.length so both origin and destination reuse the same placeholder pointing to the single value in params
        const idx = params.length;
        conditions.push(`(rp.origin ILIKE $${idx} OR rp.destination ILIKE $${idx})`);
      }
    }

    // Optional ?origin=<text> and ?destination=<text> Moovit-style route search:
    // - origin only: matches rides posted from origin
    // - destination only: matches rides posted to destination
    // - both origin and destination: matches rides posted from origin OR to destination,
    //   ranking rides matching both ahead of partial matches
    const trimmedOrigin = typeof req.query.origin === 'string' ? req.query.origin.trim() : '';
    const trimmedDestination =
      typeof req.query.destination === 'string' ? req.query.destination.trim() : '';
    let orderByClause = 'rp.departure_time ASC, rp.created_at DESC';

    if (trimmedOrigin.length > 0 && trimmedDestination.length > 0) {
      params.push(`%${trimmedOrigin}%`);
      const originIdx = params.length;
      params.push(`%${trimmedDestination}%`);
      const destIdx = params.length;
      conditions.push(`(rp.origin ILIKE $${originIdx} OR rp.destination ILIKE $${destIdx})`);
      orderByClause = `CASE WHEN rp.origin ILIKE $${originIdx} AND rp.destination ILIKE $${destIdx} THEN 0 ELSE 1 END ASC, rp.departure_time ASC, rp.created_at DESC`;
    } else if (trimmedOrigin.length > 0) {
      params.push(`%${trimmedOrigin}%`);
      conditions.push(`rp.origin ILIKE $${params.length}`);
    } else if (trimmedDestination.length > 0) {
      params.push(`%${trimmedDestination}%`);
      conditions.push(`rp.destination ILIKE $${params.length}`);
    }

    // Optional ?username=<text> filter: case-insensitive match on poster's display name (full_name)
    if (typeof req.query.username === 'string') {
      const trimmedUsername = req.query.username.trim();
      if (trimmedUsername.length > 0) {
        params.push(`%${trimmedUsername}%`);
        conditions.push(`u.full_name ILIKE $${params.length}`);
      }
    }

    // Optional ?from=<ISO>&to=<ISO> departure time window
    const fromParsed = parseTimestampQuery(req.query.from);
    if (fromParsed.provided && !fromParsed.valid) {
      res.status(400).json({ error: 'Invalid "from" timestamp.' });
      return;
    }

    const toParsed = parseTimestampQuery(req.query.to);
    if (toParsed.provided && !toParsed.valid) {
      res.status(400).json({ error: 'Invalid "to" timestamp.' });
      return;
    }

    // Reject inverted windows where the start timestamp is after the end timestamp
    if (
      fromParsed.ms !== undefined &&
      toParsed.ms !== undefined &&
      fromParsed.ms > toParsed.ms
    ) {
      res.status(400).json({ error: '"from" timestamp must not be after "to" timestamp.' });
      return;
    }

    if (fromParsed.value !== undefined) {
      params.push(fromParsed.value);
      conditions.push(`rp.departure_time >= $${params.length}`);
    }

    if (toParsed.value !== undefined) {
      params.push(toParsed.value);
      conditions.push(`rp.departure_time <= $${params.length}`);
    }

    // Build final query: exact origin+destination matches first (when both given),
    // then soonest departure first, then newest posts as tie-breaker
    const sql = `
      ${RIDE_FEED_SELECT_SQL}
      WHERE ${conditions.join(' AND ')}
      ORDER BY ${orderByClause}
    `;
    //running the query
    const result = await pool.query<RidePostDto>(sql, params);
    res.status(200).json(result.rows);
  } catch (err) {
    // Forward unexpected DB/runtime errors to Express's global error handler
    next(err);
  }
}