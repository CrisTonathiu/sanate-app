import {NextRequest, NextResponse} from 'next/server';
import {prisma} from '@/lib/prisma';
import {requireRole} from '@/lib/auth/requireRole';
import {createAdminClient} from '@/lib/supabase/admin';
import {fetchVideoById} from '@/lib/services/video.service';
import {
    getVideosBucketPath,
    VIDEO_CATEGORIES,
    VIDEOS_BUCKET
} from '@/lib/config/video-config';

function authErrorResponse(error: unknown) {
    if (error instanceof Error && error.message === 'Unauthorized') {
        return NextResponse.json(
            {success: false, message: 'Unauthorized'},
            {status: 401}
        );
    }
    if (error instanceof Error && error.message === 'Forbidden') {
        return NextResponse.json(
            {success: false, message: 'Forbidden'},
            {status: 403}
        );
    }
    return null;
}

export async function GET(
    request: NextRequest,
    {params}: {params: Promise<{videoId: string}>}
) {
    try {
        const {videoId} = await params;

        const video = await fetchVideoById(videoId);

        if (!video) {
            return NextResponse.json(
                {success: false, message: 'Video not found'},
                {status: 404}
            );
        }

        return NextResponse.json({
            success: true,
            data: video
        });
    } catch (error) {
        console.error('Error fetching video:', error);
        return NextResponse.json(
            {
                success: false,
                message: 'Error fetching video'
            },
            {status: 500}
        );
    }
}

export async function PUT(
    request: NextRequest,
    {params}: {params: Promise<{videoId: string}>}
) {
    try {
        await requireRole('ADMIN');
        const {videoId} = await params;

        const body = await request.json();
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const description =
            typeof body.description === 'string' ? body.description.trim() : '';
        const category =
            typeof body.category === 'string' ? body.category : '';

        if (!title || !description || !category) {
            return NextResponse.json(
                {
                    success: false,
                    message: 'El título, la descripción y la categoría son obligatorios'
                },
                {status: 400}
            );
        }

        if (!(VIDEO_CATEGORIES as readonly string[]).includes(category)) {
            return NextResponse.json(
                {success: false, message: 'Categoría no válida'},
                {status: 400}
            );
        }

        const existing = await prisma.video.findUnique({
            where: {id: videoId},
            select: {id: true}
        });

        if (!existing) {
            return NextResponse.json(
                {success: false, message: 'Video no encontrado'},
                {status: 404}
            );
        }

        await prisma.video.update({
            where: {id: videoId},
            data: {title, description, category}
        });

        return NextResponse.json({
            success: true,
            message: 'Video actualizado correctamente'
        });
    } catch (error) {
        const authResponse = authErrorResponse(error);
        if (authResponse) return authResponse;

        console.error('Error updating video:', error);
        return NextResponse.json(
            {success: false, message: 'Error al actualizar el video'},
            {status: 500}
        );
    }
}

export async function DELETE(
    _request: NextRequest,
    {params}: {params: Promise<{videoId: string}>}
) {
    try {
        await requireRole('ADMIN');
        const {videoId} = await params;

        const video = await prisma.video.findUnique({
            where: {id: videoId},
            select: {storagePath: true, thumbnailUrl: true}
        });

        if (!video) {
            return NextResponse.json(
                {success: false, message: 'Video no encontrado'},
                {status: 404}
            );
        }

        await prisma.video.delete({where: {id: videoId}});

        // The record is already gone for patients; a leftover file only
        // costs storage, so log instead of failing the request.
        const paths = [
            video.storagePath,
            getVideosBucketPath(video.thumbnailUrl)
        ].filter((path): path is string => Boolean(path));

        const {error: removeError} = await createAdminClient()
            .storage.from(VIDEOS_BUCKET)
            .remove(paths);

        if (removeError) {
            console.error('Error removing video files:', removeError.message);
        }

        return NextResponse.json({
            success: true,
            message: 'Video eliminado correctamente'
        });
    } catch (error) {
        const authResponse = authErrorResponse(error);
        if (authResponse) return authResponse;

        console.error('Error deleting video:', error);
        return NextResponse.json(
            {success: false, message: 'Error al eliminar el video'},
            {status: 500}
        );
    }
}
