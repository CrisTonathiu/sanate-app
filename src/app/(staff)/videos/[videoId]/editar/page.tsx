import Link from 'next/link';
import {ArrowLeft, PlayCircle} from 'lucide-react';
import {fetchVideoById} from '@/lib/services/video.service';
import ClientPage from './client';

export default async function EditVideoPage({
    params
}: {
    params: Promise<{videoId: string}>;
}) {
    const {videoId} = await params;
    const video = await fetchVideoById(videoId);

    return (
        <div className='relative mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 lg:px-8 space-y-6'>
            {video ? (
                <ClientPage
                    video={{
                        id: video.id,
                        title: video.title,
                        description: video.description,
                        category: video.category,
                        thumbnailUrl: video.thumbnailUrl,
                        publicUrl: video.publicUrl
                    }}
                />
            ) : (
                <>
                    <Link
                        href='/videos'
                        className='inline-flex items-center gap-2 rounded-xl bg-card px-4 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground'>
                        <ArrowLeft className='h-4 w-4' />
                        Volver a Videos
                    </Link>
                    <div className='rounded-2xl bg-card p-8 text-center'>
                        <PlayCircle className='mx-auto mb-4 h-12 w-12 text-muted-foreground' />
                        <p className='text-sm font-medium text-foreground'>
                            Video no encontrado
                        </p>
                    </div>
                </>
            )}
        </div>
    );
}
