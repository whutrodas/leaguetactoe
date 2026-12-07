import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { lobbyUrl } from "../lib/share.js";
import { QrCode } from "./QrCode.js";

export function ShareLobby({ code }: { code: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const url = lobbyUrl(code);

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
      <label className="field">
        <span>{t("share.link")}</span>
        <input readOnly value={url} onFocus={(event) => event.currentTarget.select()} />
      </label>
      <button type="button" onClick={() => void copy()}>
        {copied ? t("share.copied") : t("share.copy")}
      </button>
      <QrCode value={url} label={t("share.qr")} />
    </section>
  );
}
