# Bulk Email API

A small Express API for sending bulk email via SMTP, with:
- Batched sending (avoids provider rate limits)
- Per-recipient status tracking (sent / failed with error message)
- Basic templating (`{{name}}` style placeholders per recipient)
- Async processing — the request returns immediately with a job ID; poll for progress
- API-key auth and request rate limiting

## Setup

```bash
npm install
cp .env.example .env
# edit .env with your SMTP credentials
npm start
```

Works with any SMTP provider: Gmail (with an app password), Amazon SES SMTP, Mailgun,
SendGrid SMTP, Postmark, etc. Just set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`.

## Usage

### 1. Send bulk email

```bash
curl -X POST http://localhost:3000/api/bulk-email \
  -H "Content-Type: application/json" \
  -H "x-api-key: YOUR_API_KEY" \
  -d '{
    "subject": "Hello {{name}}!",
    "html": "<p>Hi {{name}}, thanks for signing up.</p>",
    "recipients": [
      "plain@example.com",
      { "email": "jane@example.com", "name": "Jane" }
    ]
  }'
```

Response:
```json
{
  "jobId": "1b2e3f...",
  "status": "queued",
  "totalRecipients": 2,
  "statusUrl": "/api/bulk-email/1b2e3f..."
}
```

### 2. Check job status

```bash
curl http://localhost:3000/api/bulk-email/1b2e3f... \
  -H "x-api-key: YOUR_API_KEY"
```

Response:
```json
{
  "id": "1b2e3f...",
  "status": "completed",
  "totalRecipients": 2,
  "sent": 2,
  "failed": 0,
  "results": [
    { "email": "plain@example.com", "status": "sent", "messageId": "..." },
    { "email": "jane@example.com", "status": "sent", "messageId": "..." }
  ],
  "createdAt": "...",
  "updatedAt": "..."
}
```

## Configuration (.env)

| Variable | Description |
|---|---|
| `PORT` | Server port (default 3000) |
| `API_KEY` | Required header `x-api-key` for all requests |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` | SMTP connection details |
| `SMTP_USER` / `SMTP_PASS` | SMTP credentials |
| `FROM_EMAIL` | Default From address (can be overridden per-request) |
| `BATCH_SIZE` | Emails sent concurrently per batch (default 20) |
| `BATCH_DELAY_MS` | Pause between batches in ms (default 1000) |
| `MAX_RECIPIENTS_PER_REQUEST` | Hard cap per request (default 5000) |

## Notes / production considerations

- **Job storage is in-memory.** Jobs disappear on restart and don't work across multiple
  instances. For production, swap `jobStore.js` for Redis, a database, or a real queue
  (e.g. BullMQ + Redis) so jobs survive restarts and scale horizontally.
- **Deliverability**: use a domain with SPF/DKIM/DMARC configured, and a provider meant
  for bulk sending (SES, Mailgun, SendGrid, Postmark) rather than a personal Gmail account,
  which will throttle or block bulk sends.
- **Unsubscribe / compliance**: for marketing email, you're legally required (CAN-SPAM,
  GDPR, etc.) to include an unsubscribe mechanism and honor opt-outs. This starter doesn't
  include suppression-list handling — add one before sending real marketing campaigns.
- **Large recipient lists**: for tens of thousands+ recipients, move the job off the
  request/response cycle entirely into a background worker process reading from a queue.
