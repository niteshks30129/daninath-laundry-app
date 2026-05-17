/**
 * Audit log retention is enforced via Firestore TTL on the `expiresAt`
 * Timestamp field of every doc in /auditLogs. Documents become eligible
 * for deletion once `expiresAt` is in the past; the actual delete is
 * eventually consistent (Google's TTL service scans daily, usually
 * removes within 24 h of expiry).
 *
 * Configure the TTL policy ONCE per project:
 *   Firebase Console → Firestore → Time-to-live (TTL)
 *   → Create policy → Collection: auditLogs, Field: expiresAt
 *
 * Spark-plan-friendly: no Cloud Function or scheduler needed.
 */
export const AUDIT_LOG_RETENTION_DAYS = 15;
export const AUDIT_LOG_RETENTION_MS =
  AUDIT_LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000;
