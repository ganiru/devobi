import express from 'express';
import cors from 'cors';
import compression from 'compression';
import helmet from 'helmet';
import multer from 'multer';
import crypto, { randomUUID } from 'crypto';
import rateLimit from 'express-rate-limit';
import dotenv from 'dotenv';
import { GoogleGenAI } from "@google/genai";
import { google } from 'googleapis';
import { createServer } from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import path from 'path';
import { fileURLToPath } from 'url';

import fs from 'fs';

import { renderHead } from './seo/head.js';
import { getJsonLdForPath } from './seo/jsonld.js';
import { ALLOWED_CSV_MIME, inspectCsv, MAX_CSV_BYTES } from './lib/csv.js';

dotenv.config({ path: '.env.local' });
//dotenv.config(); // fallback to .env

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set('trust proxy', 1);
const port = process.env.PORT || 3001;

// One canonical host: send www.devobi.com to https://devobi.com with a 301,
// so search engines see a single URL. Railway issues TLS for the www domain.
app.use((req, res, next) => {
    const host = (req.headers.host || '').split(':')[0].toLowerCase();
    if (host === 'www.devobi.com' && (req.method === 'GET' || req.method === 'HEAD')) {
        res.redirect(301, `https://devobi.com${req.originalUrl}`);
        return;
    }
    next();
});

// Rotated after the old path was harvested from a public bundle. Overridable so
// the next rotation is an env change, not a deploy.
const sendMailWebhook =
    process.env.N8N_SEND_MAIL_WEBHOOK_URL ||
    'https://n8n.example.com/webhook/REDACTED';

// The gateway Worker serves the CSV path only and expects GATEWAY_TOKEN, so a
// gateway URL here can only ever 401/404 — which surfaces to visitors as a 502.
if (/\.workers\.dev(\/|$)/.test(sendMailWebhook)) {
    console.warn(
        '[SendMail] N8N_SEND_MAIL_WEBHOOK_URL points at the gateway Worker; send-mail must post to n8n directly.'
    );
}

// Lead reactivation intake. The browser never learns this URL or this secret:
// both live only in the server environment. See infra/README.md for rotation.
const n8nReactivateWebhook = process.env.N8N_REACTIVATE_WEBHOOK_URL || '';
const n8nWebhookSecret = process.env.N8N_WEBHOOK_SECRET || '';
const turnstileSecretKey = process.env.TURNSTILE_SECRET_KEY || '';
const googleSheetId = process.env.GOOGLE_SHEET_ID || process.env.VITE_GOOGLE_SHEET_ID;
const googleCalendarId = process.env.GOOGLE_CALENDAR_ID || process.env.VITE_GOOGLE_CALENDAR_ID || 'primary';
const schedulingTimeZone = 'America/Chicago';

// --- OpenAI Realtime (WebRTC) config -------------------------------------
// Swap-in alternative to the Gemini Live WebSocket proxy below. The browser
// talks to OpenAI directly over WebRTC once it has this short-lived token,
// so this endpoint's only job is to mint that token server-side (the real
// OPENAI_API_KEY never reaches the browser). Session persona/tools/voice
// are still owned by the client (see voiceAgentService.ts), matching how
// the Gemini `setup` message is sent client-side today.
const OPENAI_REALTIME_MODEL = process.env.OPENAI_REALTIME_MODEL || 'gpt-realtime-2';
const OPENAI_CLIENT_SECRET_TTL_SECONDS = 300; // short-lived on purpose; re-minted per session

async function createOpenAIRealtimeClientSecret() {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
        throw new Error('OPENAI_API_KEY is not configured on the server.');
    }

    // NOTE: this hits OpenAI's `POST /v1/realtime/client_secrets` endpoint.
    // Schema here reflects the GA Realtime API as documented in 2026 --
    // re-check https://platform.openai.com/docs/api-reference/realtime-sessions
    // if OpenAI has revised the session config shape since.
    const response = await fetch('https://api.openai.com/v1/realtime/client_secrets', {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            expires_after: { anchor: 'created_at', seconds: OPENAI_CLIENT_SECRET_TTL_SECONDS },
            session: {
                type: 'realtime',
                model: OPENAI_REALTIME_MODEL,
                output_modalities: ['audio'],
                // Deliberately no instructions/voice/tools here -- the client
                // sends a `session.update` event over the WebRTC data channel
                // right after connecting, the same way it sends Gemini's
                // `setup` message today. Keeps persona/tool config in one
                // place (the client) instead of duplicated server + client.
            },
        }),
    });

    if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`OpenAI client secret request failed: ${response.status} ${errorText}`);
    }

    const data = await response.json();
    // GA response shape: { value: "ek_...", expires_at, session: {...} }
    return { clientSecret: data.value, expiresAt: data.expires_at, model: OPENAI_REALTIME_MODEL };
}

// Real addresses live in .env.local only, so the committed source shows
// placeholders. Set these in the deploy environment too.
const defaultEmailFrom = process.env.MAIL_FROM_EMAIL || 'info@example.com';
const ownerLeadEmail = process.env.OWNER_EMAIL || 'owner@example.com';
const sellerLeadsEmail = process.env.SELLER_LEADS_EMAIL || 'sellerleads@example.com';

type EmailPayload = {
    from?: string;
    to: string;
    subject: string;
    html: string;
    text: string;
};

async function sendEmail(payload: EmailPayload) {
    const response = await fetch(sendMailWebhook, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'x-devobi-key': process.env.AUTH_HEADER || ''
        },
        body: JSON.stringify({ ...payload, from: payload.from || defaultEmailFrom }),
        signal: AbortSignal.timeout(15000),
    });

    const responseText = await response.text();
    if (!response.ok) {
        throw new Error(`Email provider returned HTTP ${response.status}: ${responseText}`);
    }

    return { success: true };
}

function getGoogleAuth() {
    const serviceAccountJson = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
    const serviceAccount = serviceAccountJson
        ? JSON.parse(serviceAccountJson)
        : {
            client_email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
            private_key: process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY?.replace(/\\n/g, '\n'),
        };

    if (!serviceAccount.client_email || !serviceAccount.private_key) {
        throw new Error('Google service account credentials are not configured on the server.');
    }

    return new google.auth.JWT({
        email: serviceAccount.client_email,
        key: serviceAccount.private_key,
        scopes: [
            'https://www.googleapis.com/auth/spreadsheets',
            'https://www.googleapis.com/auth/calendar',
        ],
    });
}

async function addCRMLead(data: any, sheetName: string = 'Leads') {
    if (!googleSheetId) throw new Error('GOOGLE_SHEET_ID is not configured on the server.');
    const auth = getGoogleAuth();
    const sheets = google.sheets({ version: 'v4', auth });
    const headers = ['Timestamp', 'Name', 'Phone', 'Email', 'Notes', 'Source'];
    const spreadsheet = await sheets.spreadsheets.get({ spreadsheetId: googleSheetId });
    let leadsSheet = spreadsheet.data.sheets?.find((sheet) => sheet.properties?.title === sheetName);

    if (!leadsSheet) {
        const created = await sheets.spreadsheets.batchUpdate({
            spreadsheetId: googleSheetId,
            requestBody: { requests: [{ addSheet: { properties: { title: sheetName } } }] },
        });
        leadsSheet = created.data.replies?.[0]?.addSheet;
    }

    if (!leadsSheet?.properties?.title) throw new Error('Unable to create or find the Leads sheet.');
    const sheetTitle = leadsSheet.properties.title;
    const existingHeaders = await sheets.spreadsheets.values.get({
        spreadsheetId: googleSheetId,
        range: `${sheetTitle}!A1:F1`,
    });

    if (!existingHeaders.data.values?.length) {
        await sheets.spreadsheets.values.update({
            spreadsheetId: googleSheetId,
            range: `${sheetTitle}!A1:F1`,
            valueInputOption: 'RAW',
            requestBody: { values: [headers] },
        });
    }

    const appended = await sheets.spreadsheets.values.append({
        spreadsheetId: googleSheetId,
        range: `${sheetTitle}!A:F`,
        valueInputOption: 'RAW',
        insertDataOption: 'INSERT_ROWS',
        requestBody: {
            values: [[
                data.timestamp || new Date().toISOString(),
                data.name || '',
                data.phone || '',
                data.email || '',
                data.notes || '',
                data.source || 'Aura Voice AI',
            ]],
        },
    });

    const updatedRange = appended.data.updates?.updatedRange || '';
    const rowMatch = updatedRange.match(/![A-Z]+(\d+):/);
    return { success: true, row: rowMatch ? Number(rowMatch[1]) : undefined, sheetId: googleSheetId };
}

async function createConsultationEvent(event: any) {
    if (!event) throw new Error('event is required');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(event.date || '') || !/^\d{2}:\d{2}$/.test(event.time || '')) {
        throw new Error('Appointment date/time must use YYYY-MM-DD and HH:mm format');
    }

    const auth = getGoogleAuth();
    const calendar = google.calendar({ version: 'v3', auth });
    const startDateTime = `${event.date}T${event.time}:00`;
    const endDate = new Date(`${event.date}T${event.time}:00Z`);
    endDate.setUTCHours(endDate.getUTCHours() + 1);
    const endDateTime = `${endDate.toISOString().slice(0, 19)}`;
    const description = [
        event.description || '',
        event.guestEmail ? `Guest email: ${event.guestEmail}` : '',
        'Calendar invitation email was not sent because service accounts cannot invite attendees without Domain-Wide Delegation.',
    ].filter(Boolean).join('\n');
    const created = await calendar.events.insert({
        calendarId: googleCalendarId,
        sendUpdates: 'none',
        requestBody: {
            summary: event.title || 'VISIA Consultation',
            description,
            start: { dateTime: startDateTime, timeZone: schedulingTimeZone },
            end: { dateTime: endDateTime, timeZone: schedulingTimeZone },
        },
    });

    return {
        success: true,
        eventId: created.data.id,
        eventLink: created.data.htmlLink,
        startTime: created.data.start?.dateTime,
        inviteSent: false,
    };
}

