/**
 * Captures a single frame of a local video file as a JPEG, in the browser.
 * Runs on the file before upload, so it works for any size and does not
 * depend on how the video is encoded for streaming. Returns null when the
 * browser cannot decode the video (e.g. an unsupported codec); the reason is
 * logged with console.warn.
 */
export function captureVideoThumbnail(
    file: File,
    {
        atSeconds = 1,
        maxWidth = 1280,
        quality = 0.8,
        timeoutMs = 20000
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
        let captureStarted = false;

        const finish = (result: File | null, reason?: string) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (!result && reason) {
                console.warn(
                    `[thumbnail] Could not capture a frame of "${file.name}" (${file.type || 'unknown type'}): ${reason}`
                );
            }
            video.removeAttribute('src');
            video.load();
            URL.revokeObjectURL(objectUrl);
            resolve(result);
        };

        const timer = setTimeout(
            () => finish(null, `timed out after ${timeoutMs}ms`),
            timeoutMs
        );

        const draw = () => {
            frameToJpeg(video, {maxWidth, quality}).then(
                result => finish(result.file, result.reason),
                error => finish(null, String(error))
            );
        };

        // `loadeddata` means the first frame is decoded, so seeking will
        // produce a drawable frame. Seeking on `loadedmetadata` is unreliable
        // (notably in Safari).
        video.onloadeddata = () => {
            if (captureStarted) return;
            captureStarted = true;
            // Skip the very first frame, which is often black.
            const duration = Number.isFinite(video.duration)
                ? video.duration
                : 0;
            const target = Math.min(atSeconds, duration / 2);
            if (target > 0) {
                video.onseeked = draw;
                video.currentTime = target;
            } else {
                // Seeking to the current position may never fire `seeked`.
                draw();
            }
        };

        video.onerror = () =>
            finish(
                null,
                `video error ${video.error?.code ?? ''} ${video.error?.message ?? ''}`.trim()
            );

        video.preload = 'auto';
        video.muted = true;
        video.playsInline = true;
        video.src = objectUrl;
        video.load();
    });
}

/**
 * Draws the frame a <video> element is currently showing into a JPEG file.
 * For a remote video the element must use crossOrigin="anonymous" and the
 * server must send CORS headers, otherwise the canvas is tainted and the
 * browser refuses to export it.
 */
export function frameToJpeg(
    video: HTMLVideoElement,
    {maxWidth = 1280, quality = 0.8}: {maxWidth?: number; quality?: number} = {}
): Promise<{file: File | null; reason?: string}> {
    if (!video.videoWidth || !video.videoHeight) {
        return Promise.resolve({
            file: null,
            reason: 'the browser cannot decode the video track (codec not supported?)'
        });
    }
    const scale = Math.min(1, maxWidth / video.videoWidth);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const context = canvas.getContext('2d');
    if (!context) {
        return Promise.resolve({file: null, reason: 'no 2D canvas context'});
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    return new Promise(resolve => {
        try {
            canvas.toBlob(
                blob =>
                    resolve(
                        blob
                            ? {
                                  file: new File([blob], 'thumbnail.jpg', {
                                      type: 'image/jpeg'
                                  })
                              }
                            : {
                                  file: null,
                                  reason: 'canvas.toBlob returned nothing'
                              }
                    ),
                'image/jpeg',
                quality
            );
        } catch (error) {
            // SecurityError: the video came from another origin without CORS.
            resolve({
                file: null,
                reason: error instanceof Error ? error.message : String(error)
            });
        }
    });
}
