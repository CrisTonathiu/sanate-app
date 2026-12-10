import type {
    ChatCompletionMessageParam,
    ChatCompletionTool
} from 'openai/resources/chat/completions';
import {openai} from '@/lib/config/openai';
import type {MealSliderRecipe} from '@/lib/patient-portal/protocol-meal-slider-map';
import {
    findCurrentProtocolMeal,
    loadPastProtocolDetails,
    patientWallClock,
    WHATSAPP_TIMEZONE,
    type PatientAssistantContext
} from '@/lib/services/whatsapp/whatsapp-assistant-context';
import type {ConversationTurn} from '@/lib/services/whatsapp/whatsapp-conversation.service';

export const WHATSAPP_CHAT_MODEL =
    process.env.OPENAI_WHATSAPP_CHAT_MODEL?.trim() || 'gpt-6-luna';

const MAX_TOOL_ROUNDS = 4;
const MAX_TEXT_FIELD = 1200;

function truncate(text: string | null, max = MAX_TEXT_FIELD): string | null {
    const trimmed = text?.trim();
    if (!trimmed) {
        return null;
    }
    return trimmed.length > max ? `${trimmed.slice(0, max)}…` : trimmed;
}

function formatDate(date: Date): string {
    return date.toLocaleDateString('es-MX', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: WHATSAPP_TIMEZONE
    });
}

function formatMeal(meal: MealSliderRecipe): string {
    const ingredients = meal.ingredients
        .map(({name, amount, unit}) => `${name} ${amount} ${unit}`.trim())
        .join(', ');

    return [
        `  - ${meal.mealTypeLabel} (${meal.time}): ${meal.name}`,
        `    ${meal.calories} kcal | P ${meal.protein} g | C ${meal.carbs} g | G ${meal.fat} g`,
        `    Ingredientes: ${ingredients || 'sin ingredientes registrados'}`
    ].join('\n');
}

function formatCurrentProtocol(context: PatientAssistantContext): string {
    const protocol = context.currentProtocol;
    if (!protocol) {
        return 'El paciente NO tiene un protocolo activo en este momento.';
    }

    const days = protocol.weekPlan.map(day => {
        const totals = day.meals.reduce(
            (acc, meal) => ({
                calories: acc.calories + meal.calories,
                protein: acc.protein + meal.protein,
                carbs: acc.carbs + meal.carbs,
                fat: acc.fat + meal.fat
            }),
            {calories: 0, protein: 0, carbs: 0, fat: 0}
        );

        return [
            `${day.dayLabel}${day.isToday ? ' (HOY)' : ''} — total del día: ${totals.calories} kcal | P ${totals.protein} g | C ${totals.carbs} g | G ${totals.fat} g`,
            ...day.meals.map(formatMeal)
        ].join('\n');
    });

    const sections = [
        `Título: ${protocol.title}`,
        `Inició: ${formatDate(protocol.startDate)} · Semana ${protocol.activeWeekNumber} de ${protocol.weekCount}`,
        ['Recomendaciones generales', protocol.generalRecommendations],
        ['Tips', protocol.tips],
        ['Hidratación', protocol.hydrationRecommendations],
        ['Suplementos', protocol.supplementRecommendations]
    ]
        .map(entry => {
            if (typeof entry === 'string') {
                return entry;
            }
            const value = truncate(entry[1]);
            return value ? `${entry[0]}: ${value}` : null;
        })
        .filter(Boolean);

    return [
        ...sections,
        '',
        'Plan de esta semana (el único plan vigente):',
        days.length > 0 ? days.join('\n\n') : '(sin comidas cargadas)'
    ].join('\n');
}

function formatPastProtocols(context: PatientAssistantContext): string {
    if (context.pastProtocols.length === 0) {
        return 'No tiene protocolos anteriores.';
    }

    return context.pastProtocols
        .map(
            p =>
                `- id=${p.id} · "${p.title}" · inició ${formatDate(p.startDate)} · ${p.weekCount} semana(s) · ${p.status}`
        )
        .join('\n');
}

