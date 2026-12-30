export const RIDE_FEED_SELECT_SQL = `
SELECT
  rp.id,
  rp.community_id AS "communityId",
  rp.author_id AS "authorId",
  u.full_name AS "authorName",
  rp.post_type AS "postType",
  rp.origin,
  rp.destination,
  rp.departure_time AS "departureTime",
  rp.seats_total AS "seatsTotal",
  rp.seats_available AS "seatsAvailable",
  rp.status,
  rp.notes,
  rp.created_at AS "createdAt",
  (rp.author_id = $1) AS "isAuthor",
  EXISTS (
    SELECT 1
    FROM ride_responses rr
    WHERE rr.post_id = rp.id
      AND rr.responder_id = $1
      AND rr.status = 'accepted'
  ) AS "hasResponded",
  (
    SELECT rr.status
    FROM ride_responses rr
    WHERE rr.post_id = rp.id
      AND rr.responder_id = $1
    LIMIT 1
  ) AS "myResponseStatus",
  CASE
    WHEN rp.author_id = $1 THEN (
      SELECT COUNT(*)::int
      FROM ride_responses rr
      WHERE rr.post_id = rp.id
        AND rr.status = 'pending'
    )
    ELSE 0
  END AS "pendingCount",
  (
    SELECT COUNT(*)::int
    FROM ride_responses rr
    WHERE rr.post_id = rp.id
      AND rr.status = 'accepted'
  ) AS "acceptedCount"
FROM ride_posts rp
JOIN users u ON u.id = rp.author_id
`;

//Parses a route/query parameter into a strict positive integer (1, 2, 3, ...).
//Returns null for missing values, non-digit strings ("abc", "1.5", "-3"), or "0".
export function parsePositiveIntParam(rawValue: unknown): number | null {
  if (typeof rawValue !== 'string' && typeof rawValue !== 'number') {
    return null;
  }
  //Reject negatives, decimals, empty strings, or mixed text like "12abc"
  const text = String(rawValue).trim();
  if (!/^\d+$/.test(text)) {
    return null;
  }
  const parsed = Number(text);
  //Ensure the number is a safe positive integer
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}