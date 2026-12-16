'use client';

import {useState} from 'react';
import {AlertCircle, Loader2, Play} from 'lucide-react';

type PlayerStatus = 'idle' | 'loading' | 'ready' | 'buffering' | 'error';

interface VideoPlayerProps {
    src: string;
    poster?: string | null;
}

/**
 * Native video player with visible states: a cover image and play button
 * before starting, a spinner while the video loads or buffers, and a
 * message when the browser cannot play the file.
 */
export function VideoPlayer({src, poster}: VideoPlayerProps) {
    const [status, setStatus] = useState<PlayerStatus>('idle');
    const [hasStarted, setHasStarted] = useState(false);

    const showSpinner =
        hasStarted && (status === 'loading' || status === 'buffering');

    return (
        <div className='relative h-full w-full bg-black'>
            <video
                controls
                playsInline
                preload='metadata'
                poster={poster ?? undefined}
                className='h-full w-full'
                src={src}
                onLoadStart={() => setStatus('loading')}
                onLoadedMetadata={() =>
                    setStatus(prev => (prev === 'loading' ? 'ready' : prev))
                }
                onPlay={() => setHasStarted(true)}
                onWaiting={() => setStatus('buffering')}
                onPlaying={() => setStatus('ready')}
                onCanPlay={() =>
                    setStatus(prev => (prev === 'error' ? prev : 'ready'))
                }
                onError={() => setStatus('error')}>
                Tu navegador no soporta el elemento de video.
            </video>

            {/* Big play button over the cover image before first play */}
            {!hasStarted && status !== 'error' && (
                <button
                    type='button'
                    aria-label='Reproducir video'
                    onClick={event => {
                        const video = event.currentTarget
                            .previousElementSibling as HTMLVideoElement | null;
                        setHasStarted(true);
                        setStatus('loading');
                        video?.play().catch(() => setStatus('error'));
                    }}
                    className='absolute inset-0 flex items-center justify-center bg-black/30 transition-colors hover:bg-black/20'>
                    <span className='flex h-20 w-20 items-center justify-center rounded-full bg-accent text-accent-foreground shadow-lg'>
                        <Play className='ml-1 h-10 w-10' />
                    </span>
                </button>
            )}

            {showSpinner && (
                <div className='pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/40 text-white'>
                    <Loader2 className='h-10 w-10 animate-spin' />
                    <p className='text-sm'>Cargando video...</p>
                </div>
            )}

            {status === 'error' && (
                <div className='absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/80 px-6 text-center text-white'>
                    <AlertCircle className='h-10 w-10 text-red-400' />
                    <p className='text-sm font-medium'>
                        No se pudo reproducir este video
                    </p>
                    <p className='max-w-md text-xs text-white/70'>
                        Es posible que el formato no sea compatible con tu
                        navegador. Intenta con otro navegador o vuelve a
                        intentarlo más tarde.
                    </p>
                </div>
            )}
        </div>
    );
}
