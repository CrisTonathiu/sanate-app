import {generateWhatsAppAssistantReply} from '@/lib/services/whatsapp/whatsapp-assistant';
import {loadPatientAssistantContext} from '@/lib/services/whatsapp/whatsapp-assistant-context';
import {
    loadRecentConversation,
    recordAssistantWhatsAppMessage,
    recordInboundWhatsAppMessage
} from '@/lib/services/whatsapp/whatsapp-conversation.service';
import {
    classifyWhatsAppIntent,
    enrichClassifiedWhatsAppIntent,
    replyForWhatsAppIntent
} from '@/lib/webhooks/classify-whatsapp-intent';
import type {ParsedWhatsAppMessage} from '@/lib/webhooks/parse-whatsapp-webhook';
import {
    replyForWhatsAppUserLookup,
    resolveWhatsAppUser
} from '@/lib/webhooks/resolve-whatsapp-user';

const MENU_ANALYSIS_ACK =
    '🔍 Dame unos segundos, estoy revisando el menú con tu plan...';

const UNSUPPORTED_MEDIA_REPLY =
    'Por ahora solo puedo leer mensajes de texto y fotos de menús 🙏 ¿Me lo escribes?';

const FALLBACK_REPLY =
    'Perdón, tuve un problema para responderte. ¿Me lo vuelves a mandar en un momento?';

/** How an inbound message is stored in the conversation history. */
function inboundHistoryContent(parsed: ParsedWhatsAppMessage): string {
    const text = parsed.message?.trim() ?? '';

    if (parsed.media?.type === 'image') {
        return text
            ? `[Envió una foto de un menú] ${text}`
            : '[Envió una foto de un menú]';
    }
    if (parsed.media) {
        return text
            ? `[Envió un ${parsed.media.type}] ${text}`
            : `[Envió un ${parsed.media.type}]`;
    }

    return text;
}

/**
 * Handles one inbound WhatsApp message for any provider. `reply` sends a
 * message back to the patient; it may be called more than once.
 */
export async function handleIncomingWhatsAppMessage(
    parsed: ParsedWhatsAppMessage,
    reply: (body: string) => Promise<void>
): Promise<void> {
    const lookup = await resolveWhatsAppUser(parsed.phoneNumber);

    if (lookup.status !== 'active') {
        console.log('[whatsapp] user lookup failed', {
            phoneNumber: parsed.phoneNumber,
            status: lookup.status
        });
        await reply(replyForWhatsAppUserLookup(lookup));
        return;
    }

    const inbound = await recordInboundWhatsAppMessage({
        userId: lookup.userId,
        content: inboundHistoryContent(parsed),
        providerMessageId: parsed.messageId
    });

    if (!inbound) {
        console.log('[whatsapp] duplicate delivery skipped', parsed.messageId);
        return;
    }

    const send = async (body: string) => {
        await reply(body);
        await recordAssistantWhatsAppMessage(lookup.userId, body);
    };

    try {
        if (parsed.media?.type === 'image') {
            await send(MENU_ANALYSIS_ACK);
            const classified = await enrichClassifiedWhatsAppIntent(
                classifyWhatsAppIntent(parsed),
                lookup.userId
            );
            await send(
                await replyForWhatsAppIntent(classified, {media: parsed.media})
            );
            return;
        }

        const text = parsed.message?.trim();
        if (!text) {
            await send(UNSUPPORTED_MEDIA_REPLY);
            return;
        }

        const [context, conversation] = await Promise.all([
            loadPatientAssistantContext(lookup.userId),
            loadRecentConversation(lookup.userId, inbound.id)
        ]);

        if (!context) {
            await send(replyForWhatsAppUserLookup({status: 'not_found'}));
            return;
        }

        const answer = await generateWhatsAppAssistantReply({
            userId: lookup.userId,
            context,
            history: conversation.turns,
            userMessage: text,
            isFirstConversation: conversation.isFirstConversation
        });

        console.log('[whatsapp] assistant reply', {
            userId: lookup.userId,
            messageId: parsed.messageId,
            chars: answer.length
        });

        await send(answer);
    } catch (error) {
        console.error(
            '[whatsapp] Failed to handle message',
            parsed.messageId,
            error instanceof Error ? error.message : error
        );
        await reply(FALLBACK_REPLY).catch(sendError =>
            console.error('[whatsapp] Failed to send fallback', sendError)
        );
    }
}
