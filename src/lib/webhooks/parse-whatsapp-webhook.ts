export type WhatsAppProvider = 'twilio' | 'meta';

export type WhatsAppWebhookMedia = {
    /** Twilio: `id` is a media URL. Meta: `id` is a Graph API media id. */
    provider: WhatsAppProvider;
    type: 'image' | 'video' | 'audio' | 'document' | 'sticker';
    id: string;
    mimeType: string | null;
    sha256: string | null;
    caption: string | null;
    filename: string | null;
};

export type ParsedWhatsAppMessage = {
    phoneNumber: string;
    message: string | null;
    media: WhatsAppWebhookMedia | null;
    messageId: string;
    timestamp: string;
};

function inferTwilioMediaType(
    contentType: string
): WhatsAppWebhookMedia['type'] {
    if (contentType.startsWith('image/')) {
        return 'image';
    }
    if (contentType.startsWith('video/')) {
        return 'video';
    }
    if (contentType.startsWith('audio/')) {
        return 'audio';
    }
    if (contentType.includes('sticker')) {
        return 'sticker';
    }

    return 'document';
}

function twilioPhoneNumber(params: URLSearchParams): string | null {
    const waId = params.get('WaId')?.trim();
    if (waId) {
        return waId;
    }

    const from = params.get('From')?.trim();
    if (!from) {
        return null;
    }

    return from.replace(/^whatsapp:/i, '').replace(/^\+/, '') || null;
}

/** Twilio WhatsApp sends application/x-www-form-urlencoded. */
export function parseTwilioWhatsAppWebhook(
    params: URLSearchParams
): ParsedWhatsAppMessage[] {
    const smsStatus = params.get('SmsStatus');
    if (smsStatus && smsStatus !== 'received') {
        return [];
    }

    const phoneNumber = twilioPhoneNumber(params);
    const messageId =
        params.get('MessageSid')?.trim() ||
        params.get('SmsMessageSid')?.trim() ||
        '';

    if (!phoneNumber || !messageId) {
        return [];
    }

    const body = params.get('Body')?.trim() || null;
    const numMedia = Number.parseInt(params.get('NumMedia') ?? '0', 10);

    let media: WhatsAppWebhookMedia | null = null;
    if (numMedia > 0) {
        const mimeType = params.get('MediaContentType0')?.trim() ?? '';
        const mediaUrl = params.get('MediaUrl0')?.trim() ?? '';

        if (mediaUrl) {
            media = {
                provider: 'twilio',
                type: inferTwilioMediaType(mimeType),
                id: mediaUrl,
                mimeType: mimeType || null,
                sha256: null,
                caption: body,
                filename: null
            };
        }
    }

    return [
        {
            phoneNumber,
            message: body,
            media,
            messageId,
            timestamp: ''
        }
    ];
}

type MetaMediaPayload = {
    id?: string;
    mime_type?: string;
    sha256?: string;
    caption?: string;
    filename?: string;
};

type MetaInboundMessage = {
    from?: string;
    id?: string;
    timestamp?: string;
    type?: string;
    text?: {body?: string};
    button?: {text?: string};
    interactive?: {
        button_reply?: {title?: string};
        list_reply?: {title?: string};
    };
} & Partial<Record<WhatsAppWebhookMedia['type'], MetaMediaPayload>>;

type MetaWebhookPayload = {
    object?: string;
    entry?: {
        changes?: {
            field?: string;
            value?: {messages?: MetaInboundMessage[]};
        }[];
    }[];
};

const META_MEDIA_TYPES: WhatsAppWebhookMedia['type'][] = [
    'image',
    'video',
    'audio',
    'document',
    'sticker'
];

function metaMessageText(message: MetaInboundMessage): string | null {
    const text =
        message.text?.body ??
        message.button?.text ??
        message.interactive?.button_reply?.title ??
        message.interactive?.list_reply?.title;

    return text?.trim() || null;
}

function metaMessageMedia(
    message: MetaInboundMessage
): WhatsAppWebhookMedia | null {
    const type = META_MEDIA_TYPES.find((t) => t === message.type);
    const payload = type ? message[type] : undefined;
    if (!type || !payload?.id) {
        return null;
    }

    return {
        provider: 'meta',
        type,
        id: payload.id,
        mimeType: payload.mime_type ?? null,
        sha256: payload.sha256 ?? null,
        caption: payload.caption?.trim() || null,
        filename: payload.filename ?? null
    };
}

/**
 * WhatsApp Cloud API sends JSON. Status callbacks (sent/delivered/read)
 * carry no `messages` and yield an empty list.
 */
export function parseMetaWhatsAppWebhook(
    payload: unknown
): ParsedWhatsAppMessage[] {
    const body = payload as MetaWebhookPayload;
    if (body?.object !== 'whatsapp_business_account') {
        return [];
    }

    const parsed: ParsedWhatsAppMessage[] = [];

    for (const entry of body.entry ?? []) {
        for (const change of entry.changes ?? []) {
            if (change.field !== 'messages') {
                continue;
            }

            for (const message of change.value?.messages ?? []) {
                if (!message.from || !message.id) {
                    continue;
                }

                const media = metaMessageMedia(message);

                parsed.push({
                    phoneNumber: message.from,
                    message: metaMessageText(message) ?? media?.caption ?? null,
                    media,
                    messageId: message.id,
                    timestamp: message.timestamp ?? ''
                });
            }
        }
    }

    return parsed;
}
