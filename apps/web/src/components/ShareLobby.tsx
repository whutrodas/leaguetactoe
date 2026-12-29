import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { lobbyUrl } from "../lib/share.js";
import { QrCode } from "./QrCode.js";

export function ShareLobby({ code }: { code: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const url = lobbyUrl(code);
  const linkId = useId();

  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked: the link is still shown and can be selected by hand.
    }
  };

  return (
    <section className="share">
      <h2>{t("share.title")}</h2>
      <p className="code" aria-label={t("share.code")}>
        {code}
      </p>
      <div className="field">
        <label htmlFor={linkId}>
          <span>{t("share.link")}</span>
        </label>
        <div className="copy-row">
          <input
            id={linkId}
            readOnly
            value={url}
            onFocus={(event) => event.currentTarget.select()}
          />
          <button
            type="button"
            className={`copy${copied ? " done" : ""}`}
            aria-label={copied ? t("share.copied") : t("share.copy")}
            title={copied ? t("share.copied") : t("share.copy")}
            onClick={() => void copy()}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path
                d={copied ? "M5 12.5l4.5 4.5L19 7.5" : "M9 9h10v11H9zM15 9V4H5v11h4"}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>
      </div>
      <QrCode value={url} label={t("share.qr")} />
    </section>
  );
}