async function bookConsultation(data: any, sheetName: string = 'Leads') {
    const companyName = cleanField(data.companyName, 120, true) || cleanField(data.title, 120, true) || 'Aura AI Voice Concierge';
    const crm = await addCRMLead(data, sheetName);
    const calendar = await createConsultationEvent({
        title: `${companyName} Consultation - ${data.name}`,
        date: data.preferredDate,
        time: data.preferredTime,
        guestEmail: data.email,
        description: [
            `Client: ${data.name}`,
            `Phone: ${data.phone}`,
            `Email: ${data.email}`,
            `Notes: ${data.notes || ''}`,
            '',
            `Booked via Aura AI Voice Concierge - ${companyName}`,
        ].join('\n'),
    });

    let email: { success: boolean; error?: string } = { success: false, error: 'Email was not attempted.' };
    try {
        email = await sendEmail({
            to: data.email,
            subject: `Your ${companyName} consultation is reserved`,
            text: [
                `Hello ${data.name},`,
                '',
                `Your ${companyName} consultation has been reserved.`,
                `Date: ${data.preferredDate}`,
                `Time: ${data.preferredTime} (Central Time)`,
                `Calendar event: ${calendar.eventLink || 'available on your calendar'}`,
                '',
                'Our team will follow up with any additional details.',
            ].join('\n'),
            html: `<div>
                <p>Hello ${escapeHtmlText(String(data.name || ''))},</p>
                <p>Your ${escapeHtmlText(companyName)} consultation has been reserved.</p>
                <p><strong>Date:</strong> ${escapeHtmlText(String(data.preferredDate || ''))}<br>
                <strong>Time:</strong> ${escapeHtmlText(String(data.preferredTime || ''))} (Central Time)</p>
                ${calendar.eventLink ? `<p><a href="${calendar.eventLink}">View calendar event</a></p>` : ''}
                <p>Our team will follow up with any additional details.</p>
            </div>`,
        });
    } catch (error: any) {
        console.error('Consultation confirmation email error:', error);
        email = { success: false, error: error.message || 'Failed to send confirmation email.' };
    }

    return { crm, calendar, email };
}

// CORS allowlist. Only our own origins (plus local dev) may call the API from
// a browser. Requests with no Origin header (curl, server-to-server, same-origin
// document loads) are allowed.
const ALLOWED_ORIGIN_PATTERNS = [
    /^https:\/\/(www\.)?devobi\.com$/,
    /^https:\/\/[a-z0-9-]+\.up\.railway\.app$/,
    /^http:\/\/localhost(:\d+)?$/,
    /^http:\/\/127\.0\.0\.1(:\d+)?$/,
];
app.use(
    cors({
        origin: (origin, callback) => {
            if (!origin || ALLOWED_ORIGIN_PATTERNS.some((pattern) => pattern.test(origin))) {
                callback(null, true);
                return;
            }
            callback(null, false);
        },
    }),
);

// Gzip/brotli responses. The JS bundle is ~630 kB raw, so this is a large win.
app.use(compression());

/**
 * Security headers.
 *
 * NOTE: these MUST be real HTTP response headers. The previous
 * `<meta http-equiv="Content-Security-Policy">` in index.html had no effect —
 * browsers ignore CSP delivered that way (it only supports a few legacy
 * directives such as frame-ancestors / sandbox, and is a documented footgun).
 */
app.use(
    helmet({
        contentSecurityPolicy: {
            useDefaults: false,
            directives: {
                'default-src': ["'self'"],
                'base-uri': ["'self'"],
                'form-action': ["'self'", 'https://calendly.com'],
                'object-src': ["'none'"],
                'frame-ancestors': ["'none'"],
                'script-src': [
                    "'self'",
                    "'unsafe-inline'",
                    "'unsafe-eval'",
                    'blob:',
                    'https://www.googletagmanager.com',
                    'https://player.vimeo.com',
                    'https://www.loom.com',
                    'https://www.calendly.com',
                    'https://www.google.com/recaptcha/',
                    'https://www.gstatic.com/recaptcha/',
                    'https://challenges.cloudflare.com',
                ],
                // Vite inlines a small amount of critical CSS; 'unsafe-inline' is
                // required here. Remove once styles are fully extracted.
                'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
                'font-src': ["'self'", 'https://fonts.gstatic.com', 'data:'],
                'img-src': [
                    "'self'",
                    'data:',
                    'blob:',
                    'https:',
                ],
                'media-src': ["'self'", 'blob:', 'https://*.vimeocdn.com'],
                'frame-src': [
                    'https://player.vimeo.com',
                    'https://www.loom.com',
                    'https://calendly.com',
                    'https://www.google.com/recaptcha/',
                    'https://recaptcha.google.com/recaptcha/',
                    'https://challenges.cloudflare.com',
                ],
                'connect-src': [
                    "'self'",
                    'ws:',
                    'wss:',
                    'https://generativelanguage.googleapis.com',
                    'https://www.google-analytics.com',
                    'https://n8n-production-6955.up.railway.app',
                    'https://vimeo.com',
                    'https://*.vimeo.com',
                    'https://api.openai.com',
                    'https://api.vapi.ai/call/web',
                    'https://*.sentry.io/*',
                    'https://*.daily.co',
                    'https://*.dailywebrtc.com',
                    'https://*.dailywebrtc.net',
                    'https://www.google.com/recaptcha/',
                    'https://challenges.cloudflare.com',
                ],
                'worker-src': ["'self'", 'blob:'],
                'manifest-src': ["'self'"],
                'upgrade-insecure-requests': [],
            },
        },
        // The voice agents use WebRTC + AudioWorklet and an embeddable Calendly
        // iframe, so cross-origin isolation stays off deliberately.
        crossOriginEmbedderPolicy: false,
        crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
        crossOriginResourcePolicy: { policy: 'cross-origin' },
        referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
        // Railway terminates TLS in front of this app.
        hsts: { maxAge: 15552000, includeSubDomains: true, preload: false },
    }),
);

app.use(express.json());

// Relay Gemini Live traffic so the browser never receives the server API key.
const medspaLiveWss = new WebSocketServer({ noServer: true });

medspaLiveWss.on('connection', (client) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        client.close(1011, 'Gemini API key is not configured on the server.');
        return;
    }

    const upstream = new WebSocket(
        `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(apiKey)}`
    );
    const pendingMessages: WebSocket.RawData[] = [];

    const closeConnections = (code = 1011, reason = 'Gemini Live upstream connection closed.') => {
        if (client.readyState === WebSocket.OPEN || client.readyState === WebSocket.CONNECTING) {
            client.close(code, reason.slice(0, 123));
        }
        if (upstream.readyState === WebSocket.OPEN || upstream.readyState === WebSocket.CONNECTING) {
            upstream.close();
        }
    };

    client.on('message', (message) => {
        if (upstream.readyState === WebSocket.OPEN) {
            upstream.send(message);
        } else if (upstream.readyState === WebSocket.CONNECTING) {
            pendingMessages.push(message);
        }
    });

    upstream.on('open', () => {
        console.log('[GeminiProxy] Upstream connection opened');
        for (const message of pendingMessages.splice(0)) {
            if (client.readyState !== WebSocket.OPEN) break;
            upstream.send(message);
        }
    });

    upstream.on('message', (message) => {
        try {
            // Forward raw message directly to client
            if (client.readyState === WebSocket.OPEN) {
                client.send(message);
            }
        } catch (error) {
            console.error('[GeminiProxy] Error forwarding message to client:', error);
            // Forward parsing error to client
            if (client.readyState === WebSocket.OPEN) {
                client.send(JSON.stringify({
                    error: {
                        message: 'Failed to parse Gemini response',
                        code: 'PARSE_ERROR'
                    }
                }));
            }
        }
    });

    client.on('close', () => closeConnections(1000, 'Browser session closed.'));
    client.on('error', (error) => {
        console.error('[GeminiProxy] Client WebSocket error:', error);
        closeConnections();
    });
    upstream.on('close', (code, reason) => {
        const upstreamReason = reason.toString() || `Gemini closed the connection with code ${code}.`;
        console.error('[GeminiProxy] Medspa Gemini Live upstream closed:', code, upstreamReason);
        // Forward the error to the client
        if (client.readyState === WebSocket.OPEN) {
            client.send(JSON.stringify({
                error: {
                    message: upstreamReason,
                    code: code
                }
            }));
        }
        closeConnections(1011, upstreamReason);
    });
    upstream.on('error', (error) => {
        console.error('[GeminiProxy] Medspa Gemini Live proxy error:', error.message);
        // Forward the error to the client
        if (client.readyState === WebSocket.OPEN) {
            client.send(JSON.stringify({
                error: {
                    message: error.message,
                    code: 1011
                }
            }));
        }
        closeConnections(1011, error.message);
    });
});


// API Route for Gemini
app.post('/api/chat', async (req, res) => {
    try {
        const { history, userInput } = req.body;
        const apiKey = process.env.GEMINI_API_KEY;

        if (!apiKey) {
            return res.status(500).json({ error: "Gemini API Key not configured on server." });
        }

        const ai = new GoogleGenAI({ apiKey });

        // Single source of truth: prompts/system-prompt.txt
        const systemInstruction = fs.readFileSync(
            path.join(__dirname, 'prompts', 'system-prompt.txt'),
            'utf-8'
        );

        // Transform history into Gemini format
        const contents = history.map((msg: any) => ({
            role: msg.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: msg.content }]
        }));

        // Add current user input
        contents.push({
            role: 'user',
            parts: [{ text: userInput }]
        });

        const result = await ai.models.generateContent({
            model: process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite-preview',
            contents: contents,
            config: {
                systemInstruction: systemInstruction,
                temperature: 0.7,
                topP: 0.9,
            },
        });

        res.json({ text: result.text || "I'm sorry, I couldn't process that request." });
    } catch (error) {
        console.error("Server-side Gemini Error:", error);
        res.status(500).json({ error: "Failed to communicate with AI." });
    }
});

// NOTE: /api/submit-lead was removed. It proxied req.body verbatim into a public
// n8n webhook and echoed upstream errors back to the caller, and nothing in the
// app ever posted to it. Demo/voice forms use /api/send-mail; CSV intake uses
// /api/reactivate.

// ---------------------------------------------------------------------------
// Lead reactivation CSV intake
//
// The public /reactivate page used to POST the CSV straight to a public n8n
// webhook, carrying a header secret that was baked into the client bundle by
// `vite define`. That made the webhook an unauthenticated upload endpoint: any
// bot could POST an empty body and n8n would run (and alert) for every one.
//
// The browser now posts here instead. This endpoint holds the n8n URL and
// secret, verifies Turnstile server-side, validates the file (size, MIME,
// magic bytes, encoding, row/column caps), sanitises formula-injection
// payloads, and only then forwards the cleaned CSV upstream.
// ---------------------------------------------------------------------------

const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
// Headroom for multipart boundaries and the text fields around the file.
const MAX_REACTIVATE_REQUEST_BYTES = MAX_CSV_BYTES + 64 * 1024;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

class UploadRejected extends Error {
    constructor(readonly code: string) {
        super(code);
        this.name = 'UploadRejected';
    }
}

const reactivateUpload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: MAX_CSV_BYTES,
        files: 1,
        fields: 12,
        fieldSize: 4 * 1024,
        parts: 20,
    },
    fileFilter: (_req, file, cb) => {
        if (!ALLOWED_CSV_MIME.has((file.mimetype || '').toLowerCase())) {
            cb(new UploadRejected('unsupported_file_type'));
            return;
        }
        if (!/\.csv$/i.test(file.originalname || '')) {
            cb(new UploadRejected('unsupported_file_type'));
            return;
        }
        cb(null, true);
    },
}).single('csv_file');

