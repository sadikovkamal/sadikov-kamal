import { youTubeEmbedUrl } from "@/lib/courses/youtube";

/** Privacy-enhanced YouTube player (CSP frame-src allows only this host). */
export function VideoEmbed({ id }: { id: string }) {
  return (
    <div className="aspect-video w-full max-w-2xl overflow-hidden rounded-[12px] border border-line bg-s2">
      <iframe
        src={youTubeEmbedUrl(id)}
        title="YouTube video"
        className="block size-full"
        allow="encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        loading="lazy"
      />
    </div>
  );
}
