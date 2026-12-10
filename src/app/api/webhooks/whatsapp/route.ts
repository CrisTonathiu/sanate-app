import {handleIncomingWhatsAppMessage} from '@/lib/webhooks/handle-whatsapp-message';
import {
    sendMetaWhatsAppText,
    verifyMetaSignature
} from '@/lib/webhooks/meta-whatsapp-client';
import {
    parseMetaWhatsAppWebhook,
    parseTwilioWhatsAppWebhook,
    type ParsedWhatsAppMessage
} from '@/lib/webhooks/parse-whatsapp-webhook';
import {sendWhatsAppMessage} from '@/lib/webhooks/send-whatsapp-message';
import {after} from 'next/server';

/** Replies are generated after the response (LLM + tool calls can take a while). */
export const maxDuration = 60;

const EMPTY_TWIML = '<?xml version="1.0" encoding="UTF-8"?><Response></Response>';

/** Meta webhook verification handshake (WhatsApp → Configuration → Webhook). */
export function GET(request: Request) {
    const url = new URL(request.url);
    const mode = url.searchParams.get('hub.mode');
    const token = url.searchParams.get('hub.verify_token');
    const challenge = url.searchParams.get('hub.challenge');
    const expected = process.env.WHATSAPP_VERIFY_TOKEN?.trim();

    if (mode === 'subscribe' && expected && token === expected && challenge) {
        return new Response(challenge, {status: 200});
    }

    return new Response('Forbidden', {status: 403});
}

export async function POST(request: Request) {
    const raw = await request.text();

    if (!raw.trim()) {
        return Response.json(
            {error: {message: 'Empty request body'}},
            {status: 400}
        );
    }

    const contentType = request.headers.get('content-type') ?? '';
    if (contentType.includes('application/json')) {
        return handleMetaWebhook(raw, request);
    }

    return handleTwilioWebhook(raw);
}

function processInBackground(
    messages: ParsedWhatsAppMessage[],
    replyFor: (parsed: ParsedWhatsAppMessage) => (body: string) => Promise<void>
) {
    if (messages.length === 0) {
        return;
    }

    after(async () => {
        for (const parsed of messages) {
            try {
                await handleIncomingWhatsAppMessage(parsed, replyFor(parsed));
            } catch (error) {
                console.error(
                    '[whatsapp/webhook] Failed to process message',
                    parsed.messageId,
                    error instanceof Error ? error.message : error
                );
            }
        }
    });
}

/**
 * WhatsApp Cloud API: acknowledge immediately (Meta retries slow or non-200
 * responses) and send replies through the Graph API after the response.
 */
function handleMetaWebhook(raw: string, request: Request): Response {
    if (!verifyMetaSignature(raw, request.headers.get('x-hub-signature-256'))) {
        return new Response('Invalid signature', {status: 401});
    }

    let messages: ParsedWhatsAppMessage[];
    try {
        messages = parseMetaWhatsAppWebhook(JSON.parse(raw));
    } catch (error) {
        console.error('[whatsapp/meta] Invalid JSON payload', error);
        return new Response('Invalid JSON', {status: 400});
    }

    processInBackground(
        messages,
        parsed => body => sendMetaWhatsAppText({to: parsed.phoneNumber, body})
    );

    return new Response('OK', {status: 200});
}

/** Twilio: answer with empty TwiML and reply through the REST API. */
function handleTwilioWebhook(raw: string): Response {
    const params = new URLSearchParams(raw);
    const messages = parseTwilioWhatsAppWebhook(params);
    const from = params.get('To')?.trim() ?? '';
    const to = params.get('From')?.trim() ?? '';

    if (from && to) {
        processInBackground(
            messages,
            () => body => sendWhatsAppMessage({from, to, body})
        );
    }

    return new Response(EMPTY_TWIML, {
        status: 200,
        headers: {'Content-Type': 'text/xml'}
    });
}
