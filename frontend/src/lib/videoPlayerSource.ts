/**
 * Video.js8 requires a type or recognized extension to choose its Html5
 * handler. The submission-read contract allows opaque signed paths with no
 * MIME field. A supported native-format hint selects that handler; its
 * handleSource passes only src to the media element, which decodes the actual
 * response Content-Type/bytes. Never probe or rewrite a temporary signed URL.
 */
export function videoPlayerSource(url: string, mimeType: string | undefined, canPlayType: (type: string) => string) {
  if (mimeType) return { src: url, type: mimeType }
  try {
    const path = new URL(url).pathname
    if (/\.mp4$/i.test(path)) return { src: url, type: 'video/mp4' }
    if (/\.webm$/i.test(path)) return { src: url, type: 'video/webm' }
  } catch { /* Injected sources may be opaque; the native hint still works. */ }
  for (const type of ['video/mp4', 'video/webm']) {
    try { if (canPlayType(type)) return { src: url, type } } catch { /* Unsupported browser capability. */ }
  }
  // Let the normal bounded player error/retry UI handle unavailable codecs.
  return { src: url }
}
