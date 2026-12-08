import { PlayerNameSchema } from "@leaguetactoe/shared";
import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router";
import { WaitingRoom } from "../components/WaitingRoom.js";
import { enterLobby, leaveLobby } from "../lib/connection.js";
import { errorKey } from "../lib/errors.js";
import { resumeSavedSession, useLobbySnapshot } from "../lib/lobby.js";
import { loadNickname, saveNickname } from "../lib/nickname.js";
import { clearSession, saveSession } from "../lib/session.js";

/** Opening a lobby link without a seat: ask for a nickname, then join. */
function JoinForm({ code }: { code: string }) {
  const { t } = useTranslation();
  const [nickname, setNickname] = useState(loadNickname);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = PlayerNameSchema.safeParse(nickname);
    if (!parsed.success) return setError(t("validation.nickname"));
    setError(null);
    setBusy(true);
    const response = await enterLobby({
      event: "lobby:join",
      payload: { code, playerName: parsed.data },
    });
    setBusy(false);
    if (!response.ok) {
      const message = "message" in response.error ? response.error.message : undefined;
      return setError(
        t(errorKey(response.error.code), { defaultValue: message ?? t("errors.generic") }),
      );
    }
    saveNickname(parsed.data);
    saveSession(response.data);
  };

  return (
    <section className="card">
      <h1>{t("lobby.joinTitle", { code })}</h1>
      <form onSubmit={(event) => void submit(event)}>
        <label className="field">
          <span>{t("home.nickname")}</span>
          <input
            value={nickname}
            maxLength={24}
            autoComplete="nickname"
            placeholder={t("home.nicknamePlaceholder")}
            onChange={(event) => setNickname(event.target.value)}
          />
        </label>
        <button type="submit" className="primary" disabled={busy}>
          {busy ? t("home.joining") : t("home.join")}
        </button>
      </form>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <p>
        <Link to="/">{t("lobby.back")}</Link>
      </p>
    </section>
  );
}

/** Opening a lobby link while seated in another: leave that one first. */
function InOtherLobby({ current }: { current: string }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const leave = async () => {
    setError(null);
    setBusy(true);
    const response = await leaveLobby();
    setBusy(false);
    // On success the store forgets the lobby and this page offers to join.
    if (response.ok || response.error.code === "not-in-lobby") return;
    const message = "message" in response.error ? response.error.message : undefined;
    setError(t(errorKey(response.error.code), { defaultValue: message ?? t("errors.generic") }));
  };

  return (
    <section className="card">
      <p>{t("lobby.elsewhere", { code: current })}</p>
      <p>
        <Link to={`/l/${current}`}>{t("lobby.goThere", { code: current })}</Link>
      </p>
      <button type="button" disabled={busy} onClick={() => void leave()}>
        {busy ? t("home.leaving") : t("lobby.leave")}
      </button>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </section>
  );
}

/** What to show while there is no lobby yet. */
type Entry = "resuming" | "offline" | "name";

export function LobbyPage() {
  const { t } = useTranslation();
  // Codes are upper case; a link typed in lower case still opens the lobby.
  const code = (useParams().code ?? "").toUpperCase();
  const { lobby, seated, closed } = useLobbySnapshot();
  const inThisLobby = lobby?.code === code;
  const [entry, setEntry] = useState<Entry>("resuming");
  const [attempt, setAttempt] = useState(0);

  // A refreshed page has no lobby yet: try to take the saved seat back first.
  useEffect(() => {
    if (lobby) return;
    let current = true;
    void resumeSavedSession().then((response) => {
      if (!current || response?.ok) return;
      // Server unreachable (or still waking up): keep the seat and offer a retry.
      if (response?.error.code === "network") return setEntry("offline");
      if (response) clearSession();
      setEntry("name");
    });
    return () => {
      current = false;
    };
  }, [code, lobby, attempt]);

  if (closed && closed.code === code) {
    return (
      <section className="card">
        <h1>{t("lobby.title", { code })}</h1>
        <p role="alert">{t(`lobby.closed.${closed.reason}`)}</p>
        <Link to="/">{t("lobby.back")}</Link>
      </section>
    );
  }

  if (lobby && !inThisLobby) return <InOtherLobby current={lobby.code} />;

  if (lobby && inThisLobby) {
    if (lobby.status !== "waiting") {
      return (
        <section className="card">
          <h1>{t("lobby.title", { code })}</h1>
          <p>{t("lobby.gameSoon")}</p>
        </section>
      );
    }
    // The seat comes from the server's answer for this lobby, never from a
    // saved session that may belong to another one.
    return <WaitingRoom lobby={lobby} seat={seated?.code === code ? seated.seat : null} />;
  }

  if (entry === "name") return <JoinForm code={code} />;
  if (entry === "offline") {
    return (
      <section className="card">
        <p role="alert">{t("errors.offline")}</p>
        <button
          type="button"
          onClick={() => {
            setEntry("resuming");
            setAttempt((n) => n + 1);
          }}
        >
          {t("lobby.retry")}
        </button>
      </section>
    );
  }
  return (
    <section className="card">
      <p>{t("lobby.connecting")}</p>
    </section>
  );
}
