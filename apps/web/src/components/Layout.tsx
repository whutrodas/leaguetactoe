import { useTranslation } from "react-i18next";
import { Link, Outlet } from "react-router";
import { LanguageSwitcher } from "./LanguageSwitcher.js";
import { Logo } from "./Logo.js";
import { ThemeToggle } from "./ThemeToggle.js";

export function Layout() {
  const { t } = useTranslation();
  return (
    <div className="shell">
      <header className="header">
        <Link to="/" className="brand">
          <Logo size={26} />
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
        <p>
          {t("footer.credits")}{" "}
          <a href="https://lol.fandom.com" rel="noreferrer">
            lol.fandom.com
          </a>
        </p>
      </footer>
    </div>
  );
}