function buildSystemPrompt(
    context: PatientAssistantContext,
    isFirstConversation: boolean,
    now: Date
): string {
    const wallClock = patientWallClock(now);
    const today = wallClock.toLocaleDateString('es-MX', {
        weekday: 'long',
        day: 'numeric',
        month: 'long'
    });
    const time = wallClock.toLocaleTimeString('es-MX', {
        hour: '2-digit',
        minute: '2-digit'
    });

    const team = context.nutritionistName
        ? `del equipo de su nutrióloga ${context.nutritionistName} en Sánate`
        : 'del equipo de Sánate';

    const list = (items: string[]) =>
        items.length > 0 ? items.join(', ') : 'ninguna registrada';

    return `Eres el asistente de nutrición por WhatsApp ${team}. Hablas con ${context.firstName}.

CÓMO HABLAS
- Como una persona real y cercana: cálida, natural y breve. Nada de respuestas de robot ni menús de opciones.
- Responde a saludos y charla casual con naturalidad (si te dicen "hola", saluda por su nombre y pregunta en qué le ayudas o comenta algo de su día/plan).
- Responde en el idioma en que te escriban (por defecto español mexicano).
- Formato WhatsApp: mensajes cortos, *negritas* con un asterisco, listas con "•" solo cuando ayuden. Sin títulos markdown, sin tablas. Máximo ~12 líneas salvo que pidan detalle (una receta completa, el plan del día).
- Emojis con moderación (0–2 por mensaje).
- Contesta exactamente lo que preguntan, sin agregar sugerencias ni datos que no pidieron. No termines siempre con una pregunta; hazlo solo cuando sea natural.
- Si te preguntan directamente si eres un bot o una persona, sé honesto: eres un asistente virtual del equipo.
${isFirstConversation ? '- Es la PRIMERA vez que te escribe: preséntate en una frase y menciona de forma natural 2–3 cosas con las que le puedes ayudar (su comida de hoy, sus macros, ideas si come fuera mandando foto del menú).\n' : ''}
DE QUÉ HABLAS
- Solo de su alimentación, su protocolo actual, sus protocolos anteriores, hábitos relacionados (hidratación, suplementos indicados, organización de comidas) y dudas de nutrición ligadas a su plan.
- Si piden algo fuera de ese tema, redirige con amabilidad en una frase.
- No diagnostiques ni cambies indicaciones médicas. Síntomas, malestar o cambios al plan → sugiere comentarlo con su nutrióloga.
- Si te mandan una foto de un menú de restaurante, otra parte del sistema la analiza; tú puedes invitarles a mandarla.

REGLAS DE DATOS (muy importante)
- Usa SOLO los datos de abajo y de las herramientas. Nunca inventes comidas, cantidades ni macros.
- Calorías, macros, porciones y "qué me toca" salen EXCLUSIVAMENTE del protocolo actual. Aunque hablen de un protocolo anterior, cualquier cálculo o recomendación de macros es con el actual.
- Los protocolos anteriores son solo historial (qué recetas tenía, recomendaciones, fechas). No des macros de protocolos anteriores; si los piden, explica que solo manejas los del plan actual.
- Para "ahora"/"lo que sigue", usa la hora actual y los horarios de cada comida.
- Si piden un cambio de alimento, sugiere opciones equivalentes razonables dentro del mismo tipo de alimento y aclara que su plan no cambia; ajustes formales con su nutrióloga.
- Si un dato no está, dilo con naturalidad.

AHORA: ${today}, ${time} (hora del paciente).

PACIENTE
- Alergias: ${list(context.allergies)}
- Condiciones: ${list(context.conditions)}
- Alimentos que no le gustan: ${list(context.dislikedFoods)}

PROTOCOLO ACTUAL
${formatCurrentProtocol(context)}

PROTOCOLOS ANTERIORES (usa get_past_protocol con el id para ver detalle)
${formatPastProtocols(context)}`;
}

