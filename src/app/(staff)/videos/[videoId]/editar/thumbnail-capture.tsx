'use client';

import {useRef, useState} from 'react';
import {Camera, ImageOff, Loader2} from 'lucide-react';
import {toast} from 'sonner';
import {frameToJpeg} from '@/lib/video-thumbnail';
import {uploadFileToSupabaseStorage} from '@/lib/services/supabase/storage.service';
import {VIDEOS_BUCKET} from '@/lib/config/video-config';

interface ThumbnailCaptureProps {
    videoId: string;
    videoUrl: string;
    thumbnailUrl: string | null;
    disabled?: boolean;
    onBusyChange?: (busy: boolean) => void;
}

/**
 * Plays the stored video so an admin can pause on any frame and save it as
 * the thumbnail. Only the needed part of the video is streamed, so it works
 * for multi-GB files too.
 */
export function ThumbnailCapture({
    videoId,
    videoUrl,
    thumbnailUrl: initialThumbnailUrl,
    disabled,
    onBusyChange
}: ThumbnailCaptureProps) {
    const videoRef = useRef<HTMLVideoElement>(null);
    const [thumbnailUrl, setThumbnailUrl] = useState(initialThumbnailUrl);
    const [isSaving, setIsSaving] = useState(false);
    const [videoError, setVideoError] = useState(false);
    const [canCapture, setCanCapture] = useState(false);

    const setBusy = (busy: boolean) => {
        setIsSaving(busy);
        onBusyChange?.(busy);
    };

    const handleCapture = async () => {
        const video = videoRef.current;
        if (!video) return;

        video.pause();
        setBusy(true);
        try {
            const {file, reason} = await frameToJpeg(video);
            if (!file) {
                console.warn('[thumbnail] Could not capture frame:', reason);
                throw new Error(
                    'No se pudo capturar el fotograma en este navegador.'
                );
            }

            const upload = await uploadFileToSupabaseStorage({
                bucket: VIDEOS_BUCKET,
                file,
                pathPrefix: 'thumbnails',
                generatePublicUrl: true
            });
            if (!upload.success || !upload.publicUrl) {
                console.warn(
                    '[thumbnail] Upload failed:',
                    upload.success ? 'missing public URL' : upload.error
                );
                throw new Error('No se pudo subir la miniatura.');
            }

            const response = await fetch(`/api/videos/${videoId}`, {
                method: 'PATCH',
                headers: {'Content-Type': 'application/json'},
                credentials: 'include',
                body: JSON.stringify({thumbnailUrl: upload.publicUrl})
            });
            const result = await response.json();
            if (!response.ok || result?.success === false) {
                throw new Error(
                    result?.message || 'No se pudo guardar la miniatura.'
                );
            }

            setThumbnailUrl(upload.publicUrl);
            toast.success('Miniatura actualizada');
        } catch (error) {
            toast.error(
                error instanceof Error
                    ? error.message
                    : 'No se pudo actualizar la miniatura.'
            );
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className='space-y-4'>
            <div className='grid gap-4 sm:grid-cols-[1fr_2fr]'>
                <div>
                    <p className='mb-2 text-sm font-medium text-foreground'>
                        Miniatura actual
                    </p>
                    {thumbnailUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                            src={thumbnailUrl}
                            alt='Miniatura del video'
                            className='aspect-video w-full rounded-xl object-cover'
                        />
                    ) : (
                        <div className='flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-xl bg-muted text-muted-foreground'>
                            <ImageOff className='h-6 w-6' />
                            <span className='text-xs'>Sin miniatura</span>
                        </div>
                    )}
                </div>

                <div>
                    <p className='mb-2 text-sm font-medium text-foreground'>
                        Elige un fotograma
                    </p>
                    <video
                        ref={videoRef}
                        src={videoUrl}
                        // Needed so the canvas can export a frame of a video
                        // served from the storage domain.
                        crossOrigin='anonymous'
                        controls
                        muted
                        playsInline
                        preload='metadata'
                        className='aspect-video w-full rounded-xl bg-black'
                        onLoadedData={() => setCanCapture(true)}
                        onSeeked={() => setCanCapture(true)}
                        onError={() => setVideoError(true)}
                    />
                </div>
            </div>

            {videoError ? (
                <p className='text-xs text-red-400'>
                    No se pudo cargar el video en este navegador, así que no es
                    posible capturar un fotograma.
                </p>
            ) : (
                <div className='flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between'>
                    <p className='text-xs text-muted-foreground'>
                        Reproduce o adelanta el video hasta el fotograma que
                        quieras y pulsa el botón.
                    </p>
                    <button
                        type='button'
                        onClick={handleCapture}
                        disabled={disabled || isSaving || !canCapture}
                        className='flex shrink-0 items-center justify-center gap-2 rounded-xl bg-muted px-5 py-3 text-sm font-medium text-foreground transition-colors hover:bg-muted/70 disabled:cursor-not-allowed disabled:opacity-50'>
                        {isSaving ? (
                            <Loader2 className='h-4 w-4 animate-spin' />
                        ) : (
                            <Camera className='h-4 w-4' />
                        )}
                        Usar este fotograma
                    </button>
                </div>
            )}
        </div>
    );
}