function requestIp(req: express.Request): string | undefined {
    const cloudflareIp = req.headers['cf-connecting-ip'];
    if (typeof cloudflareIp === 'string' && cloudflareIp.trim()) return cloudflareIp.trim();
    return req.ip;
}

/** Trims, strips control characters and caps the length of a text field. */
function cleanField(value: unknown, maxLength: number, singleLine = false): string {
    if (typeof value !== 'string') return '';
    let cleaned = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
    if (singleLine) cleaned = cleaned.replace(/[\r\n]+/g, ' ');
    return cleaned.trim().slice(0, maxLength);
}

type TurnstileResult =
    | { ok: true }
    | { ok: false; reason: 'missing_token' | 'rejected' | 'unavailable' | 'not_configured' };

async function verifyTurnstileToken(token: string, remoteIp?: string): Promise<TurnstileResult> {
    if (!turnstileSecretKey) {
        console.error('[Reactivate] TURNSTILE_SECRET_KEY is not configured; refusing uploads.');
        return { ok: false, reason: 'not_configured' };
    }
    if (!token) return { ok: false, reason: 'missing_token' };

    const body = new URLSearchParams({ secret: turnstileSecretKey, response: token });
    if (remoteIp) body.set('remoteip', remoteIp);

    try {
        const response = await fetch(TURNSTILE_VERIFY_URL, {
            method: 'POST',
            body,
            signal: AbortSignal.timeout(8000),
        });

        if (!response.ok) {
            console.error('[Reactivate] Turnstile siteverify returned HTTP', response.status);
            return { ok: false, reason: 'unavailable' };
        }

        const result = (await response.json()) as { success?: boolean; 'error-codes'?: string[] };
        if (result.success === true) return { ok: true };

        console.warn('[Reactivate] Turnstile rejected a token:', (result['error-codes'] || []).join(',') || 'no codes');
        return { ok: false, reason: 'rejected' };
    } catch (error) {
        console.error(
            '[Reactivate] Turnstile verification failed:',
            error instanceof Error ? error.message : error,
        );
        return { ok: false, reason: 'unavailable' };
    }
}

app.post('/api/reactivate', (req, res) => {
    if (!hasAccessCookie(req)) {
        return res.status(401).json({ success: false, error: 'unauthorized' });
    }

    const declaredLength = Number(req.headers['content-length'] || 0);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_REACTIVATE_REQUEST_BYTES) {
        return res.status(413).json({ success: false, error: 'file_too_large' });
    }

    reactivateUpload(req, res, async (uploadError: unknown) => {
        try {
            if (uploadError) {
                if (uploadError instanceof UploadRejected) {
                    return res.status(415).json({ success: false, error: uploadError.code });
                }
                if (uploadError instanceof multer.MulterError) {
                    if (uploadError.code === 'LIMIT_FILE_SIZE') {
                        return res.status(413).json({ success: false, error: 'file_too_large' });
                    }
                    console.warn('[Reactivate] Rejected malformed upload:', uploadError.code);
                    return res.status(400).json({ success: false, error: 'invalid_upload' });
                }
                console.warn(
                    '[Reactivate] Upload parsing failed:',
                    uploadError instanceof Error ? uploadError.message : uploadError,
                );
                return res.status(400).json({ success: false, error: 'invalid_upload' });
            }

            const file = req.file;
            if (!file || !file.buffer?.length) {
                return res.status(400).json({ success: false, error: 'missing_csv' });
            }

            const fields = req.body as Record<string, unknown>;
            const agentName = cleanField(fields.agent_name, 120, true);
            const agentEmail = cleanField(fields.agent_email, 200, true).toLowerCase();
            const agentPhone = cleanField(fields.agent_phone, 40, true);
            const emailSignature = cleanField(fields.email_signature, 1000);
            const campaignName = cleanField(fields.campaign_name, 120, true) || 'Reactivation Campaign';

            if (!agentName || !EMAIL_PATTERN.test(agentEmail)) {
                return res.status(400).json({ success: false, error: 'invalid_agent_details' });
            }
            if (agentPhone.replace(/\D/g, '').length < 7) {
                return res.status(400).json({ success: false, error: 'invalid_agent_details' });
            }

            // Verify the bot challenge before doing any heavy work.
            const turnstile = await verifyTurnstileToken(
                cleanField(fields['cf-turnstile-response'], 2048, true),
                requestIp(req),
            );
            if (turnstile.ok === false) {
                if (turnstile.reason === 'not_configured' || turnstile.reason === 'unavailable') {
                    return res.status(503).json({ success: false, error: 'verification_unavailable' });
                }
                return res.status(403).json({ success: false, error: 'captcha_failed' });
            }

            const inspection = inspectCsv(file.buffer);
            if (inspection.ok === false) {
                console.warn('[Reactivate] Rejected CSV:', inspection.reason);
                return res.status(400).json({ success: false, error: inspection.reason });
            }

            if (!n8nReactivateWebhook || !n8nWebhookSecret) {
                console.error(
                    '[Reactivate] N8N_REACTIVATE_WEBHOOK_URL / N8N_WEBHOOK_SECRET are not configured; refusing uploads.',
                );
                return res.status(503).json({ success: false, error: 'intake_not_configured' });
            }

            const requestId = randomUUID();
            const payload = new FormData();
            // Forward the sanitised CSV, never the raw upload.
            payload.append('csv_file', new Blob([inspection.csv], { type: 'text/csv' }), `leads-${requestId}.csv`);
            payload.append('agent_name', agentName);
            payload.append('agent_phone', agentPhone);
            payload.append('agent_email', agentEmail);
            payload.append('email_signature', emailSignature);
            payload.append('campaign_name', campaignName);
            payload.append('source', 'devobi.com/reactivate');
            payload.append('request_id', requestId);

            let upstream: Response;
            try {
                upstream = await fetch(n8nReactivateWebhook, {
                    method: 'POST',
                    headers: {
                        'x-devobi-key': n8nWebhookSecret,
                        'x-request-id': requestId,
                    },
                    body: payload,
                    signal: AbortSignal.timeout(20000),
                });
            } catch (error) {
                console.error(
                    `[Reactivate] ${requestId} upstream request failed:`,
                    error instanceof Error ? error.message : error,
                );
                return res.status(502).json({ success: false, error: 'upstream_unreachable' });
            }

            if (upstream.ok) {
                console.log(`[Reactivate] ${requestId} accepted: ${inspection.rows} rows, ${inspection.columns} columns`);
                return res.status(200).json({ success: true, rows: inspection.rows });
            }

            // Log the upstream detail for ourselves; never echo it to the browser.
            const detail = await upstream.text().catch(() => '');
            console.error(`[Reactivate] ${requestId} upstream HTTP ${upstream.status}:`, detail.slice(0, 300));

            if (upstream.status === 429) {
                res.setHeader('Retry-After', upstream.headers.get('retry-after') || '60');
                return res.status(429).json({ success: false, error: 'rate_limited' });
            }
            if (upstream.status === 400 || upstream.status === 413 || upstream.status === 415) {
                return res.status(400).json({ success: false, error: 'rejected_upstream' });
            }
            if (upstream.status === 401 || upstream.status === 403) {
                console.error(
                    '[Reactivate] Upstream rejected our credentials. Check N8N_WEBHOOK_SECRET against the n8n header-auth credential.',
                );
                return res.status(503).json({ success: false, error: 'intake_not_configured' });
            }
            return res.status(502).json({ success: false, error: 'upstream_error' });
        } catch (error) {
            console.error(
                '[Reactivate] Unhandled intake error:',
                error instanceof Error ? error.stack || error.message : error,
            );
            if (!res.headersSent) {
                return res.status(500).json({ success: false, error: 'internal_error' });
            }
        }
    });
});

// Proxy route for send-mail webhook (avoids browser CORS restrictions)
// Mail forms. This used to forward req.body verbatim into the n8n webhook while
// attaching the header secret, so anyone who found the endpoint had an open
// relay that could send from any sender to any recipient. It now accepts only
// browser-shaped same-origin requests, rate limits per IP, allowlists the four
// fields it forwards, pins the sender, bounds sizes, and never echoes upstream
// detail. The visitor auto-reply stays possible, so `to` is validated as an
// address rather than pinned to one of ours.
// Raised from 6 to 40 while Loom takes are being recorded: a repeatable demo
// burns a tight window in a couple of rehearsals. This still throttles a bot
// hammering one address, which is what the limit is there for.
const sendMailLimiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    max: 40,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'Too many messages from this network. Please try again shortly.' },
});

const MAX_MAIL_BODY_BYTES = 64 * 1024;
const MAX_MAIL_TEXT = 40000;

// Origin/Referer are client-controlled, so this is a speed bump for scanners
// rather than a security boundary; it costs legitimate forms nothing.
function isSiteOrigin(req: { get: (name: string) => string | undefined }): boolean {
    for (const candidate of [req.get('origin'), req.get('referer')]) {
        if (!candidate) continue;
        try {
            const { hostname } = new URL(candidate);
            if (
                hostname === 'devobi.com' ||
                hostname.endsWith('.devobi.com') ||
                hostname === 'localhost' ||
                hostname === '127.0.0.1' ||
                hostname.endsWith('.up.railway.app')
            ) {
                return true;
            }
        } catch {
            // Malformed Origin/Referer: fall through and reject.
        }
    }
    return false;
}

// ---------------------------------------------------------------------------
// Private-page passphrase
//
// /sendmail and /reactivate are owner-only tools. The passphrase used to be
// compared in the browser, so it shipped inside the public bundle and the check
// could be skipped by flipping component state. It now lives only in the server
// environment, attempts are rate limited, and a correct entry returns an
// httpOnly, HMAC-signed cookie so a reload does not ask again.
const ACCESS_COOKIE = 'devobi_access';
const ACCESS_TTL_MS = 12 * 60 * 60 * 1000;

const sitePassphrase = process.env.SITE_PASSPHRASE || '';
const sitePassphraseSha256 = (process.env.SITE_PASSPHRASE_SHA256 || '').trim();

// Without a dedicated secret the signing key is per-process, so sessions simply
// expire on restart. That is a nuisance, not a hole, so boot is not blocked.
const accessSecret =
    process.env.AUTH_SESSION_SECRET ||
    process.env.SESSION_SECRET ||
    crypto.randomBytes(32).toString('hex');

const expectedPassDigest: Buffer | null = (() => {
    if (sitePassphraseSha256) {
        const parsed = Buffer.from(sitePassphraseSha256, 'hex');
        if (parsed.length === 32) return parsed;
        console.error('[Auth] SITE_PASSPHRASE_SHA256 is not a hex SHA-256 digest; every passphrase will be refused.');
        return null;
    }
    if (sitePassphrase) return crypto.createHash('sha256').update(sitePassphrase).digest();
    return null;
})();

