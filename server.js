require('dotenv').config();
const express = require('express');
const rateLimit = require('express-rate-limit');
const { v4: uuidv4 } = require('uuid');

const { createTransport } = require('./mailer');
const { createJob, getJob } = require('./jobStore');
const { sendBulkEmail } = require('./bulkSend');

const app = express();
app.use(express.json({ limit: '10mb' }));

const PORT = process.env.PORT || 3000;
const BATCH_SIZE = Number(process.env.BATCH_SIZE || 20);
const BATCH_DELAY_MS = Number(process.env.BATCH_DELAY_MS || 1000);
const MAX_RECIPIENTS_PER_REQUEST = Number(process.env.MAX_RECIPIENTS_PER_REQUEST || 5000);
const FROM_EMAIL = process.env.FROM_EMAIL;

const transporter = createTransport();

// ---- Auth middleware (simple API key) ----
function requireApiKey(req, res, next) {
  const key = req.header('x-api-key');
  if (!process.env.API_KEY) {
    return res.status(500).json({ error: 'Server misconfigured: API_KEY not set' });
  }
  if (!key || key !== process.env.API_KEY) {
    return res.status(401).json({ error: 'Unauthorized: missing or invalid x-api-key header' });
  }
  next();
}

// ---- Rate limiting: protects the endpoint itself from abuse ----
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 30, // 30 bulk-send requests per window per IP
  standardHeaders: true,
  legacyHeaders: false,
});

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateBulkRequest(body) {
  const errors = [];

  if (!body.subject || typeof body.subject !== 'string') {
    errors.push('subject is required and must be a string');
  }
  if (!body.text && !body.html) {
    errors.push('at least one of text or html body is required');
  }
  if (!Array.isArray(body.recipients) || body.recipients.length === 0) {
    errors.push('recipients must be a non-empty array');
  } else {
    if (body.recipients.length > MAX_RECIPIENTS_PER_REQUEST) {
      errors.push(`recipients exceeds max of ${MAX_RECIPIENTS_PER_REQUEST} per request`);
    }
    body.recipients.forEach((r, idx) => {
      const email = typeof r === 'string' ? r : r?.email;
      if (!email || !EMAIL_REGEX.test(email)) {
        errors.push(`recipients[${idx}] has an invalid or missing email`);
      }
    });
  }

  return errors;
}

// Normalize recipients to objects: "a@b.com" -> { email: "a@b.com" }
function normalizeRecipients(recipients) {
  return recipients.map((r) => (typeof r === 'string' ? { email: r } : r));
}

// ---- Routes ----

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

/**
 * POST /api/bulk-email
 * Body:
 * {
 *   "subject": "Hello {{name}}",
 *   "text": "Hi {{name}}, ...",          // optional if html provided
 *   "html": "<p>Hi {{name}}</p>",         // optional if text provided
 *   "fromEmail": "Custom <from@x.com>",   // optional, defaults to FROM_EMAIL env
 *   "recipients": [
 *     "plain@example.com",
 *     { "email": "templated@example.com", "name": "Jane" }
 *   ]
 * }
 *
 * Returns immediately with a jobId; sending happens asynchronously in the background.
 * Poll GET /api/bulk-email/:jobId for status.
 */
app.post('/api/bulk-email', requireApiKey, limiter, (req, res) => {
  const errors = validateBulkRequest(req.body);
  if (errors.length > 0) {
    return res.status(400).json({ error: 'Validation failed', details: errors });
  }

  const recipients = normalizeRecipients(req.body.recipients);
  const jobId = uuidv4();
  createJob(jobId, recipients.length);

  const message = {
    subject: req.body.subject,
    text: req.body.text,
    html: req.body.html,
    fromEmail: req.body.fromEmail || FROM_EMAIL,
  };

  // Fire-and-forget: process in the background so the request returns immediately.
  sendBulkEmail(transporter, jobId, recipients, message, {
    batchSize: BATCH_SIZE,
    batchDelayMs: BATCH_DELAY_MS,
  }).catch((err) => {
    console.error(`Job ${jobId} crashed:`, err);
  });

  res.status(202).json({
    jobId,
    status: 'queued',
    totalRecipients: recipients.length,
    statusUrl: `/api/bulk-email/${jobId}`,
  });
});

/**
 * GET /api/bulk-email/:jobId
 * Returns current status/progress of a bulk send job.
 */
app.get('/api/bulk-email/:jobId', requireApiKey, (req, res) => {
  const job = getJob(req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: 'Job not found' });
  }
  res.json(job);
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`Bulk email API listening on port ${PORT}`);
});
