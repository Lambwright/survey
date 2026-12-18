// 90-day photo deletion without a cron (the account is at its cron cap).
// Runs in the background when Ben opens the job list. Small batches: this
// account's per-invocation subrequest ceiling is low (~8, see HANDOFF).
// The R2 lifecycle rule (180 days) is the backstop if nobody opens the list.

export const PURGE_BATCH = 2;
const DAY = 86_400_000;

export async function purgeDue(env, store, now = new Date()) {
  const days = Number(env.PHOTO_RETENTION_DAYS) || 90;
  const due = await store.dueForPurge(new Date(now.getTime() - days * DAY), PURGE_BATCH);
  for (const { id } of due) {
    const keys = await store.photoKeys(id);
    for (let i = 0; i < keys.length; i += 1000) await env.PHOTOS.delete(keys.slice(i, i + 1000));
    await store.markPurged(id);
    await store.logEvent({ surveyId: id, actor: "system", action: "photos_purged", detail: { count: keys.length, retentionDays: days } });
  }
  return due.length;
}