if (!expectedPassDigest) {
    console.error(
        '[Auth] Neither SITE_PASSPHRASE nor SITE_PASSPHRASE_SHA256 is set; /sendmail and /reactivate stay locked.',
    );
}

const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'too_many_attempts' },
});

function accessSignature(expiresAt: number): string {
    return crypto.createHmac('sha256', accessSecret).update(`devobi-access:${expiresAt}`).digest('base64url');
}

function hasAccessCookie(req: { headers: { cookie?: string } }): boolean {
    const header = req.headers.cookie;
    if (!header) return false;
    const raw = header
        .split(';')
        .map((part) => part.trim())
        .find((part) => part.startsWith(`${ACCESS_COOKIE}=`));
    if (!raw) return false;
    let value: string;
    try {
        value = decodeURIComponent(raw.slice(ACCESS_COOKIE.length + 1));
    } catch {
        return false;
    }
    const [expiresRaw, signature] = value.split('.');
    const expiresAt = Number(expiresRaw);
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now() || !signature) return false;
    const expected = Buffer.from(accessSignature(expiresAt));
    const given = Buffer.from(signature);
    return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

app.get('/api/auth/session', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ authenticated: hasAccessCookie(req) });
});

app.post('/api/auth/verify', authLimiter, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!expectedPassDigest) {
        return res.status(503).json({ success: false, error: 'auth_not_configured' });
    }
    if (!isSiteOrigin(req)) {
        return res.status(403).json({ success: false, error: 'forbidden' });
    }
    const candidate = typeof req.body?.passphrase === 'string' ? req.body.passphrase.slice(0, 200) : '';
    if (!candidate) {
        return res.status(400).json({ success: false, error: 'invalid_passphrase' });
    }

    const given = crypto.createHash('sha256').update(candidate).digest();
    if (!crypto.timingSafeEqual(given, expectedPassDigest)) {
        console.warn(`[Auth] Wrong passphrase from ${req.ip}`);
        return res.status(401).json({ success: false, error: 'invalid_passphrase' });
    }

    const expiresAt = Date.now() + ACCESS_TTL_MS;
    res.cookie(ACCESS_COOKIE, `${expiresAt}.${accessSignature(expiresAt)}`, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        maxAge: ACCESS_TTL_MS,
        path: '/',
    });
    return res.json({ success: true });
});

app.post('/api/send-mail', sendMailLimiter, async (req, res) => {
    if (!hasAccessCookie(req)) {
        return res.status(401).json({ success: false, error: 'unauthorized' });
    }

    const declaredLength = Number(req.headers['content-length'] || 0);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_MAIL_BODY_BYTES) {
        return res.status(413).json({ success: false, error: 'payload_too_large' });
    }
    if (!req.is('application/json')) {
        return res.status(415).json({ success: false, error: 'unsupported_content_type' });
    }
    if (!isSiteOrigin(req)) {
        return res.status(403).json({ success: false, error: 'forbidden' });
    }

    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return res.status(400).json({ success: false, error: 'invalid_body' });
    }

    // Allowlisted fields only. Any `from`/`replyTo` the client sends is ignored.
    const to = cleanField(body.to, 200, true).toLowerCase();
    const subject = cleanField(body.subject, 200, true);
    const text = typeof body.text === 'string' ? body.text.slice(0, MAX_MAIL_TEXT) : '';
    const html = typeof body.html === 'string' ? body.html.slice(0, MAX_MAIL_TEXT) : '';

    if (!EMAIL_PATTERN.test(to) || !subject || (!text && !html)) {
        return res.status(400).json({ success: false, error: 'invalid_message' });
    }

    try {
        await sendEmail({
            from: defaultEmailFrom,
            to,
            subject,
            text: text || html.replace(/<[^>]+>/g, ' ').trim(),
            html: html || `<p>${text.replace(/\n/g, '<br>')}</p>`,
        });
        return res.status(200).json({ success: true });
    } catch (error) {
        console.error('[SendMail] delivery failed:', error instanceof Error ? error.message : error);
        return res.status(502).json({ success: false, error: 'send_failed' });
    }
});

// ---------------------------------------------------------------------------
// Public lead forms (`POST /api/lead`)
//
// /api/send-mail is a relay: the caller names the recipient. That is deliberate
// for forms with mixed audiences, but it also means anyone who finds the
// endpoint can send our branded mail to any address. Forms move here instead.
// The browser sends a flow id plus raw field values; the server alone decides
// who is written to and what the message says, in one request for both the
// owner notification and the visitor auto-reply.
//
// Porting another form: add a LEAD_FLOWS entry, then have the component post
// `{ flow, ...fields }` here. Keep /api/send-mail live until every form is moved.
// ---------------------------------------------------------------------------
const leadLimiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'Too many submissions from this network. Please try again shortly.' },
});

const MAX_LEAD_BODY_BYTES = 16 * 1024;
const CONSULT_CALENDLY_URL = process.env.CALENDLY_URL || 'https://calendly.com/example/consultation';
const FREE_PILOT_CALENDLY_URL = `${CONSULT_CALENDLY_URL}?utm_source=free_pilot&utm_campaign=pilot_launch`;
const VOICE_CALENDLY_URL = `${CONSULT_CALENDLY_URL}?utm_source=voice_page&utm_campaign=voice_agent`;
const PLUMBER_DEMO_NUMBER = process.env.PLUMBER_DEMO_NUMBER || '+1 (555) 010-0100';

