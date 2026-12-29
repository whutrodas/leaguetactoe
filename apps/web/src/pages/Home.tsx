import { LobbyCodeSchema } from "@leaguetactoe/shared";
import { useId, useState, useSyncExternalStore, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router";
import { Logo } from "../components/Logo.js";
import {
  enterLobby,
  getCurrentLobby,
  leaveLobby,
  onCurrentLobbyChange,
  type JoinRequest,
} from "../lib/connection.js";
import { errorText, type RefusedRequest } from "../lib/errors.js";
import { loadNickname, saveNickname, validNickname } from "../lib/nickname.js";
import { saveSession } from "../lib/session.js";

type Busy = "create" | "join" | "leave" | null;

const HOW_TO_STEPS = ["s1", "s2", "s3", "s4", "s5", "s6"] as const;

export function Home() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [nickname, setNickname] = useState(loadNickname);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const codeId = useId();
  // The server keeps a player in one lobby at a time, so creating or joining
  // another waits until they leave the one they are in.
  const currentLobby = useSyncExternalStore(onCurrentLobbyChange, getCurrentLobby);

  // Only translated texts here, never the server's words.
  const showError = (error: RefusedRequest) =>
    setError(errorText(t, { ...error, message: undefined }));

  const submit = async (kind: "create" | "join") => {
    setError(null);
    setNotice(null);
    if (currentLobby) return;
    const name = validNickname(nickname);
    if (!name) return setError(t("validation.nickname"));
    const upperCode = code.trim().toUpperCase();
    if (kind === "join" && !LobbyCodeSchema.safeParse(upperCode).success) {
      return setError(t("validation.code"));
    }
    saveNickname(name);
    const request: JoinRequest =
      kind === "create"
        ? { event: "lobby:create", payload: { playerName: name } }
        : { event: "lobby:join", payload: { code: upperCode, playerName: name } };
    setBusy(kind);
    const response = await enterLobby(request);
    setBusy(null);
    if (!response.ok) return showError(response.error);
    saveSession(response.data);
    void navigate(`/l/${response.data.code}`);
  };

  const onSaveNickname = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    const name = validNickname(nickname);
    if (!name) return setError(t("validation.nickname"));
    saveNickname(name);
    setNickname(name);
    setNotice(t("home.nicknameSaved"));
  };

  const onLeave = async () => {
    setError(null);
    setNotice(null);
    setBusy("leave");
    const response = await leaveLobby();
    setBusy(null);
    if (!response.ok && response.error.code !== "not-in-lobby") showError(response.error);
  };

  const onCreate = (event: FormEvent) => {
    event.preventDefault();
    void submit("create");
  };
  const onJoin = (event: FormEvent) => {
    event.preventDefault();
    void submit("join");
  };

  return (
    <div className="home-page">
      <section className="card home">
        <Logo className="logo" size={64} />
        <h1>{t("app.name")}</h1>
        <p className="tagline">{t("app.tagline")}</p>

        {/* Enter in the nickname field saves it. */}
        <form onSubmit={onSaveNickname}>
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
        </form>

        {currentLobby && (
          <div className="current-lobby">
            <p>{t("home.inLobby", { code: currentLobby })}</p>
            <Link to={`/l/${currentLobby}`} className="button-link">
              {t("home.backToLobby")}
            </Link>
            <button type="button" disabled={busy !== null} onClick={() => void onLeave()}>
              {busy === "leave" ? t("home.leaving") : t("home.leave")}
            </button>
          </div>
        )}

        <form onSubmit={onCreate}>
          <button type="submit" className="primary" disabled={busy !== null || !!currentLobby}>
            {busy === "create" ? t("home.creating") : t("home.create")}
          </button>
        </form>

        <hr />

        <form onSubmit={onJoin} className="join">
          <h2>{t("home.joinTitle")}</h2>
          <div className="field">
            <label htmlFor={codeId}>
              <span>{t("home.code")}</span>
            </label>
            {/* The code and its Join button in one outline, like the lobby link and its copy button. */}
            <div className="copy-row">
              <input
                id={codeId}
                value={code}
                maxLength={6}
                autoCapitalize="characters"
                placeholder={t("home.codePlaceholder")}
                onChange={(event) => setCode(event.target.value.toUpperCase())}
              />
              <button
                type="submit"
                className="join-button"
                disabled={busy !== null || !!currentLobby}
              >
                {busy === "join" ? t("home.joining") : t("home.join")}
              </button>
            </div>
          </div>
        </form>

        {notice && (
          <p role="status" className="notice">
            {notice}
          </p>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </section>

      <div className="home-info">
        <section className="card">
          <h2>{t("home.about.title")}</h2>
          <p>{t("home.about.body")}</p>
        </section>
        <section className="card">
          <h2>{t("home.howTo.title")}</h2>
          <ol className="steps">
            {HOW_TO_STEPS.map((step) => (
              <li key={step}>{t(`home.howTo.steps.${step}`)}</li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}
