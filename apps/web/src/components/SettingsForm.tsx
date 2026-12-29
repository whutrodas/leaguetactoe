import {
  CATEGORY_FAMILIES,
  MAX_TURN_SECONDS,
  MIN_CATEGORY_FAMILIES,
  MIN_TURN_SECONDS,
  SERIES_FORMATS,
  type CategoryFamily,
  type LobbySettings,
} from "@leaguetactoe/shared";
import { useTranslation } from "react-i18next";
import { CategoryIcon } from "./game/CategoryIcon.js";

/** A representative category for each family, to borrow its icon (lore has its own). */
const FAMILY_ICON: Record<CategoryFamily, string> = {
  attributes: "category.class.marksman",
  lore: "family.lore",
  cosmetics: "category.skin",
  "pro-play": "category.pro.worlds-final",
  kit: "category.kit.dash-leap",
};

const TURN_PRESETS = [15, 20, 30, 45, 60, 90, 120].filter(
  (s) => s >= MIN_TURN_SECONDS && s <= MAX_TURN_SECONDS,
);

interface Props {
  settings: LobbySettings;
  /** Only the host can change settings. */
  editable: boolean;
  onChange: (settings: LobbySettings) => void;
}

export function SettingsForm({ settings, editable, onChange }: Props) {
  const { t } = useTranslation();
  const atMinimum = settings.families.length <= MIN_CATEGORY_FAMILIES;
  // Keep the current value selectable even when it isn't one of the presets.
  const turnOptions = TURN_PRESETS.includes(settings.turnSeconds)
    ? TURN_PRESETS
    : [...TURN_PRESETS, settings.turnSeconds].sort((a, b) => a - b);

  const toggleFamily = (family: CategoryFamily, on: boolean) => {
    const families = on
      ? CATEGORY_FAMILIES.filter((f) => f === family || settings.families.includes(f))
      : settings.families.filter((f) => f !== family);
    if (families.length < MIN_CATEGORY_FAMILIES) return;
    onChange({ ...settings, families });
  };

  return (
    <fieldset className="settings" disabled={!editable}>
      <legend>{t("settings.title")}</legend>
      {!editable && (
        <p className="hint locked">
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
            <path
              d="M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
          </svg>
          {t("settings.readOnly")}
        </p>
      )}

      <label className="field">
        <span>{t("settings.turnSeconds")}</span>
        <select
          value={settings.turnSeconds}
          onChange={(event) => onChange({ ...settings, turnSeconds: Number(event.target.value) })}
        >
          {turnOptions.map((seconds) => (
            <option key={seconds} value={seconds}>
              {t("settings.seconds", { count: seconds })}
            </option>
          ))}
        </select>
      </label>

      <label className="field">
        <span>{t("settings.format")}</span>
        <select
          value={settings.format}
          onChange={(event) =>
            onChange({ ...settings, format: event.target.value as LobbySettings["format"] })
          }
        >
          {SERIES_FORMATS.map((format) => (
            <option key={format} value={format}>
              {t(`settings.formats.${format}`)}
            </option>
          ))}
        </select>
      </label>

      <label className="check">
        <input
          type="checkbox"
          checked={settings.steals}
          onChange={(event) => onChange({ ...settings, steals: event.target.checked })}
        />
        <span>
          {t("settings.steals")}
          <small className="hint">{t("settings.stealsHint")}</small>
        </span>
      </label>

      <div className="families" role="group" aria-labelledby="families-label">
        <span id="families-label" className="label">
          {t("settings.families")}
        </span>
        {CATEGORY_FAMILIES.map((family) => {
          const on = settings.families.includes(family);
          const locked = on && atMinimum;
          return (
            <label key={family} className="check family">
              <input
                type="checkbox"
                checked={on}
                disabled={locked}
                onChange={(event) => toggleFamily(family, event.target.checked)}
              />
              <span className={`badge ${family}`} aria-hidden="true">
                <CategoryIcon labelKey={FAMILY_ICON[family]} />
              </span>
              <span>{t(`settings.familyNames.${family}`)}</span>
            </label>
          );
        })}
        {atMinimum && (
          <p className="hint" role="note">
            {t("settings.familiesHint", { count: MIN_CATEGORY_FAMILIES })}
          </p>
        )}
      </div>
    </fieldset>
  );
}
