import {Prisma, type WhatsAppMessageRole} from '@prisma/client';
import {prisma} from '@/lib/prisma';

/** How many earlier messages the assistant sees as conversation memory. */
const HISTORY_LIMIT = 20;
/** Older messages are dropped so a new day starts a fresh conversation. */
const HISTORY_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;

export type ConversationTurn = {role: 'user' | 'assistant'; content: string};

/**
 * Stores an inbound message. Returns null when the provider message id was
 * already stored (webhook redelivery), so the caller can skip it.
 */
export async function recordInboundWhatsAppMessage(input: {
    userId: string;
    content: string;
    providerMessageId: string | null;
}): Promise<{id: string} | null> {
    try {
        return await prisma.whatsAppMessage.create({
            data: {
                userId: input.userId,
                role: 'USER',
                content: input.content,
                providerMessageId: input.providerMessageId || null
            },
            select: {id: true}
        });
    } catch (error) {
        if (
            error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === 'P2002'
        ) {
            return null;
        }
        throw error;
    }
}

export async function recordAssistantWhatsAppMessage(
    userId: string,
    content: string
): Promise<void> {
    await prisma.whatsAppMessage.create({
        data: {userId, role: 'ASSISTANT', content}
    });
}

const ROLE_MAP: Record<WhatsAppMessageRole, ConversationTurn['role']> = {
    USER: 'user',
    ASSISTANT: 'assistant'
};

/** Recent turns before `beforeMessageId`, oldest first. */
export async function loadRecentConversation(
    userId: string,
    beforeMessageId: string,
    now: Date = new Date()
): Promise<{turns: ConversationTurn[]; isFirstConversation: boolean}> {
    const [rows, totalBefore] = await Promise.all([
        prisma.whatsAppMessage.findMany({
            where: {
                userId,
                id: {not: beforeMessageId},
                createdAt: {gte: new Date(now.getTime() - HISTORY_MAX_AGE_MS)}
            },
            orderBy: {createdAt: 'desc'},
            take: HISTORY_LIMIT,
            select: {role: true, content: true}
        }),
        prisma.whatsAppMessage.count({
            where: {userId, id: {not: beforeMessageId}}
        })
    ]);

    return {
        turns: rows
            .reverse()
            .map(row => ({role: ROLE_MAP[row.role], content: row.content})),
        isFirstConversation: totalBefore === 0
    };
}
