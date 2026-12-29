import { useTranslation } from "react-i18next";
import { Link } from "react-router";

export function NotFound() {
  const { t } = useTranslation();
  return (
    <section className="card">
      <h1>{t("notFound.title")}</h1>
      <Link to="/" className="button-link">
        {t("notFound.back")}
      </Link>
    </section>
  );
}
