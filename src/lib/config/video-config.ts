export const VIDEOS_BUCKET = 'videos';

export const VIDEO_CATEGORIES = [
    'Básicos',
    'Planificación',
    'Recetas',
    'Bienestar',
    'Ejercicio',
    'Suplementos'
] as const;

/**
 * Extracts the object path inside the videos bucket from a Supabase public
 * URL (.../storage/v1/object/public/videos/<path>). Returns null for URLs
 * that don't point into the bucket.
 */
export function getVideosBucketPath(publicUrl: string | null): string | null {
    if (!publicUrl) return null;
    const marker = `/storage/v1/object/public/${VIDEOS_BUCKET}/`;
    const index = publicUrl.indexOf(marker);
    if (index === -1) return null;
    return decodeURIComponent(publicUrl.slice(index + marker.length));
}
