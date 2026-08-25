const { recordResult, updateJob } = require('./jobStore');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Replace {{field}} placeholders in a template string with values from a data object.
function renderTemplate(template, data = {}) {
  if (!template) return template;
  return template.replace(/{{\s*([\w.]+)\s*}}/g, (match, key) => {
    return Object.prototype.hasOwnProperty.call(data, key) ? String(data[key]) : match;
  });
}

/**
 * Sends bulk email in batches to avoid overwhelming the SMTP provider
 * and to stay under provider rate limits.
 *
 * @param {import('nodemailer').Transporter} transporter
 * @param {string} jobId
 * @param {Array<{email: string, [key: string]: any}>} recipients
 * @param {{ subject: string, text?: string, html?: string, fromEmail: string }} message
 * @param {{ batchSize: number, batchDelayMs: number }} options
 */
async function sendBulkEmail(transporter, jobId, recipients, message, options) {
  const { batchSize, batchDelayMs } = options;
  updateJob(jobId, { status: 'processing' });

  for (let i = 0; i < recipients.length; i += batchSize) {
    const batch = recipients.slice(i, i + batchSize);

    // Send each email in the batch concurrently, but batches sequentially.
    await Promise.all(
      batch.map(async (recipient) => {
        const { email, ...templateData } = recipient;
        try {
          const info = await transporter.sendMail({
            from: message.fromEmail,
            to: email,
            subject: renderTemplate(message.subject, templateData),
            text: message.text ? renderTemplate(message.text, templateData) : undefined,
            html: message.html ? renderTemplate(message.html, templateData) : undefined,
          });
          recordResult(jobId, { email, status: 'sent', messageId: info.messageId });
        } catch (err) {
          recordResult(jobId, { email, status: 'failed', error: err.message });
        }
      })
    );

    // Pause between batches (skip delay after the last batch).
    if (i + batchSize < recipients.length && batchDelayMs > 0) {
      await sleep(batchDelayMs);
    }
  }

  const job = require('./jobStore').getJob(jobId);
  updateJob(jobId, {
    status: job.failed === 0 ? 'completed' : job.sent === 0 ? 'failed' : 'completed_with_errors',
  });
}

module.exports = { sendBulkEmail, renderTemplate };
