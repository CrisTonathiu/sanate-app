import type {MealSliderRecipe} from '@/lib/patient-portal/protocol-meal-slider-map';
import {
    loadWeekProtocolMeals,
    type WeekDayMealPlan
} from '@/lib/services/patient/patient-meal-by-type.service';
import {prisma} from '@/lib/prisma';

const DAY_NAMES = [
    'Lunes',
    'Martes',
    'Miércoles',
    'Jueves',
    'Viernes',
    'Sábado',
    'Domingo'
] as const;

/** Patients are in Mexico; the server runs in UTC. */
export const WHATSAPP_TIMEZONE =
    process.env.WHATSAPP_TIMEZONE?.trim() || 'America/Mexico_City';

/**
 * A Date whose local getters (getDay, getHours, …) return the wall-clock time
 * in the patient's timezone, so "today" and meal windows match their day.
 */
export function patientWallClock(now: Date = new Date()): Date {
    return new Date(now.toLocaleString('en-US', {timeZone: WHATSAPP_TIMEZONE}));
}

export type CurrentProtocolContext = {
    id: string;
    title: string;
    startDate: Date;
    weekCount: number;
    activeWeekNumber: number;
    generalRecommendations: string | null;
    tips: string | null;
    hydrationRecommendations: string | null;
    supplementRecommendations: string | null;
    weekPlan: WeekDayMealPlan[];
};

export type PastProtocolSummary = {
    id: string;
    title: string;
    status: string;
    startDate: Date;
    weekCount: number;
};

export type PatientAssistantContext = {
    firstName: string;
    nutritionistName: string | null;
    allergies: string[];
    conditions: string[];
    dislikedFoods: string[];
    currentProtocol: CurrentProtocolContext | null;
    pastProtocols: PastProtocolSummary[];
};

export async function loadPatientAssistantContext(
    userId: string,
    now: Date = new Date()
): Promise<PatientAssistantContext | null> {
    const patient = await prisma.patient.findUnique({
        where: {userId},
        select: {
            id: true,
            user: {select: {firstName: true}},
            nutritionist: {select: {firstName: true, lastName: true}},
            allergies: {select: {allergen: {select: {name: true}}}},
            conditions: {select: {condition: {select: {name: true}}}},
            foodDislikes: {select: {food: {select: {name: true}}}},
            foodGroupDislikes: {select: {group: {select: {name: true}}}},
            protocols: {
                where: {status: {not: 'DRAFT'}},
                orderBy: {createdAt: 'desc'},
                select: {
                    id: true,
                    title: true,
                    status: true,
                    startDate: true,
                    weekCount: true,
                    generalRecommendations: true,
                    tips: true,
                    hydrationRecommendations: true,
                    supplementRecommendations: true
                }
            }
        }
    });

    if (!patient) {
        return null;
    }

    // Same rule as the portal: the newest ACTIVE protocol is the current one.
    const active = patient.protocols.find(p => p.status === 'ACTIVE') ?? null;

    let currentProtocol: CurrentProtocolContext | null = null;
    if (active) {
        const {weekPlan, activeProtocolWeekIndex} = await loadWeekProtocolMeals(
            userId,
            patientWallClock(now)
        );

        currentProtocol = {
            id: active.id,
            title: active.title,
            startDate: active.startDate,
            weekCount: active.weekCount,
            activeWeekNumber: activeProtocolWeekIndex + 1,
            generalRecommendations: active.generalRecommendations,
            tips: active.tips,
            hydrationRecommendations: active.hydrationRecommendations,
            supplementRecommendations: active.supplementRecommendations,
            weekPlan
        };
    }

    const nutritionist = patient.nutritionist
        ? `${patient.nutritionist.firstName} ${patient.nutritionist.lastName}`.trim()
        : null;

    return {
        firstName: patient.user.firstName,
        nutritionistName: nutritionist || null,
        allergies: patient.allergies.map(a => a.allergen.name),
        conditions: patient.conditions.map(c => c.condition.name),
        dislikedFoods: [
            ...patient.foodDislikes.map(d => d.food.name),
            ...patient.foodGroupDislikes.map(d => `grupo: ${d.group.name}`)
        ],
        currentProtocol,
        pastProtocols: patient.protocols
            .filter(p => p.id !== active?.id)
            .map(p => ({
                id: p.id,
                title: p.title,
                status: p.status,
                startDate: p.startDate,
                weekCount: p.weekCount
            }))
    };
}

export function findCurrentProtocolMeal(
    context: PatientAssistantContext,
    dayLabel: string,
    mealLabel: string
): MealSliderRecipe | null {
    const normalize = (value: string) =>
        value
            .toLowerCase()
            .normalize('NFD')
            .replace(/\p{M}/gu, '')
            .trim();

    const day = context.currentProtocol?.weekPlan.find(
        d => normalize(d.dayLabel) === normalize(dayLabel)
    );
    const wanted = normalize(mealLabel);

    return (
        day?.meals.find(
            m =>
                normalize(m.mealTypeLabel) === wanted ||
                normalize(m.name) === wanted
        ) ?? null
    );
}

/**
 * Past protocol details for history questions. Deliberately excludes macros
 * and calories: those only ever come from the current protocol.
 */
export async function loadPastProtocolDetails(
    userId: string,
    protocolId: string
) {
    const protocol = await prisma.protocol.findFirst({
        where: {
            id: protocolId,
            status: {not: 'DRAFT'},
            patient: {userId}
        },
        select: {
            title: true,
            status: true,
            startDate: true,
            weekCount: true,
            generalRecommendations: true,
            tips: true,
            hydrationRecommendations: true,
            supplementRecommendations: true,
            weeksPlan: {
                orderBy: {weekNumber: 'asc'},
                select: {
                    weekNumber: true,
                    days: {
                        orderBy: {dayIndex: 'asc'},
                        select: {
                            dayIndex: true,
                            meals: {
                                select: {
                                    mealType: true,
                                    recipe: {select: {title: true}}
                                }
                            }
                        }
                    }
                }
            }
        }
    });

    if (!protocol) {
        return null;
    }

    return {
        title: protocol.title,
        status: protocol.status,
        startDate: protocol.startDate.toISOString().slice(0, 10),
        weekCount: protocol.weekCount,
        generalRecommendations: protocol.generalRecommendations,
        tips: protocol.tips,
        hydrationRecommendations: protocol.hydrationRecommendations,
        supplementRecommendations: protocol.supplementRecommendations,
        weeks: protocol.weeksPlan.map(week => ({
            week: week.weekNumber,
            days: week.days.map(day => ({
                day: DAY_NAMES[day.dayIndex] ?? `Día ${day.dayIndex + 1}`,
                meals: day.meals
                    .filter(meal => meal.recipe)
                    .map(meal => `${meal.mealType}: ${meal.recipe?.title}`)
            }))
        }))
    };
}
