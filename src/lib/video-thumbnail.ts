/**
 * Captures a single frame of a local video file as a JPEG, in the browser.
 * Runs on the file before upload, so it works for any size and does not
 * depend on how the video is encoded for streaming. Returns null when the
 * browser cannot decode the video (e.g. an unsupported codec).
 */
export function captureVideoThumbnail(
    file: File,
    {
        atSeconds = 1,
        maxWidth = 1280,
        quality = 0.8,
        timeoutMs = 15000
    }: {
        atSeconds?: number;
        maxWidth?: number;
        quality?: number;
        timeoutMs?: number;
    } = {}
): Promise<File | null> {
    return new Promise(resolve => {
        const objectUrl = URL.createObjectURL(file);
        const video = document.createElement('video');
        let settled = false;

        const finish = (result: File | null) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            video.removeAttribute('src');
            video.load();
            URL.revokeObjectURL(objectUrl);
            resolve(result);
        };

        const timer = setTimeout(() => finish(null), timeoutMs);

        video.preload = 'metadata';
        video.muted = true;
        video.playsInline = true;

        video.onloadedmetadata = () => {
            // Skip the very first frame, which is often black.
            const duration = Number.isFinite(video.duration)
                ? video.duration
                : 0;
            video.currentTime = Math.min(atSeconds, duration / 2 || 0);
        };

        video.onseeked = () => {
            if (!video.videoWidth || !video.videoHeight) {
                finish(null);
                return;
            }
            const scale = Math.min(1, maxWidth / video.videoWidth);
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(video.videoWidth * scale);
            canvas.height = Math.round(video.videoHeight * scale);
            const context = canvas.getContext('2d');
            if (!context) {
                finish(null);
                return;
            }
            context.drawImage(video, 0, 0, canvas.width, canvas.height);
            canvas.toBlob(
                blob =>
                    finish(
                        blob
                            ? new File([blob], 'thumbnail.jpg', {
                                  type: 'image/jpeg'
                              })
                            : null
                    ),
                'image/jpeg',
                quality
            );
        };

        video.onerror = () => finish(null);
        video.src = objectUrl;
    });
}
