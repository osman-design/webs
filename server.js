/**
 * WebReach — Twilio Call Server
 * 
 * This server handles outbound AI calls via Twilio.
 * Required because Twilio calls must be initiated server-side.
 *
 * SETUP:
 *   npm install
 *   Add your keys to .env
 *   node server.js
 *
 * DEPLOY FREE:
 *   Push to GitHub → deploy on Render.com (free tier)
 *   Or: Railway.app → deploy from GitHub (free tier)
 *   Or: run locally + ngrok for testing
 */

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const twilio = require('twilio');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const client = twilio(process.env.TWILIO_SID, process.env.TWILIO_TOKEN);

/**
 * POST /call
 * Body: { to, script, leadName }
 * Initiates an outbound AI call with the given script.
 */
app.post('/call', async (req, res) => {
  const { to, script, leadName } = req.body;

  if (!to || !script) {
    return res.status(400).json({ error: 'Missing to or script' });
  }

  // Clean script for TwiML (remove stage directions like [OPENING])
  const cleanScript = script
    .replace(/\[.*?\]\s*/g, '')
    .replace(/"/g, '&quot;')
    .replace(/&/g, '&amp;')
    .slice(0, 1500);

  // Build TwiML — the AI voice reads the script
  const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="Polly.Joanna-Neural" rate="90%">${cleanScript}</Say>
  <Pause length="5"/>
  <Gather input="speech" timeout="10" action="${process.env.SERVER_URL}/response" method="POST">
    <Say voice="Polly.Joanna-Neural">Are you interested in learning more? Please say yes or no.</Say>
  </Gather>
  <Say voice="Polly.Joanna-Neural">Thank you for your time. We will send you more information. Have a wonderful day.</Say>
</Response>`;

  try {
    const call = await client.calls.create({
      to,
      from: process.env.TWILIO_NUMBER,
      twiml,
      record: true,
      statusCallback: `${process.env.SERVER_URL}/status`,
      statusCallbackEvent: ['completed', 'no-answer', 'busy', 'failed'],
      statusCallbackMethod: 'POST',
      machineDetection: 'Enable',
    });

    res.json({ success: true, callSid: call.sid, status: call.status });
  } catch (err) {
    console.error('Twilio error:', err.message);
    res.status(500).json({ error: err.message, code: err.code });
  }
});

/**
 * POST /response
 * Twilio calls this when the prospect speaks (after Gather)
 */
app.post('/response', (req, res) => {
  const speech = (req.body.SpeechResult || '').toLowerCase();
  const interested = speech.includes('yes') || speech.includes('sure') || speech.includes('ok') || speech.includes('interested');

  const twiml = interested
    ? `<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="Polly.Joanna-Neural">Excellent! We will have one of our designers contact you within 24 hours with a free website proposal. Thank you so much!</Say></Response>`
    : `<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="Polly.Joanna-Neural">No problem at all. If you ever need a website in the future, please don't hesitate to reach out. Have a great day!</Say></Response>`;

  res.type('text/xml').send(twiml);
});

/**
 * POST /status
 * Twilio calls this when call status changes
 */
app.post('/status', (req, res) => {
  const { CallSid, CallStatus, CallDuration, RecordingUrl } = req.body;
  console.log(`Call ${CallSid}: ${CallStatus} | Duration: ${CallDuration}s | Recording: ${RecordingUrl}`);
  // In production, save this to your database
  // and push to the dashboard via WebSocket
  res.sendStatus(200);
});

/**
 * GET /health
 */
app.get('/health', (req, res) => {
  res.json({ status: 'ok', twilio: !!process.env.TWILIO_SID });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`WebReach server running on port ${PORT}`));