/** Escapes visitor input before it is interpolated into an HTML email body. */
function escapeHtmlText(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function renderMarkdown(text: string): string {
    return escapeHtmlText(text)
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/\*(.+?)\*/g, '<em>$1</em>')
        .replace(/(https?:\/\/\S+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>')
        .replace(/\n/g, '<br>');
}
type LeadFields = Record<string, string>;

type LeadFieldSpec = {
    key: string;
    max: number;
    /** Keeps newlines (message bodies); other fields collapse to one line. */
    multiline?: boolean;
    required?: boolean;
};

type LeadMessage = {
    to: string;
    subject: string;
    text: (fields: LeadFields) => string;
    html: (fields: LeadFields) => string;
};

type LeadFlow = {
    /** Extra fields this flow accepts, beyond name/email/source. */
    fields?: LeadFieldSpec[];
    owner: LeadMessage;
    /** Omitted when the flow intentionally sends the visitor nothing. */
    visitor?: Omit<LeadMessage, 'to'>;
    /**
     * Defaults to true. The legacy demo widget never posts an address worth
     * validating, so it sets this false and requires its message instead.
     */
    requireContact?: boolean;
};

const LEAD_FLOWS: Record<string, LeadFlow> = {
    'plumber-pilot': {
        owner: {
            to: ownerLeadEmail,
            subject: 'New Plumber Voice Trial Request',
            text: ({ name, email, source }) =>
                [`Name: ${name}`, `Email: ${email}`, `Source: ${source}`].join('\n'),
            html: ({ name, email, source }) => `<div>
            <h2>New Plumber Voice Trial Request</h2>
            <p><strong>Name:</strong> ${escapeHtmlText(name)}</p>
            <p><strong>Email:</strong> ${escapeHtmlText(email)}</p>
            <p><strong>Source:</strong> ${escapeHtmlText(source)}</p>
          </div>`,
        },
        visitor: {
            subject: 'Next step: schedule your plumber voice agent pilot',
            text: ({ name }) => `Hi ${name},\n\nThank you for your interest in our free trial.
The next step is a quick 30-minute setup call. We'll listen to how you currently handle calls and get the AI voice agent running.
Choose a time that works for you here: ${CONSULT_CALENDLY_URL}
If none of the available slots work, just reply to this email and we'll find a time that does.
Looking forward to talking with you.
In the meantime, you can test it live (as a pretend customer) by calling this number ${PLUMBER_DEMO_NUMBER}. Use a fake name, number and address when prompted.`,
            html: ({ name }) => `<div>
              Hi ${escapeHtmlText(name)},
              <p>Thanks for submitting a Free Trial request for our AI Voice Agent. I'm excited to learn more about your business.</p>
              <p>The next step is a quick 30-minute setup call. We'll go over how you currently handle calls and get the AI voice agent running.</p>
              <p>Choose a time that works for you here: <a href='${CONSULT_CALENDLY_URL}' target="_blank" rel="noopener noreferrer">${CONSULT_CALENDLY_URL}</a></p>
              <p>If none of the available slots work, just reply to this email and we'll find a time that does.</p>
              <p>Looking forward to talking with you.</p>
              <p>In the meantime, you can test it live (as a pretend customer) by calling this number ${PLUMBER_DEMO_NUMBER}. Use a fake name, number and address when prompted.</p>
            </div>`,
        },
    },
    'free-pilot': {
        fields: [{ key: 'leads', max: 60 }],
        owner: {
            to: ownerLeadEmail,
            subject: 'New Free Pilot Application',
            text: ({ name, email, leads }) =>
                [`Name: ${name}`, `Email: ${email}`, `Dormant leads: ${leads}`].join('\n'),
            html: ({ name, email, leads }) => `<div>
                        <h2>New Free Pilot Application</h2>
                        <p><strong>Name:</strong> ${escapeHtmlText(name)}</p>
                        <p><strong>Email:</strong> ${escapeHtmlText(email)}</p>
                        <p><strong>Dormant leads:</strong> ${escapeHtmlText(leads)}</p>
                    </div>`,
        },
        visitor: {
            subject: 'Your Free Pilot Meeting Invite',
            text: ({ name }) => `Hi ${name},\n\nThank you for your interest in our free pilot.
The next step is a quick 30-minute consultation call. We'll go over how you currently handle leads, see where dormant contacts might be turning into missed revenue, and figure out whether the pilot is a good fit for you.
You can pick a time that works best for you here: ${CONSULT_CALENDLY_URL}
If none of the available slots work, just reply to this email and we'll find a time that does.
Looking forward to talking with you.`,
            html: ({ name }) => `<div>
                            Hi ${escapeHtmlText(name)},
                            <p>Thanks for submitting a Free Pilot request for our Lead Reactivation workflow. I'm excited to learn more about your business.</p>
                            <p>The next step is a quick 30-minute consultation call. We'll go over how you currently handle leads, see where dormant contacts might be turning into missed revenue, and figure out whether the pilot is a good fit for you.</p>
                            <p>You can pick a time that works best for you here: <a href='${FREE_PILOT_CALENDLY_URL}' target="_blank" rel="noopener noreferrer">${CONSULT_CALENDLY_URL}</a></p>
                            <p>If none of the available slots work, just reply to this email and we'll find a time that does.</p>
                            <p>Looking forward to talking with you.</p>
                        </div>`,
        },
    },
    'landing-page': {
        fields: [{ key: 'industry', max: 120 }, { key: 'leads', max: 60 }],
        owner: {
            to: ownerLeadEmail,
            subject: 'New Free Pilot Application',
            text: ({ name, email, industry, leads }) =>
                [`Name: ${name}`, `Email: ${email}`, `Industry: ${industry}`, `Dormant leads: ${leads}`].join('\n'),
            html: ({ name, email, industry, leads }) => `<div>
          <h2>New Free Pilot Application</h2>
          <p><strong>Name:</strong> ${escapeHtmlText(name)}</p>
          <p><strong>Email:</strong> ${escapeHtmlText(email)}</p>
          <p><strong>Industry:</strong> ${escapeHtmlText(industry)}</p>
          <p><strong>Dormant leads:</strong> ${escapeHtmlText(leads)}</p>
        </div>`,
        },
        visitor: {
            subject: 'Your Free Pilot Meeting Invite',
            text: ({ name }) => `Hi ${name},\n\nThank you for your interest in our free pilot. Please schedule your meeting here: ${CONSULT_CALENDLY_URL}\n\nBest regards,\nDevobi`,
            html: ({ name }) => `<div>
            Hi ${escapeHtmlText(name)},
            <p>Thanks for submitting a Free Pilot request for our Lead Reactivation workflow. I'm excited to learn more about your business.</p>
            <p>The next step is a quick 30-minute consultation call. We'll go over how you currently handle leads, see where dormant contacts might be turning into missed revenue, and figure out whether the pilot is a good fit for you.</p>
            <p>You can pick a time that works best for you here: ${CONSULT_CALENDLY_URL}</p>
            <p>If none of the available slots work, just reply to this email and we'll find a time that does.</p>
            <p>Looking forward to talking with you.</p>
          </div>`,
        },
    },
    'voice-demo': {
        fields: [{ key: 'businessType', max: 120 }],
        owner: {
            to: ownerLeadEmail,
            subject: 'New Phone Voice Agent Interest — Voice Demo',
            text: ({ name, email, businessType }) =>
                `Name: ${name}\nEmail: ${email}\nBusiness Type: ${businessType}`,
            html: ({ name, email, businessType }) => `<div>
            <h2>New Phone Voice Agent Interest</h2>
            <p><strong>Name:</strong> ${escapeHtmlText(name)}</p>
            <p><strong>Email:</strong> ${escapeHtmlText(email)}</p>
            <p><strong>Business Type:</strong> ${escapeHtmlText(businessType)}</p>
          </div>`,
        },
        visitor: {
            subject: 'Your 14-Day Free Pilot Request for Voice Agent',
            text: ({ name, businessType }) => `Hi ${name},\n\nThanks for your interest in the 14-day free pilot for Voice Agent. Choose a time for a quick kickoff call here: ${VOICE_CALENDLY_URL}\n\nWe look forward to learning more about your ${businessType} business.`,
            html: ({ name, businessType }) => `<div><p>Hi ${escapeHtmlText(name)},</p><p>Thanks for your interest in the 14-day free pilot for Voice Agent. Choose a time for a quick kickoff call using the link below:</p><p><a href="${VOICE_CALENDLY_URL}">Schedule your kickoff call</a></p><p>We look forward to learning more about your ${escapeHtmlText(businessType)} business.</p></div>`,
        },
    },
    'voice-landing': {
        fields: [{ key: 'industry', max: 120 }],
        owner: {
            to: ownerLeadEmail,
            subject: 'New 14-Day Free Pilot Request for Voice Agent',
            text: ({ name, email, industry }) => `Name: ${name}\nEmail: ${email}\nIndustry: ${industry}`,
            html: ({ name, email, industry }) => `<div><h2>New 14-Day Free Pilot Request for Voice Agent</h2><p><strong>Name:</strong> ${escapeHtmlText(name)}</p><p><strong>Email:</strong> ${escapeHtmlText(email)}</p><p><strong>Industry:</strong> ${escapeHtmlText(industry)}</p></div>`,
        },
        visitor: {
            subject: 'Your 14-Day Free Pilot Request for Voice Agent',
            text: ({ name, industry }) => `Hi ${name},\n\nThanks for your interest in the 14-day free pilot for Voice Agent. Choose a time for a quick kickoff call here: ${VOICE_CALENDLY_URL}\n\nWe look forward to learning more about your ${industry} business.`,
            html: ({ name, industry }) => `<div><p>Hi ${escapeHtmlText(name)},</p><p>Thanks for your interest in the 14-day free pilot for Voice Agent. Choose a time for a quick kickoff call using the link below:</p><p><a href="${VOICE_CALENDLY_URL}">Schedule your kickoff call</a></p><p>We look forward to learning more about your ${escapeHtmlText(industry)} business.</p></div>`,
        },
    },
    'workflow-audit': {
        fields: [
            { key: 'crm', max: 120 },
            { key: 'bottleneck', max: 200 },
            { key: 'message', max: 4000, multiline: true },
        ],
        owner: {
            to: ownerLeadEmail,
            subject: 'New Workflow Audit Request',
            text: ({ name, email, crm, bottleneck, message }) =>
                [
                    `Name: ${name}`,
                    `Email: ${email}`,
                    `Primary CRM: ${crm}`,
                    `Biggest bottleneck: ${bottleneck}`,
                    message ? `Details: ${message}` : '',
                ]
                    .filter(Boolean)
                    .join('\n'),
            html: ({ name, email, crm, bottleneck, message }) => `<div>
                        <h2>New Workflow Audit Request</h2>
                        <p><strong>Name:</strong> ${escapeHtmlText(name)}</p>
                        <p><strong>Email:</strong> ${escapeHtmlText(email)}</p>
                        <p><strong>Primary CRM:</strong> ${escapeHtmlText(crm)}</p>
                        <p><strong>Biggest bottleneck:</strong> ${escapeHtmlText(bottleneck)}</p>
                        ${message ? `<p><strong>Details:</strong> ${escapeHtmlText(message)}</p>` : ''}
                    </div>`,
        },
    },
    // The demo widget collects a name, email and phone but only ever mailed the
    // free-text message, so this flow keeps that shape rather than inventing one.
    'demo-lead': {
        requireContact: false,
        fields: [{ key: 'message', max: 4000, multiline: true, required: true }],
        owner: {
            to: sellerLeadsEmail,
            subject: 'New Lead from Demo Form - [EMAIL_ADDRESS]',
            text: ({ message }) => message,
            html: ({ message }) => `<p>${escapeHtmlText(message).replace(/\n/g, '<br>')}</p>`,
        },
    },
};

app.post('/api/lead', leadLimiter, async (req, res) => {
    const declaredLength = Number(req.headers['content-length'] || 0);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_LEAD_BODY_BYTES) {
        return res.status(413).json({ success: false, error: 'payload_too_large' });
    }
    if (!req.is('application/json')) {
        return res.status(415).json({ success: false, error: 'unsupported_content_type' });
    }
    if (!isSiteOrigin(req)) {
        return res.status(403).json({ success: false, error: 'forbidden' });
    }

    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return res.status(400).json({ success: false, error: 'invalid_body' });
    }

    // Honeypot: every real field is visible, this one is not. A filled value
    // means a form filler, so answer success (no retry) and send nothing.
    if (cleanField(body._honey, 100)) {
        return res.status(200).json({ success: true });
    }

    const flowId = cleanField(body.flow, 40, true).toLowerCase();
    const flow = LEAD_FLOWS[flowId];
    if (!flow) {
        return res.status(400).json({ success: false, error: 'unknown_flow' });
    }

    const fields: LeadFields = {
        name: cleanField(body.name, 120, true),
        email: cleanField(body.email, 200, true).toLowerCase(),
        source: cleanField(body.source, 200, true) || 'unknown',
    };

    // Only the fields the flow declares are read, so a caller cannot smuggle a
    // recipient, subject or template in through an unexpected key.
    for (const spec of flow.fields || []) {
        fields[spec.key] = cleanField(body[spec.key], spec.max, !spec.multiline);
    }

    if (flow.requireContact !== false && (!fields.name || !EMAIL_PATTERN.test(fields.email))) {
        return res.status(400).json({ success: false, error: 'invalid_fields' });
    }
    if ((flow.fields || []).some((spec) => spec.required && !fields[spec.key])) {
        return res.status(400).json({ success: false, error: 'missing_fields' });
    }

    try {
        await sendEmail({
            from: defaultEmailFrom,
            to: flow.owner.to,
            subject: flow.owner.subject,
            text: flow.owner.text(fields),
            html: flow.owner.html(fields),
        });
    } catch (error) {
        console.error(
            `[Lead:${flowId}] owner notification failed:`,
            error instanceof Error ? error.message : error,
        );
        return res.status(502).json({ success: false, error: 'send_failed' });
    }

    if (flow.visitor && EMAIL_PATTERN.test(fields.email)) {
        try {
            await sendEmail({
                from: defaultEmailFrom,
                to: fields.email,
                subject: flow.visitor.subject,
                text: flow.visitor.text(fields),
                html: flow.visitor.html(fields),
            });
        } catch (error) {
            // The lead is already captured. A failed auto-reply must not tell the
            // visitor their submission failed.
            console.error(
                `[Lead:${flowId}] visitor auto-reply failed:`,
                error instanceof Error ? error.message : error,
            );
        }
    }

    return res.status(200).json({ success: true });
});

// Referral bounty introductions (`POST /api/bounty`) — same shape as
// /api/lead: rate-limited, origin-checked, honeypot, server-owned recipients
// and message bodies. Owner gets the introduction details; the referrer gets
// a confirmation explaining Devobi will follow up.
const BOUNTY_INTRO_METHODS: Record<string, string> = {
    'group-email': 'Group email',
    'group-text': 'Group text',
    'permission-to-contact': 'Permission to contact (mention my name)',
};
const BOUNTY_BUSINESS_TYPES: Record<string, string> = {
    hvac: 'HVAC',
    plumber: 'Plumber',
    roofer: 'Roofer',
    other: 'Other',
};
const BOUNTY_HAS_LEADS: Record<string, string> = {
    yes: 'Yes',
    no: 'No',
    'not-sure': 'Not sure',
};

