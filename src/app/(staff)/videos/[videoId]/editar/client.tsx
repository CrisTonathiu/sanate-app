'use client';

import {useState} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {AlertCircle, ArrowLeft, Loader2, Save, Trash2} from 'lucide-react';
import {toast} from 'sonner';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle
} from '@/components/ui/alert-dialog';
import {VIDEO_CATEGORIES} from '@/lib/config/video-config';
import {ThumbnailCapture} from './thumbnail-capture';

interface EditableVideo {
    id: string;
    title: string;
    description: string;
    category: string;
    thumbnailUrl: string | null;
    publicUrl: string | null;
}

const inputClassName =
    'w-full rounded-xl border border-input bg-background px-4 py-3 text-sm placeholder:text-muted-foreground focus:border-amber-400 focus:outline-none focus:ring-1 focus:ring-amber-400';

export default function ClientPage({video}: {video: EditableVideo}) {
    const router = useRouter();
    const [title, setTitle] = useState(video.title);
    const [description, setDescription] = useState(video.description);
    const [category, setCategory] = useState(video.category);
    const [error, setError] = useState<string | null>(null);
    const [isSaving, setIsSaving] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);
    const [confirmOpen, setConfirmOpen] = useState(false);
    const [isSavingThumbnail, setIsSavingThumbnail] = useState(false);

    const isBusy = isSaving || isDeleting || isSavingThumbnail;
    const detailHref = `/videos/${video.id}`;

    // Keep a category that's no longer in the list selectable, so saving
    // other fields doesn't silently change it.
    const categoryOptions: string[] = (
        VIDEO_CATEGORIES as readonly string[]
    ).includes(video.category)
        ? [...VIDEO_CATEGORIES]
        : [video.category, ...VIDEO_CATEGORIES];

    const handleSubmit = async (event: React.FormEvent) => {
        event.preventDefault();

        if (!title.trim()) return setError('El título es obligatorio');
        if (!description.trim())
            return setError('La descripción es obligatoria');
        if (!category) return setError('Por favor selecciona una categoría');

        setIsSaving(true);
        setError(null);
        try {
            const response = await fetch(`/api/videos/${video.id}`, {
                method: 'PUT',
                headers: {'Content-Type': 'application/json'},
                credentials: 'include',
                body: JSON.stringify({title, description, category})
            });
            const result = await response.json();

            if (!response.ok || result?.success === false) {
                throw new Error(
                    result?.message || 'No se pudo actualizar el video.'
                );
            }

            toast.success('Video actualizado');
            router.push(detailHref);
            router.refresh();
        } catch (saveError) {
            setError(
                saveError instanceof Error
                    ? saveError.message
                    : 'No se pudo actualizar el video.'
            );
            setIsSaving(false);
        }
    };

    const handleDelete = async () => {
        setIsDeleting(true);
        setError(null);
        try {
            const response = await fetch(`/api/videos/${video.id}`, {
                method: 'DELETE',
                credentials: 'include'
            });
            const result = await response.json();

            if (!response.ok || result?.success === false) {
                throw new Error(
                    result?.message || 'No se pudo eliminar el video.'
                );
            }

            toast.success('Video eliminado');
            router.push('/videos');
            router.refresh();
        } catch (deleteError) {
            setError(
                deleteError instanceof Error
                    ? deleteError.message
                    : 'No se pudo eliminar el video.'
            );
            setIsDeleting(false);
            setConfirmOpen(false);
        }
    };

    return (
        <div className='space-y-6'>
            <Link
                href={detailHref}
                className='inline-flex items-center gap-2 rounded-xl bg-card px-4 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground'>
                <ArrowLeft className='h-4 w-4' />
                Volver al video
            </Link>

            <div>
                <h1 className='text-2xl font-semibold tracking-tight text-foreground'>
                    Editar video
                </h1>
                <p className='mt-1 text-sm text-muted-foreground'>
                    Actualiza la miniatura, el título, la descripción y la categoría
                </p>
            </div>

            <form onSubmit={handleSubmit} className='space-y-6'>
                {video.publicUrl && (
                    <div className='rounded-2xl bg-card p-6'>
                        <h2 className='mb-4 text-lg font-semibold text-foreground'>
                            Miniatura
                        </h2>
                        <ThumbnailCapture
                            videoId={video.id}
                            videoUrl={video.publicUrl}
                            thumbnailUrl={video.thumbnailUrl}
                            disabled={isSaving || isDeleting}
                            onBusyChange={setIsSavingThumbnail}
                        />
                    </div>
                )}

                <div className='rounded-2xl bg-card p-6'>
                    <div className='space-y-4'>
                        <div>
                            <label
                                htmlFor='video-title'
                                className='mb-2 block text-sm font-medium text-foreground'>
                                Título *
                            </label>
                            <input
                                id='video-title'
                                type='text'
                                value={title}
                                onChange={e => {
                                    setTitle(e.target.value);
                                    setError(null);
                                }}
                                className={inputClassName}
                                placeholder='Ingresa el título del video'
                                disabled={isBusy}
                            />
                        </div>

                        <div>
                            <label
                                htmlFor='video-description'
                                className='mb-2 block text-sm font-medium text-foreground'>
                                Descripción *
                            </label>
                            <textarea
                                id='video-description'
                                value={description}
                                onChange={e => {
                                    setDescription(e.target.value);
                                    setError(null);
                                }}
                                rows={4}
                                className={`${inputClassName} resize-none`}
                                placeholder='Describe el contenido del video'
                                disabled={isBusy}
                            />
                        </div>

                        <div>
                            <label
                                htmlFor='video-category'
                                className='mb-2 block text-sm font-medium text-foreground'>
                                Categoría *
                            </label>
                            <select
                                id='video-category'
                                value={category}
                                onChange={e => {
                                    setCategory(e.target.value);
                                    setError(null);
                                }}
                                className={inputClassName}
                                disabled={isBusy}>
                                {categoryOptions.map(option => (
                                    <option key={option} value={option}>
                                        {option}
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>
                </div>

                {error && (
                    <div className='rounded-xl border border-red-500/20 bg-red-500/10 p-4'>
                        <div className='flex items-center gap-3'>
                            <AlertCircle className='h-5 w-5 shrink-0 text-red-400' />
                            <p className='text-sm text-red-400'>{error}</p>
                        </div>
                    </div>
                )}

                <div className='flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between'>
                    <button
                        type='button'
                        onClick={() => setConfirmOpen(true)}
                        disabled={isBusy}
                        className='flex items-center justify-center gap-2 rounded-xl border border-red-500/30 px-5 py-3 text-sm font-medium text-red-500 transition-colors hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-50'>
                        <Trash2 className='h-4 w-4' />
                        Eliminar video
                    </button>

                    <div className='flex flex-col-reverse gap-3 sm:flex-row'>
                        <Link
                            href={detailHref}
                            className='flex items-center justify-center rounded-xl bg-muted px-5 py-3 text-sm font-medium text-foreground transition-colors hover:bg-muted/70'>
                            Cancelar
                        </Link>
                        <button
                            type='submit'
                            disabled={isBusy}
                            className='flex items-center justify-center gap-2 rounded-xl bg-accent px-6 py-3 text-sm font-medium text-accent-foreground transition-colors hover:bg-accent/80 disabled:cursor-not-allowed disabled:opacity-50'>
                            {isSaving ? (
                                <Loader2 className='h-4 w-4 animate-spin' />
                            ) : (
                                <Save className='h-4 w-4' />
                            )}
                            Guardar cambios
                        </button>
                    </div>
                </div>
            </form>

            <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Eliminar video</AlertDialogTitle>
                        <AlertDialogDescription>
                            ¿Deseas eliminar &ldquo;{video.title}&rdquo;? Los
                            pacientes ya no podrán verlo y el archivo se
                            borrará. Esta acción no se puede deshacer.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={isDeleting}>
                            Cancelar
                        </AlertDialogCancel>
                        <AlertDialogAction
                            onClick={event => {
                                // Keep the dialog open until the request ends.
                                event.preventDefault();
                                void handleDelete();
                            }}
                            disabled={isDeleting}
                            className='bg-red-500 hover:bg-red-600'>
                            {isDeleting && (
                                <Loader2 className='h-4 w-4 animate-spin' />
                            )}
                            Eliminar
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
