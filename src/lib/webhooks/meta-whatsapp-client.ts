import {createHmac, timingSafeEqual} from 'node:crypto';
import {splitWhatsAppBody} from '@/lib/webhooks/split-whatsapp-body';

/** Cloud API text messages allow up to 4096 characters. */
export const META_WHATSAPP_BODY_MAX_LENGTH = 4096;

function graphBaseUrl(): string {
    const version = process.env.WHATSAPP_GRAPH_API_VERSION?.trim() || 'v23.0';
    return `https://graph.facebook.com/${version}`;
}

function accessToken(): string {
    const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
    if (!token) {
        throw new Error('WHATSAPP_ACCESS_TOKEN must be configured');
    }
    return token;
}

function phoneNumberId(): string {
    const id = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
    if (!id) {
        throw new Error('WHATSAPP_PHONE_NUMBER_ID must be configured');
    }
    return id;
}

async function graphError(response: Response): Promise<Error> {
    const text = await response.text().catch(() => '');
    return new Error(`Graph API ${response.status}: ${text.slice(0, 500)}`);
}

/**
 * Mexican mobile numbers arrive as `521XXXXXXXXXX` in webhooks, but the
 * Cloud API (and the test-mode recipient allow-list) expects `52XXXXXXXXXX`.
 */
export function normalizeMetaRecipient(waId: string): string {
    const digits = waId.replace(/\D/g, '');
    if (digits.length === 13 && digits.startsWith('521')) {
        return `52${digits.slice(3)}`;
    }
    return digits;
}

/** Sends a free-form text reply (only valid inside the 24h customer window). */
export async function sendMetaWhatsAppText(input: {
    to: string;
    body: string;
}): Promise<void> {
    const to = normalizeMetaRecipient(input.to);
    const parts = splitWhatsAppBody(input.body, META_WHATSAPP_BODY_MAX_LENGTH);

    for (const body of parts) {
        const response = await fetch(
            `${graphBaseUrl()}/${phoneNumberId()}/messages`,
            {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${accessToken()}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    messaging_product: 'whatsapp',
                    recipient_type: 'individual',
                    to,
                    type: 'text',
                    text: {body, preview_url: false}
                })
            }
        );

        if (!response.ok) {
            throw await graphError(response);
        }
    }
}

/** Resolves a Cloud API media id to its bytes (two-step: id → url → bytes). */
export async function downloadMetaWhatsAppMedia(
    mediaId: string
): Promise<{bytes: ArrayBuffer; mimeType: string | null}> {
    const headers = {Authorization: `Bearer ${accessToken()}`};

    const metaResponse = await fetch(`${graphBaseUrl()}/${mediaId}`, {headers});
    if (!metaResponse.ok) {
        throw await graphError(metaResponse);
    }

    const meta = (await metaResponse.json()) as {
        url?: string;
        mime_type?: string;
    };
    if (!meta.url) {
        throw new Error('Graph API media response has no url');
    }

    const fileResponse = await fetch(meta.url, {headers});
    if (!fileResponse.ok) {
        throw new Error(
            `Failed to download WhatsApp media (${fileResponse.status})`
        );
    }

    return {
        bytes: await fileResponse.arrayBuffer(),
        mimeType: meta.mime_type ?? null
    };
}

/**
 * Validates `X-Hub-Signature-256` with the Meta app secret. Without
 * WHATSAPP_APP_SECRET, unsigned requests are accepted outside production only.
 */
export function verifyMetaSignature(
    rawBody: string,
    signatureHeader: string | null
): boolean {
    const secret = process.env.WHATSAPP_APP_SECRET?.trim();
    if (!secret) {
        if (process.env.NODE_ENV === 'production') {
            console.error(
                '[whatsapp/meta] WHATSAPP_APP_SECRET is not set; rejecting webhook'
            );
            return false;
        }
        return true;
    }

    if (!signatureHeader?.startsWith('sha256=')) {
        return false;
    }

    const expected = Buffer.from(
        createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex')
    );
    const received = Buffer.from(signatureHeader.slice('sha256='.length));

    return (
        expected.length === received.length &&
        timingSafeEqual(expected, received)
    );
}