app.post('/api/bounty', leadLimiter, async (req, res) => {
    const declaredLength = Number(req.headers['content-length'] || 0);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_LEAD_BODY_BYTES) {
        return res.status(413).json({ success: false, error: 'payload_too_large' });
    }
    if (!req.is('application/json')) {
        return res.status(415).json({ success: false, error: 'unsupported_content_type' });
    }
    if (!isSiteOrigin(req)) {
        return res.status(403).json({ success: false, error: 'forbidden' });
    }
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return res.status(400).json({ success: false, error: 'invalid_body' });
    }
    if (cleanField(body._honey, 100)) {
        return res.status(200).json({ success: true });
    }
    const fields = {
        name: cleanField(body.name, 120, true),
        email: cleanField(body.email, 200, true).toLowerCase(),
        businessName: cleanField(body.businessName, 160, true),
        contractorName: cleanField(body.contractorName, 120, true),
        relationship: cleanField(body.relationship, 300, true),
        introMethod: BOUNTY_INTRO_METHODS[cleanField(body.introMethod, 40, true)] || '',
        contractorPhone: cleanField(body.contractorPhone, 40, true),
        contractorEmail: cleanField(body.contractorEmail, 200, true).toLowerCase(),
        businessType: BOUNTY_BUSINESS_TYPES[cleanField(body.businessType, 40, true)] || '',
        hasLeads: BOUNTY_HAS_LEADS[cleanField(body.hasLeads, 40, true)] || '',
        notes: cleanField(body.notes, 2000),
        consentConfirmed: body.consentConfirmed === true,
    };
    if (!fields.name || !EMAIL_PATTERN.test(fields.email) || !fields.businessName || !fields.relationship || !fields.introMethod || !fields.businessType || !fields.hasLeads || !fields.consentConfirmed) {
        return res.status(400).json({ success: false, error: 'invalid_fields' });
    }
    // At least one way to reach the contractor, and a given email must be valid.
    if (!fields.contractorPhone && !fields.contractorEmail) {
        return res.status(400).json({ success: false, error: 'missing_contractor_contact' });
    }
    if (fields.contractorEmail && !EMAIL_PATTERN.test(fields.contractorEmail)) {
        return res.status(400).json({ success: false, error: 'invalid_fields' });
    }
    try {
        await sendEmail({
            from: defaultEmailFrom,
            to: ownerLeadEmail,
            subject: `New Referral Bounty Introduction — ${fields.businessName}`,
            text: [
                `Referrer: ${fields.name} <${fields.email}>`,
                `Contractor business: ${fields.businessName}`,
                `Contractor name: ${fields.contractorName || '(not given)'}`,
                `How they know the contractor: ${fields.relationship}`,
                `Introduction method: ${fields.introMethod}`,
                `Contractor phone: ${fields.contractorPhone || '(not given)'}`,
                `Contractor email: ${fields.contractorEmail || '(not given)'}`,
                `Type of business: ${fields.businessType}`,
                `100+ old leads or estimates: ${fields.hasLeads}`,
                `Consent confirmed: yes`,
                fields.notes ? `Anything else: ${fields.notes}` : '',
            ].filter(Boolean).join('\n'),
            html: `<div>
          <h2>New Referral Bounty Introduction</h2>
          <p><strong>Referrer:</strong> ${escapeHtmlText(fields.name)} (${escapeHtmlText(fields.email)})</p>
          <p><strong>Contractor business:</strong> ${escapeHtmlText(fields.businessName)}</p>
          <p><strong>Contractor name:</strong> ${escapeHtmlText(fields.contractorName || '(not given)')}</p>
          <p><strong>How they know the contractor:</strong> ${escapeHtmlText(fields.relationship)}</p>
          <p><strong>Introduction method:</strong> ${escapeHtmlText(fields.introMethod)}</p>
          <p><strong>Contractor phone:</strong> ${escapeHtmlText(fields.contractorPhone || '(not given)')}</p>
          <p><strong>Contractor email:</strong> ${escapeHtmlText(fields.contractorEmail || '(not given)')}</p>
          <p><strong>Type of business:</strong> ${escapeHtmlText(fields.businessType)}</p>
          <p><strong>100+ old leads or estimates:</strong> ${escapeHtmlText(fields.hasLeads)}</p>
          <p><strong>Consent confirmed:</strong> yes</p>
          ${fields.notes ? `<p><strong>Anything else:</strong> ${escapeHtmlText(fields.notes).replace(/\n/g, '<br>')}</p>` : ''}
        </div>`,
        });
    } catch (error) {
        console.error('[Bounty] owner notification failed:', error instanceof Error ? error.message : error);
        return res.status(502).json({ success: false, error: 'send_failed' });
    }
    try {
        await sendEmail({
            from: defaultEmailFrom,
            to: fields.email,
            subject: 'Your Devobi referral introduction — received',
            text: `Hi ${fields.name},\n\nThanks for introducing ${fields.businessName} — we've received your referral. We'll reach out to the contractor, and we'll email you to confirm the referral is attributed to you. If anything changes on their end, just reply to this email and let us know.\n\nQuick recap: the $100 bounty is paid after the contractor completes the free 14-day pilot, becomes a paying client, and their first payment clears. Terms: https://devobi.com/referral-terms\n\nBest regards,\nDevobi`,
            html: `<div>
            Hi ${escapeHtmlText(fields.name)},
            <p>Thanks for introducing <strong>${escapeHtmlText(fields.businessName)}</strong> — we've received your referral. We'll reach out to the contractor, and we'll email you to confirm the referral is attributed to you. If anything changes on their end, just reply to this email and let us know.</p>
            <p>Quick recap: the $100 bounty is paid after the contractor completes the free 14-day pilot, becomes a paying client, and their first payment clears. <a href="https://devobi.com/referral-terms">Referral terms</a></p>
            <p>Best regards,<br>Devobi</p>
          </div>`,
        });
    } catch (error) {
        console.error('[Bounty] referrer confirmation failed:', error instanceof Error ? error.message : error);
    }
    return res.status(200).json({ success: true });
});

// --- Voice Agent Anti-Bot, Rate Limiting & Verification Infrastructure ---
// No hardcoded fallback salt: a known default would let anyone forge a voice
// session token. Without SESSION_SECRET a per-process key is used, so tokens
// simply expire on restart.
const VOICE_SESSION_SECRET =
    process.env.SESSION_SECRET ||
    process.env.AUTH_SESSION_SECRET ||
    crypto.randomBytes(32).toString('hex');
if (!process.env.SESSION_SECRET && !process.env.AUTH_SESSION_SECRET) {
    console.warn('[Voice] No SESSION_SECRET set; voice session tokens use a per-process key.');
}
const RECAPTCHA_SECRET_KEY = process.env.RECAPTCHA_SECRET_KEY || '';
const RECAPTCHA_VERIFY_URL = 'https://www.google.com/recaptcha/api/siteverify';

// Track used voice session tokens to enforce single-use booking per call
const usedVoiceSessionTokens = new Map<string, number>();

// Clean up expired nonces every 10 minutes
setInterval(() => {
    const now = Date.now();
    for (const [nonce, expiresAt] of usedVoiceSessionTokens.entries()) {
        if (now > expiresAt) {
            usedVoiceSessionTokens.delete(nonce);
        }
    }
}, 10 * 60 * 1000).unref();

function createVoiceSessionToken(siteKey: string): string {
    const expiresAt = Date.now() + 20 * 60 * 1000; // 20 minutes validity
    const nonce = crypto.randomBytes(16).toString('hex');
    const payload = `${siteKey}:${expiresAt}:${nonce}`;
    const signature = crypto.createHmac('sha256', VOICE_SESSION_SECRET).update(payload).digest('hex');
    return Buffer.from(JSON.stringify({ siteKey, expiresAt, nonce, signature })).toString('base64url');
}

function verifyAndConsumeVoiceSessionToken(token: string | undefined, expectedSiteKey: string, consume = true): { ok: boolean; reason?: string } {
    if (!token) {
        return { ok: false, reason: 'missing_session_token' };
    }
    try {
        const decoded = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'));
        if (!decoded || !decoded.expiresAt || !decoded.signature || !decoded.siteKey || !decoded.nonce) {
            return { ok: false, reason: 'malformed_token' };
        }
        if (decoded.siteKey !== expectedSiteKey) {
            return { ok: false, reason: 'invalid_site' };
        }
        if (Date.now() > decoded.expiresAt) {
            return { ok: false, reason: 'session_expired' };
        }
        const payload = `${decoded.siteKey}:${decoded.expiresAt}:${decoded.nonce}`;
        const expectedSig = crypto.createHmac('sha256', VOICE_SESSION_SECRET).update(payload).digest('hex');
        if (!crypto.timingSafeEqual(Buffer.from(decoded.signature), Buffer.from(expectedSig))) {
            return { ok: false, reason: 'invalid_signature' };
        }
        if (usedVoiceSessionTokens.has(decoded.nonce)) {
            return { ok: false, reason: 'token_already_used' };
        }
        // Booking consumes the session. Lead capture and calendar events can share
        // the same session before the booking call consumes it.
        if (consume) {
            usedVoiceSessionTokens.set(decoded.nonce, decoded.expiresAt);
        }
        return { ok: true };
    } catch {
        return { ok: false, reason: 'invalid_format' };
    }
}

async function verifyGoogleRecaptcha(token?: string, remoteIp?: string): Promise<{ ok: boolean; score?: number; reason?: string }> {
    if (!RECAPTCHA_SECRET_KEY) {
        // Fail closed: without the secret every token would "pass", leaving the
        // voice and booking endpoints open to anyone. Set RECAPTCHA_SECRET_KEY
        // in the deploy environment.
        console.error('[reCAPTCHA] RECAPTCHA_SECRET_KEY is not configured; refusing unverified requests.');
        return { ok: false, reason: 'not_configured' };
    }
    if (!token) return { ok: false, reason: 'missing_token' };

    const body = new URLSearchParams({ secret: RECAPTCHA_SECRET_KEY, response: token });
    if (remoteIp) body.set('remoteip', remoteIp);

    try {
        const response = await fetch(RECAPTCHA_VERIFY_URL, {
            method: 'POST',
            body,
            signal: AbortSignal.timeout(8000),
        });
        if (!response.ok) {
            console.error('[reCAPTCHA] Siteverify returned HTTP', response.status);
            return { ok: false, reason: 'unavailable' };
        }
        const result = (await response.json()) as { success?: boolean; score?: number; 'error-codes'?: string[] };
        if (result.success !== true) {
            console.warn('[reCAPTCHA] Token rejected:', (result['error-codes'] || []).join(',') || 'no codes');
            return { ok: false, reason: 'rejected' };
        }
        if (typeof result.score === 'number' && result.score < 0.3) {
            console.warn(`[reCAPTCHA] Low bot score: ${result.score}`);
            return { ok: false, score: result.score, reason: 'low_score' };
        }
        return { ok: true, score: result.score };
    } catch (error) {
        console.error('[reCAPTCHA] Verification failed:', error instanceof Error ? error.message : error);
        return { ok: false, reason: 'unavailable' };
    }
}

