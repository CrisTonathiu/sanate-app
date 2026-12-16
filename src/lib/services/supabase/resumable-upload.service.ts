import * as tus from 'tus-js-client';
import {createAdminClient} from '@/lib/supabase/admin';

// Supabase requires resumable (TUS) uploads to use exactly 6MB chunks.
const CHUNK_SIZE_BYTES = 6 * 1024 * 1024;

export type ResumableUploadResult =
    | {success: true; bucket: string; path: string; publicUrl?: string}
    | {success: false; message: string; error?: string};

export interface ResumableUploadParams {
    bucket: string;
    file: File;
    pathPrefix?: string;
    generatePublicUrl?: boolean;
    onProgress?: (percentage: number) => void;
}

function getResumableEndpoint(supabaseUrl: string) {
    // For hosted projects, Supabase recommends the direct storage hostname
    // for large uploads (https://<ref>.storage.supabase.co).
    const url = new URL(supabaseUrl);
    if (url.hostname.endsWith('.supabase.co')) {
        const projectRef = url.hostname.split('.')[0];
        return `https://${projectRef}.storage.supabase.co/storage/v1/upload/resumable`;
    }
    return `${url.origin}/storage/v1/upload/resumable`;
}

/**
 * Uploads a large file to Supabase Storage in 6MB chunks using the TUS
 * protocol. A single-request upload of hundreds of MB gets dropped by the
 * Supabase gateway (HTTP 502); chunked uploads also retry failed chunks and
 * report real progress.
 */
export async function uploadFileResumable(
    params: ResumableUploadParams
): Promise<ResumableUploadResult> {
    const {
        bucket,
        file,
        pathPrefix = 'uploads',
        generatePublicUrl = true,
        onProgress
    } = params;

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !anonKey) {
        return {
            success: false,
            message: 'Falta la configuración de Supabase'
        };
    }

    const fileExtension = file.name.split('.').pop()?.toLowerCase() || 'bin';
    const normalizedPrefix = pathPrefix.replace(/^\/+|\/+$/g, '');
    const fileName = `${Date.now()}-${crypto.randomUUID()}.${fileExtension}`;
    const filePath = normalizedPrefix
        ? `${normalizedPrefix}/${fileName}`
        : fileName;

    try {
        await new Promise<void>((resolve, reject) => {
            const upload = new tus.Upload(file, {
                endpoint: getResumableEndpoint(supabaseUrl),
                retryDelays: [0, 3000, 5000, 10000, 20000],
                headers: {
                    authorization: `Bearer ${anonKey}`,
                    apikey: anonKey,
                    'x-upsert': 'false'
                },
                uploadDataDuringCreation: true,
                removeFingerprintOnSuccess: true,
                chunkSize: CHUNK_SIZE_BYTES,
                metadata: {
                    bucketName: bucket,
                    objectName: filePath,
                    contentType: file.type || 'application/octet-stream',
                    cacheControl: '3600'
                },
                onError: reject,
                onProgress: (bytesUploaded, bytesTotal) => {
                    onProgress?.((bytesUploaded / bytesTotal) * 100);
                },
                onSuccess: () => resolve()
            });

            // Resume a previous interrupted upload of the same file, if any.
            upload.findPreviousUploads().then(previousUploads => {
                if (previousUploads.length) {
                    upload.resumeFromPreviousUpload(previousUploads[0]);
                }
                upload.start();
            }, reject);
        });
    } catch (error) {
        return {
            success: false,
            message: 'No se pudo subir el archivo',
            error: error instanceof Error ? error.message : String(error)
        };
    }

    const result: ResumableUploadResult = {success: true, bucket, path: filePath};

    if (generatePublicUrl) {
        const {data} = createAdminClient()
            .storage.from(bucket)
            .getPublicUrl(filePath);
        result.publicUrl = data.publicUrl;
    }

    return result;
}
