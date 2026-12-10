import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { championName, iconUrl, searchChampions, type Champion } from "../../lib/champions.js";

interface Props {
  champions: readonly Champion[];
  version: string;
  /** Champions that already claimed a cell this round. */
  used: ReadonlySet<string>;
  /** Heading for the input, for example which cell is being claimed. */
  label: string;
  busy: boolean;
  onPick: (championId: string) => void;
  onCancel: () => void;
}

/** A search box with a list of matching champions. Works with keyboard, mouse and touch. */
export function ChampionPicker({ champions, version, used, label, busy, onPick, onCancel }: Props) {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage ?? "en";
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();

  useEffect(() => input.current?.focus(), []);

  const matches = useMemo(
    () => searchChampions(champions, query, language),
    [champions, query, language],
  );
  const optionId = (index: number) => `${listId}-${index}`;
  const open = query.trim() !== "";

  const choose = (champion: Champion | undefined) => {
    if (!champion || used.has(champion.id) || busy) return;
    onPick(champion.id);
    setQuery("");
    setActive(0);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((i) => Math.min(i + 1, matches.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      choose(matches[active]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      if (query) setQuery("");
      else onCancel();
    }
  };

  return (
    <div
      className="picker-layer"
      onMouseDown={(event) => event.target === event.currentTarget && onCancel()}
    >
      <div className="picker" role="dialog" aria-modal="true" aria-label={label}>
        <label className="field" htmlFor={`${listId}-input`}>
          <span>{label}</span>
        </label>
        <input
          id={`${listId}-input`}
          ref={input}
          role="combobox"
          aria-expanded={open && matches.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && matches.length > 0 ? optionId(active) : undefined}
          value={query}
          placeholder={t("game.searchPlaceholder")}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="go"
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
        />
        <ul id={listId} role="listbox" className="options" hidden={!open}>
          {open && matches.length === 0 && <li className="none">{t("game.noMatch")}</li>}
          {matches.map((champion, index) => {
            const isUsed = used.has(champion.id);
            return (
              <li
                key={champion.id}
                id={optionId(index)}
                role="option"
                aria-selected={index === active}
                aria-disabled={isUsed}
                className={`option${index === active ? " active" : ""}${isUsed ? " used" : ""}`}
                // mousedown, not click, so the input keeps focus and the phone keyboard stays up.
                onMouseDown={(event) => {
                  event.preventDefault();
                  choose(champion);
                }}
              >
                <img src={iconUrl(version, champion.icon)} alt="" width={40} height={40} />
                <span>{championName(champion, language)}</span>
                {isUsed && <em>{t("game.used")}</em>}
              </li>
            );
          })}
        </ul>
        <button type="button" className="link" onClick={onCancel}>
          {t("game.cancelPick")}
        </button>
      </div>
    </div>
  );
}