function validateLeadInput(data: any): { valid: boolean; error?: string } {
    if (!data || typeof data !== 'object') {
        return { valid: false, error: 'Missing appointment data.' };
    }
    const name = String(data.name || '').trim();
    const phone = String(data.phone || '').replace(/\D/g, '');
    const email = String(data.email || '').trim().toLowerCase();

    if (name.length < 2 || name.length > 80) {
        return { valid: false, error: 'Please provide a valid full name.' };
    }
    if (/^(test|testing|asdf|qwerty|none|bot|fake|sample|dummy|demo|null|undefined)$/i.test(name)) {
        return { valid: false, error: 'Please provide a legitimate customer name.' };
    }

    const normalizedPhone = phone.length === 11 && phone.startsWith('1') ? phone.slice(1) : phone;
    if (normalizedPhone.length !== 10) {
        return { valid: false, error: 'Please provide a valid 10-digit phone number.' };
    }
    if (/^(\d)\1{9}$/.test(normalizedPhone) || normalizedPhone === '1234567890' || normalizedPhone === '0123456789' || normalizedPhone === '9876543210') {
        return { valid: false, error: 'Please provide a valid, reachable phone number.' };
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
        return { valid: false, error: 'Please provide a valid email address.' };
    }
    const domain = email.split('@')[1];
    const blockedDomains = ['example.com', 'test.com', 'fake.com', 'mailinator.com', 'tempmail.com', 'throwaway.com'];
    if (blockedDomains.includes(domain)) {
        return { valid: false, error: 'Disposable and test email addresses are not accepted.' };
    }

    return { valid: true };
}

// Rate limiters for voice sessions and CRM bookings
const voiceSessionLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 mins
    max: 8, // max 8 sessions per 15 mins per IP
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'Too many voice sessions initiated from your network. Please wait a few minutes before trying again.' },
});

const crmBookingLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 mins
    max: 4, // max 4 booking submissions per 15 mins per IP
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'Too many booking attempts from this network. Please contact us directly.' },
});

// Shared gate for every CRM mutation. A caller must present either a voice
// session token minted after reCAPTCHA, or a reCAPTCHA token for a direct
// browser request. Booking consumes the session token; lead capture and
// calendar events can share the session before the booking call consumes it.
async function authorizeCrmRequest(
    req: express.Request,
    expectedSiteKey: string,
    consumeSessionToken: boolean,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
    const sessionToken = (req.headers['x-voice-session-token'] as string) || req.body?.sessionToken;
    const recaptchaToken = req.body?.recaptchaToken;

    if (sessionToken) {
        const sessionCheck = verifyAndConsumeVoiceSessionToken(sessionToken, expectedSiteKey, consumeSessionToken);
        if (!sessionCheck.ok) {
            return {
                ok: false,
                status: 401,
                error: sessionCheck.reason === 'token_already_used'
                    ? 'An appointment has already been submitted for this session.'
                    : 'Invalid or expired voice session. Please restart the call to book.',
            };
        }
        return { ok: true };
    }
    if (recaptchaToken) {
        const recaptchaCheck = await verifyGoogleRecaptcha(recaptchaToken, requestIp(req));
        if (!recaptchaCheck.ok) {
            const status = recaptchaCheck.reason === 'not_configured' || recaptchaCheck.reason === 'unavailable' ? 503 : 403;
            return { ok: false, status, error: 'Verification challenge failed. Please try again.' };
        }
        return { ok: true };
    }
    return { ok: false, status: 401, error: 'Unauthorized: This action requires a verified session.' };
}

// Medspa CRM booking endpoint -- leads land in the Medspa_Leads worksheet
app.post('/api/medspa/crm', crmBookingLimiter, async (req, res) => {
    try {
        switch (req.body.action) {
            case 'book_consultation': {
                const validation = validateLeadInput(req.body.data);
                if (!validation.valid) {
                    return res.status(400).json({ success: false, error: validation.error });
                }

                const auth = await authorizeCrmRequest(req, 'elevation', true);
                if (!auth.ok) {
                    return res.status(auth.status).json({ success: false, error: auth.error });
                }

                return res.json(await bookConsultation({
                    ...req.body.data,
                    companyName: req.body.data.companyName || 'ÉLÉVATION MedSpa'
                }, 'Medspa_Leads'));
            }
            case 'add_crm_lead': {
                const auth = await authorizeCrmRequest(req, 'elevation', false);
                if (!auth.ok) {
                    return res.status(auth.status).json({ success: false, error: auth.error });
                }
                return res.json(await addCRMLead({
                    ...req.body.data,
                    source: 'Aura Voice AI'
                }, 'Medspa_Leads'));
            }
            case 'create_calendar_event': {
                const auth = await authorizeCrmRequest(req, 'elevation', false);
                if (!auth.ok) {
                    return res.status(auth.status).json({ success: false, error: auth.error });
                }
                return res.json(await createConsultationEvent(req.body.event));
            }
            default:
                return res.status(400).json({ success: false, error: `Unknown action: ${req.body.action}` });
        }
    } catch (error: any) {
        console.error('Medspa booking error:', error);
        res.status(500).json({ success: false, error: 'Failed to complete booking.' });
    }
});

// Plumbing CRM booking endpoint -- leads land in the Plumber_Leads worksheet
app.post('/api/plumber/crm', crmBookingLimiter, async (req, res) => {
    try {
        switch (req.body.action) {
            case 'book_consultation': {
                const validation = validateLeadInput(req.body.data);
                if (!validation.valid) {
                    return res.status(400).json({ success: false, error: validation.error });
                }

                const auth = await authorizeCrmRequest(req, 'joes', true);
                if (!auth.ok) {
                    return res.status(auth.status).json({ success: false, error: auth.error });
                }

                return res.json(await bookConsultation({
                    ...req.body.data,
                    notes: req.body.data.notes || 'General plumbing',
                    companyName: req.body.data.companyName || "Joe Demo's Reliable Plumbing"
                }, 'Plumber_Leads'));
            }
            case 'add_crm_lead': {
                const auth = await authorizeCrmRequest(req, 'joes', false);
                if (!auth.ok) {
                    return res.status(auth.status).json({ success: false, error: auth.error });
                }
                return res.json(await addCRMLead({
                    ...req.body.data,
                    source: 'Aura Voice AI'
                }, 'Plumber_Leads'));
            }
            case 'create_calendar_event': {
                const auth = await authorizeCrmRequest(req, 'joes', false);
                if (!auth.ok) {
                    return res.status(auth.status).json({ success: false, error: auth.error });
                }
                return res.json(await createConsultationEvent(req.body.event));
            }
            default:
                return res.status(400).json({ success: false, error: `Unknown action: ${req.body.action}` });
        }
    } catch (error: any) {
        console.error('Plumber booking error:', error);
        res.status(500).json({ success: false, error: 'Failed to complete booking.' });
    }
});

// OpenAI Realtime (WebRTC) ephemeral token endpoints with rate limiting & anti-bot protection
app.post('/api/medspa/realtime-session', voiceSessionLimiter, async (req, res) => {
    try {
        const recaptchaToken = req.body?.recaptchaToken;
        const verification = await verifyGoogleRecaptcha(recaptchaToken, requestIp(req));
        if (!verification.ok) {
            const status = verification.reason === 'not_configured' || verification.reason === 'unavailable' ? 503 : 403;
            return res.status(status).json({ success: false, error: 'Bot verification check failed. Please refresh and try again.' });
        }
        const sessionData = await createOpenAIRealtimeClientSecret();
        const sessionToken = createVoiceSessionToken('elevation');
        res.json({ ...sessionData, sessionToken });
    } catch (error: any) {
        console.error('[OpenAI Realtime] Medspa token mint error:', error.message);
        res.status(500).json({ success: false, error: 'Failed to create realtime session.' });
    }
});

app.post('/api/plumber/realtime-session', voiceSessionLimiter, async (req, res) => {
    try {
        const recaptchaToken = req.body?.recaptchaToken;
        const verification = await verifyGoogleRecaptcha(recaptchaToken, requestIp(req));
        if (!verification.ok) {
            const status = verification.reason === 'not_configured' || verification.reason === 'unavailable' ? 503 : 403;
            return res.status(status).json({ success: false, error: 'Bot verification check failed. Please refresh and try again.' });
        }
        const sessionData = await createOpenAIRealtimeClientSecret();
        const sessionToken = createVoiceSessionToken('joes');
        res.json({ ...sessionData, sessionToken });
    } catch (error: any) {
        console.error('[OpenAI Realtime] Plumber token mint error:', error.message);
        res.status(500).json({ success: false, error: 'Failed to create realtime session.' });
    }
});

// Redirect route for survey
app.get('/survey', (req, res) => {
    res.redirect(301, 'https://forms.gle/vg4MozP4P4skYwSr6');
});

// Plumber-specific Gemini Live WebSocket endpoint
const plumberLiveWss = new WebSocketServer({ noServer: true });

medspaLiveWss.on('error', () => { /* medspa errors handled inline */ });

plumberLiveWss.on('connection', (client) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || !GoogleGenAI) {
        client.close(1011, 'Plumber Gemini API not configured.');
        return;
    }

    const upstream = new WebSocket(
        `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(apiKey)}`
    );
    const pendingMessages: WebSocket.RawData[] = [];

    const closeConnections = (code = 1011, reason = 'Gemini Live upstream closed.') => {
        if (client.readyState === WebSocket.OPEN || client.readyState === WebSocket.CONNECTING) {
            client.close(code, reason.slice(0, 123));
        }
        if (upstream.readyState === WebSocket.OPEN || upstream.readyState === WebSocket.CONNECTING) {
            upstream.close();
        }
    };

    client.on('message', (message) => {
        if (upstream.readyState === WebSocket.OPEN) {
            upstream.send(message);
        } else if (upstream.readyState === WebSocket.CONNECTING) {
            pendingMessages.push(message);
        }
    });

    upstream.on('open', () => {
        console.log('[GeminiProxy] Plumber: Upstream opened');
        for (const message of pendingMessages.splice(0)) {
            if (client.readyState !== WebSocket.OPEN) break;
            upstream.send(message);
        }
    });

    upstream.on('message', (message) => {
        try {
            if (client.readyState === WebSocket.OPEN) {
                client.send(message);
            }
        } catch (error) {
            console.error('[GeminiProxy] Plumber error forwarding:', error);
            if (client.readyState === WebSocket.OPEN) {
                client.send(JSON.stringify({
                    error: { message: 'Failed to parse response', code: 'PARSE_ERROR' }
                }));
            }
        }
    });

    upstream.on('close', (code, reason) => {
        const upstreamReason = reason.toString() || `Plumber upstream closed with code ${code}.`;
        console.error('[GeminiProxy]', upstreamReason);
        if (client.readyState === WebSocket.OPEN) {
            client.send(JSON.stringify({
                error: { message: upstreamReason, code }
            }));
        }
        closeConnections(code, upstreamReason);
    });

    upstream.on('error', (error) => {
        console.error('[GeminiProxy] Plumber upstream error:', error.message);
        if (client.readyState === WebSocket.OPEN) {
            client.send(JSON.stringify({
                error: { message: error.message, code: 1011 }
            }));
        }
        closeConnections(1011, error.message);
    });

    client.on('close', () => closeConnections());
    client.on('error', (err) => {
        console.error('[GeminiProxy] Plumber connection error:', err);
        closeConnections(4404, 'Client closed unexpectedly.');
    });
});

// Serve static files from Vite build if available or in production mode
const distPath = path.join(__dirname, 'dist');
const indexPath = path.join(distPath, 'index.html');