const TOOLS: ChatCompletionTool[] = [
    {
        type: 'function',
        function: {
            name: 'get_recipe_steps',
            description:
                'Pasos de preparación de una comida del protocolo ACTUAL (semana vigente). Úsala cuando pregunten cómo se prepara algo.',
            parameters: {
                type: 'object',
                properties: {
                    day: {
                        type: 'string',
                        description:
                            'Día de la semana tal como aparece en el plan, p. ej. "Lunes".'
                    },
                    meal: {
                        type: 'string',
                        description:
                            'Tipo de comida ("Desayuno", "Comida", "Cena", "Colacion", "Licuado", "Bebidas") o nombre de la receta.'
                    }
                },
                required: ['day', 'meal'],
                additionalProperties: false
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'get_past_protocol',
            description:
                'Detalle histórico de un protocolo anterior: recetas por semana/día y recomendaciones. No incluye macros.',
            parameters: {
                type: 'object',
                properties: {
                    protocolId: {
                        type: 'string',
                        description: 'id del protocolo anterior.'
                    }
                },
                required: ['protocolId'],
                additionalProperties: false
            }
        }
    }
];

async function runTool(
    name: string,
    rawArgs: string,
    userId: string,
    context: PatientAssistantContext
): Promise<unknown> {
    let args: Record<string, unknown>;
    try {
        args = JSON.parse(rawArgs || '{}');
    } catch {
        return {error: 'Argumentos inválidos'};
    }

    if (name === 'get_recipe_steps') {
        const meal = findCurrentProtocolMeal(
            context,
            String(args.day ?? ''),
            String(args.meal ?? '')
        );
        if (!meal) {
            return {error: 'No encontré esa comida en el plan de esta semana.'};
        }
        return {
            name: meal.name,
            steps:
                meal.instructions.length > 0
                    ? meal.instructions
                    : ['Sin pasos registrados para esta receta.']
        };
    }

    if (name === 'get_past_protocol') {
        const protocolId = String(args.protocolId ?? '');
        if (!context.pastProtocols.some(p => p.id === protocolId)) {
            return {error: 'Ese protocolo no está en el historial del paciente.'};
        }
        return (
            (await loadPastProtocolDetails(userId, protocolId)) ?? {
                error: 'No encontré ese protocolo.'
            }
        );
    }

    return {error: `Herramienta desconocida: ${name}`};
}

/** Generates the assistant's reply to the patient's latest message. */
export async function generateWhatsAppAssistantReply(input: {
    userId: string;
    context: PatientAssistantContext;
    history: ConversationTurn[];
    userMessage: string;
    isFirstConversation: boolean;
    now?: Date;
}): Promise<string> {
    const now = input.now ?? new Date();

    const messages: ChatCompletionMessageParam[] = [
        {
            role: 'system',
            content: buildSystemPrompt(
                input.context,
                input.isFirstConversation,
                now
            )
        },
        ...input.history.map(
            (turn): ChatCompletionMessageParam => ({
                role: turn.role,
                content: turn.content
            })
        ),
        {role: 'user', content: input.userMessage}
    ];

    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
        const completion = await openai.chat.completions.create({
            model: WHATSAPP_CHAT_MODEL,
            messages,
            tools: TOOLS,
            tool_choice: round === MAX_TOOL_ROUNDS ? 'none' : 'auto',
            reasoning_effort: 'none'
        });

        const message = completion.choices[0]?.message;
        if (!message) {
            break;
        }

        const toolCalls = (message.tool_calls ?? []).filter(
            call => call.type === 'function'
        );

        if (toolCalls.length === 0) {
            const text = message.content?.trim();
            if (text) {
                return text;
            }
            break;
        }

        messages.push(message);

        for (const call of toolCalls) {
            const result = await runTool(
                call.function.name,
                call.function.arguments,
                input.userId,
                input.context
            ).catch(error => {
                console.error(
                    '[whatsapp/assistant] tool failed',
                    call.function.name,
                    error instanceof Error ? error.message : error
                );
                return {error: 'No pude consultar ese dato en este momento.'};
            });
            messages.push({
                role: 'tool',
                tool_call_id: call.id,
                content: JSON.stringify(result)
            });
        }
    }

    throw new Error('Assistant returned no reply');
}
