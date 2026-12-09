import { useTranslation } from "react-i18next";
import { Link, Outlet } from "react-router";
import { LanguageSwitcher } from "./LanguageSwitcher.js";
import { ThemeToggle } from "./ThemeToggle.js";

export function Layout() {
  const { t } = useTranslation();
  return (
    <div className="shell">
      <header className="header">
        <Link to="/" className="brand">
          {t("app.name")}
        </Link>
        <div className="header-tools">
          <ThemeToggle />
          <LanguageSwitcher />
        </div>
      </header>
      <main className="main">
        <Outlet />
      </main>
      <footer className="footer">
        <p>{t("footer.disclaimer")}</p>
      </footer>
    </div>
  );
}
