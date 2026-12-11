// Friends: you see each other's shared activities, streaks and stats only after one asked and the other
// accepted. One row per pair: user_id asked friend_id; status 'pending' until accepted.
import { db } from '../db.js';

/** SQL for "the ids of my friends" (one ? = my id, twice). */
export const FRIEND_IDS = `SELECT friend_id FROM friendships WHERE user_id = ? AND status = 'accepted'
  UNION SELECT user_id FROM friendships WHERE friend_id = ? AND status = 'accepted'`;

const pair = (a, b) => db.prepare('SELECT * FROM friendships WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)').get(a, b, b, a);

/** You and your friends can see each other; everyone else is a stranger. */
export function areFriends(a, b) {
  if (Number(a) === Number(b)) return true;
  return pair(Number(a), Number(b))?.status === 'accepted';
}

export function friendIds(userId) {
  return db.prepare(FRIEND_IDS).all(userId, userId).map((r) => r.friend_id);
}

/** none | friends | sent (you asked) | received (they asked you) */
export function relation(me, other) {
  if (Number(me) === Number(other)) return 'me';
  const p = pair(Number(me), Number(other));
  if (!p) return 'none';
  if (p.status === 'accepted') return 'friends';
  return p.user_id === Number(me) ? 'sent' : 'received';
}

/** Ask someone; if they already asked you, that's a yes and you're friends. */
export function requestFriend(me, other) {
  const p = pair(me, other);
  if (!p) db.prepare(`INSERT INTO friendships (user_id, friend_id, status) VALUES (?, ?, 'pending')`).run(me, other);
  else if (p.status === 'pending' && p.friend_id === me) db.prepare(`UPDATE friendships SET status = 'accepted', accepted_at = datetime('now') WHERE user_id = ? AND friend_id = ?`).run(p.user_id, p.friend_id);
  return relation(me, other);
}

/** Decline a request, take back your own, or end a friendship. */
export function removeFriend(me, other) {
  db.prepare('DELETE FROM friendships WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)').run(me, other, other, me);
  return relation(me, other);
}
