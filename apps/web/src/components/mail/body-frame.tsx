"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Shows a received HTML message. The document comes from its own route with a
 * strict Content-Security-Policy, and the iframe sandbox has no allow-scripts:
 * the message cannot run code, submit forms or reach the app. Same-origin
 * access (without scripts in the frame) only lets the app read the height, so
 * the message scrolls with the reader instead of inside a second scroll area.
 */
export function BodyFrame({
  messageId,
  remoteImages,
  title,
}: {
  messageId: string;
  remoteImages: boolean;
  title: string;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(160);

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    let observer: ResizeObserver | undefined;
    const measure = () => {
      const doc = element.contentDocument;
      if (!doc?.documentElement) return;
      setHeight(Math.max(80, doc.documentElement.scrollHeight));
    };
    const onLoad = () => {
      measure();
      observer?.disconnect();
      const body = element.contentDocument?.body;
      if (body) {
        observer = new ResizeObserver(measure);
        observer.observe(body);
      }
    };
    element.addEventListener("load", onLoad);
    return () => {
      element.removeEventListener("load", onLoad);
      observer?.disconnect();
    };
  }, [messageId, remoteImages]);

  const src = `/api/mail/messages/${messageId}/body${remoteImages ? "?images=remote" : ""}`;
  return (
    <iframe
      ref={frame}
      key={src}
      src={src}
      title={title}
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      referrerPolicy="no-referrer"
      loading="lazy"
      className="block w-full rounded-md bg-white shadow-control"
      style={{ height }}
    />
  );
}
