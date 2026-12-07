import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router";

/** Placeholder until the lobby screens are built. */
export function LobbyPage() {
  const { t } = useTranslation();
  const { code } = useParams();
  return (
    <section className="card">
      <h1>{t("lobby.title", { code })}</h1>
      <p>{t("lobby.soon")}</p>
      <Link to="/">{t("lobby.back")}</Link>
    </section>
  );
}
