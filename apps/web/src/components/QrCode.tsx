import QRCode from "qrcode";
import { useEffect, useState } from "react";

/** A QR code for `value`, drawn as an SVG image. */
export function QrCode({ value, label }: { value: string; label: string }) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    QRCode.toString(value, { type: "svg", margin: 1, color: { dark: "#010a13", light: "#f0e6d2" } })
      .then((svg) => {
        if (current) setSrc(`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`);
      })
      .catch(() => {
        if (current) setSrc(null);
      });
    return () => {
      current = false;
    };
  }, [value]);

  // An image, not inline markup, so nothing in the SVG can run as part of the page.
  return src ? <img className="qr" src={src} alt={label} width={160} height={160} /> : null;
}