/**
 * Replaces the shell's <head> content with route-specific metadata.
 *
 * Only used as a runtime fallback (see sendRoute below); the normal path is a
 * prerendered file from `seo/prerender.ts`, which is generated by the same
 * `seo/head.ts` module — so both paths produce identical output.
 */
function injectHead(html: string, pathname: string): string {
    const tags = renderHead({ pathname, graph: getJsonLdForPath(pathname) });
    const cleaned = html
        .replace(/<title>[\s\S]*?<\/title>\s*/gi, '')
        .replace(/<meta\s+name="description"[^>]*>\s*/gi, '')
        .replace(/<meta\s+name="robots"[^>]*>\s*/gi, '')
        .replace(/<link\s+rel="canonical"[^>]*>\s*/gi, '')
        .replace(/<meta\s+property="og:[^"]*"[^>]*>\s*/gi, '')
        .replace(/<meta\s+name="twitter:[^"]*"[^>]*>\s*/gi, '')
        .replace(/<script\s+type="application\/ld\+json">[\s\S]*?<\/script>\s*/gi, '');
    return cleaned.replace('</head>', `    ${tags}\n</head>`);
}

if (fs.existsSync(indexPath) || process.env.NODE_ENV === 'production') {
    app.use(
        express.static(distPath, {
            index: false,
            // `redirect: false` stops express.static from 301-redirecting
            // /privacy -> /privacy/. The prerendered document is
            // /privacy/index.html and our own handler below serves it at the
            // canonical, trailing-slash-free URL, matching the canonical tag.
            redirect: false,
            setHeaders: (res, filePath) => {
                const normalized = filePath.split(path.sep).join('/');
                if (normalized.includes('/assets/')) {
                    // Vite fingerprints these filenames, so they can be cached forever.
                    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
                } else if (/\.html?$/i.test(filePath)) {
                    res.setHeader('Cache-Control', 'no-cache');
                } else if (/\.(txt|xml)$/i.test(filePath)) {
                    // robots.txt, sitemap.xml, llms.txt: never cache for a year.
                    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
                } else if (filePath.endsWith('.vcf')) {
                    // The installed mime-db maps `.vcf` to the legacy text/x-vcard.
                    // Phones decide what to do with a contact card from its
                    // Content-Type, so pin the registered type (RFC 6350) and let
                    // iOS and Android open their "add contact" sheet. `send` skips
                    // its own type detection when this header is already set.
                    res.setHeader('Content-Type', 'text/vcard; charset=utf-8');
                    res.setHeader('Cache-Control', 'public, max-age=86400');
                } else {
                    // Unhashed public assets (images, worklets): short cache only.
                    res.setHeader('Cache-Control', 'public, max-age=86400');
                }
            },
        }),
    );

    const notFoundPath = path.join(distPath, '404.html');
    const shellPath = path.join(distPath, 'shell.html');

    /**
     * Serves the empty app shell for the client-rendered demo microsites
     * (/medspa, /plumber). The shell carries noindex metadata, so these demo
     * businesses never compete with the real pages or inherit the homepage
     * canonical, and its #root is empty so React mounts cleanly.
     */
    const sendShell = (res: express.Response) => {
        res.sendFile(fs.existsSync(shellPath) ? shellPath : indexPath);
    };

    /**
     * Serves the prerendered document for `pathname`.
     *
     * `seo/prerender.ts` writes one HTML file per known route at build time, so
     * the document served is already route-correct. If a request falls through
     * to the root shell (stale build, or a route added without re-running the
     * prerender step), we re-inject the correct head at request time so the
     * page never ships a title/canonical that belongs to another route.
     */
    const sendRoute = (res: express.Response, pathname: string) => {
        const clean = pathname.replace(/^\/+|\/+$/g, '');
        const candidate = clean ? path.join(distPath, clean, 'index.html') : indexPath;

        // Guard against path traversal escaping dist/.
        const resolved = path.resolve(candidate);
        if (
            resolved.startsWith(path.resolve(distPath)) &&
            resolved !== path.resolve(distPath) &&
            fs.existsSync(resolved)
        ) {
            res.status(200).sendFile(resolved);
            return;
        }

        // No prerendered document for this path.
        if (clean) {
            res.status(404);
            if (fs.existsSync(notFoundPath)) {
                return res.sendFile(notFoundPath);
            }
            return res.sendFile(indexPath);
        }

        fs.readFile(indexPath, 'utf8', (err, html) => {
            if (err) {
                return res.status(500).type('text/plain').send('Build files missing. Run `npm run build`.');
            }
            res.type('html').send(injectHead(html, pathname));
        });
    };

    app.use((req, res, next) => {
        if (req.path.startsWith('/api')) {
            return next();
        }

        // Legacy spelling of the plumbing landing page: one canonical URL.
        if (req.path === '/for-plumbers' || req.path === '/for-plumbers/') {
            res.redirect(301, '/plumbers');
            return;
        }

        // Demo microsites are separate app shells, not prerendered routes.
        if (
            req.path === '/medspa' ||
            req.path.startsWith('/medspa/') ||
            req.path === '/plumber' ||
            req.path.startsWith('/plumber/')
        ) {
            sendShell(res);
            return;
        }

        // Any method other than GET/HEAD on a document route is not a page.
        if (req.method !== 'GET' && req.method !== 'HEAD') {
            return next();
        }

        sendRoute(res, req.path);
    });

    /**
     * Unknown URL -> a real 404.
     *
     * The previous catch-all returned the homepage with HTTP 200 for every
     * path, which produced an unbounded set of soft-404s that search engines
     * treat as duplicate content.
     */
    app.use((req, res) => {
        if (req.path.startsWith('/api')) {
            return res.status(404).json({ error: 'Not found' });
        }

        res.status(404);

        if (fs.existsSync(notFoundPath)) {
            return res.sendFile(notFoundPath);
        }
        if (fs.existsSync(indexPath)) {
            return res.sendFile(indexPath);
        }
        res.type('text/plain').send('404 — Page not found. Please run `npm run build`.');
    });
} else {
    app.get('/', (req, res) => {
        const host = req.headers.host ? req.headers.host.split(':')[0] : 'localhost';
        res.redirect(`http://${host}:5173`);
    });
}

const httpServer = createServer(app);

httpServer.on('upgrade', (request, socket, head) => {
    const requestUrl = new URL(request.url || '/', `http://${request.headers.host}`);
    console.log('[WebSocket] Upgrade request received:', requestUrl.pathname);

    if (requestUrl.pathname === '/api/plumber/live') {
        plumberLiveWss.handleUpgrade(request, socket, head, (client) => {
            plumberLiveWss.emit('connection', client, request);
        });
        return;
    }

    if (requestUrl.pathname !== '/api/medspa/live') {
        console.log('[WebSocket] Pathname does not match, rejecting:', requestUrl.pathname);
        socket.destroy();
        return;
    }

    console.log('[WebSocket] Pathname matches, handling upgrade for /api/medspa/live');

    // Add error handler to the socket for debugging
    socket.on('error', (err) => {
        console.error('[WebSocket] Socket error:', err);
    });

    medspaLiveWss.handleUpgrade(request, socket, head, (client) => {
        console.log('[WebSocket] WebSocket connection established successfully');
        medspaLiveWss.emit('connection', client, request);
    });
});

// Startup environment check. reCAPTCHA fails closed now, so an unset
// RECAPTCHA_SECRET_KEY would make the voice demo return 503 only when a
// visitor tries it. List every missing required variable at boot so the gap
// shows up in the deploy logs. Names only; values are never printed.
function checkStartupEnv() {
    const isSet = (name: string) => Boolean((process.env[name] || '').trim());
    const missing: Array<{ name: string; impact: string }> = [];
    const requireEnv = (name: string, impact: string) => {
        if (!isSet(name)) missing.push({ name, impact });
    };

    requireEnv('RECAPTCHA_SECRET_KEY', 'voice demo and booking fail closed with 503');
    requireEnv('OPENAI_API_KEY', 'OpenAI Realtime voice sessions fail with 500');
    requireEnv('GEMINI_API_KEY', 'Gemini Live voice and AI chat fail');
    requireEnv('GOOGLE_SHEET_ID', 'CRM lead capture fails');
    requireEnv('GOOGLE_CALENDAR_ID', 'calendar events use the service account default calendar');
    requireEnv('AUTH_HEADER', 'send-mail webhook rejects requests');
    requireEnv('MAIL_FROM_EMAIL', 'email sender falls back to info@example.com');
    requireEnv('OWNER_EMAIL', 'owner notifications fall back to owner@example.com');
    requireEnv('SELLER_LEADS_EMAIL', 'seller lead notifications fall back to sellerleads@example.com');
    requireEnv('TURNSTILE_SECRET_KEY', '/api/reactivate fails closed with 503');
    requireEnv('N8N_REACTIVATE_WEBHOOK_URL', '/api/reactivate returns 503');
    requireEnv('N8N_WEBHOOK_SECRET', '/api/reactivate returns 503');

    if (
        !isSet('GOOGLE_SERVICE_ACCOUNT_JSON') &&
        !(isSet('GOOGLE_SERVICE_ACCOUNT_EMAIL') && isSet('GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY'))
    ) {
        missing.push({
            name: 'GOOGLE_SERVICE_ACCOUNT_JSON or GOOGLE_SERVICE_ACCOUNT_EMAIL + GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY',
            impact: 'CRM and calendar calls fail',
        });
    }
    if (!isSet('SESSION_SECRET') && !isSet('AUTH_SESSION_SECRET')) {
        missing.push({
            name: 'SESSION_SECRET or AUTH_SESSION_SECRET',
            impact: 'voice session tokens and owner cookies reset on every restart',
        });
    }
    if (!isSet('SITE_PASSPHRASE') && !isSet('SITE_PASSPHRASE_SHA256')) {
        missing.push({
            name: 'SITE_PASSPHRASE or SITE_PASSPHRASE_SHA256',
            impact: '/sendmail and /reactivate stay locked with 503',
        });
    }

    if (!missing.length) {
        console.log('[Startup] Environment check passed: all required variables are set.');
        return;
    }

    console.warn(`[Startup] Missing required env vars (${missing.length}):`);
    for (const item of missing) {
        console.warn(`[Startup]   - ${item.name}: ${item.impact}`);
    }
    if (!isSet('RECAPTCHA_SECRET_KEY')) {
        console.warn('[Startup] Action needed: set RECAPTCHA_SECRET_KEY or the voice demo will return 503 in production.');
    }
}

httpServer.listen(port, () => {
    checkStartupEnv();
    console.log(`Server running on port ${port}`);
    console.log('Routes enabled:');
    console.log('  / -> Devobi LLC homepage');
    console.log('  /medspa -> ELEVATION MedSpa');
    console.log('  /plumber -> Joe\'s Reliable Plumbing');
});
