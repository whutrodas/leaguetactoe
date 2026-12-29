import QRCode from "qrcode";
import { useEffect, useState, type CSSProperties } from "react";

/**
 * A QR code for `value`, drawn in the theme's gold on the page's own background instead of black
 * on white. The code is an SVG used as a mask over a gold fill, so it follows the light and dark
 * themes without being drawn again, and nothing in the SVG can run as part of the page.
 */
export function QrCode({ value, label }: { value: string; label: string }) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    // Only the modules are drawn: the light parts are transparent, so the mask lets them through.
    QRCode.toString(value, {
      type: "svg",
      margin: 0,
      color: { dark: "#000000ff", light: "#00000000" },
    })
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

  if (!src) return null;
  const mask = `url("${src}")`;
  return (
    <div className="qr-frame">
      <div
        className="qr"
        role="img"
        aria-label={label}
        style={{ maskImage: mask, WebkitMaskImage: mask } as CSSProperties}
      />
    </div>
  );
}
