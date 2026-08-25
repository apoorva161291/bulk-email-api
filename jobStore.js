// Simple in-memory job store. For production/multi-instance deployments,
// swap this for Redis, a database table, or a proper job queue (e.g. BullMQ).

const jobs = new Map();

function createJob(id, totalRecipients) {
  const job = {
    id,
    status: 'queued', // queued | processing | completed | completed_with_errors | failed
    totalRecipients,
    sent: 0,
    failed: 0,
    results: [], // { email, status: 'sent'|'failed', error?, messageId? }
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  jobs.set(id, job);
  return job;
}

function getJob(id) {
  return jobs.get(id);
}

function updateJob(id, patch) {
  const job = jobs.get(id);
  if (!job) return null;
  Object.assign(job, patch, { updatedAt: new Date().toISOString() });
  return job;
}

function recordResult(id, result) {
  const job = jobs.get(id);
  if (!job) return null;
  job.results.push(result);
  if (result.status === 'sent') job.sent += 1;
  else job.failed += 1;
  job.updatedAt = new Date().toISOString();
  return job;
}

module.exports = { createJob, getJob, updateJob, recordResult };
