import type { ComponentChildren } from "preact";
import { useEffect, useRef } from "preact/hooks";
import {
  field,
  missing,
  newItem,
  type FieldSchema,
  type Item,
  type ObjectSchema,
} from "../show/schema";
import type { QuoteOption } from "../show/types";

type Patch = Record<string, unknown>;

/**
 * A list of questions, drawn from its schema: readable in full by default,
 * and as a form with insert, move and delete on every row while `editing`.
 */
export function ItemsEditor<T extends Item>(props: {
  schema: ObjectSchema;
  noun: string;
  items: T[];
  players: [string, string];
  editing: boolean;
  onEdit: () => void;
  onChange: (items: T[]) => void;
  /** The row picked elsewhere (a letter clicked on the donut). */
  selected?: string | null;
  onSelect?: (id: string) => void;
  /** A last column the schema knows nothing about: the song's audio. */
  extra?: { title: string; cell: (item: T) => ComponentChildren };
}) {
  const { schema, items, editing, extra } = props;
  const body = useRef<HTMLTableSectionElement>(null);
  /** The row just added, to put the cursor in once it is drawn. */
  const added = useRef("");
  const columns = Object.entries(schema.properties).filter(
    ([, f]) => f["x-widget"] !== "hidden",
  );
  const hints = columns.filter(([, f]) => f.description);

  function row(id: string): HTMLElement | null {
    return body.current?.querySelector(`[data-id="${CSS.escape(id)}"]`) ?? null;
  }

  useEffect(() => {
    if (!added.current || !editing) return;
    const el = row(added.current);
    if (!el) return;
    added.current = "";
    el.querySelector<HTMLElement>("input, textarea")?.focus();
    el.scrollIntoView({ block: "nearest" });
  }, [items, editing]);

  useEffect(() => {
    if (props.selected)
      row(props.selected)?.scrollIntoView({ block: "nearest" });
  }, [props.selected]);

  function patch(id: string, p: Patch): void {
    props.onChange(items.map((it) => (it.id === id ? { ...it, ...p } : it)));
  }

  function insert(at: number): void {
    const item = newItem<T>(schema, items[at - 1]);
    added.current = item.id;
    props.onChange([...items.slice(0, at), item, ...items.slice(at)]);
    if (!editing) props.onEdit();
  }

  function move(from: number, to: number): void {
    const next = [...items];
    next.splice(to, 0, ...next.splice(from, 1));
    props.onChange(next);
  }

  function remove(item: T, i: number): void {
    // Nothing to lose in a row where nothing required was filled in.
    const blank = missing(schema, item).length === schema.required.length;
    if (!blank && !confirm(`Esborrar ${props.noun} ${i + 1}?`)) return;
    props.onChange(items.filter((it) => it.id !== item.id));
  }

  return (
    <div>
      {editing &&
        hints.map(([name, f]) => (
          <p key={name} class="muted">
            <b>{f.title}:</b> {f.description}
          </p>
        ))}
      <table class={`items ${editing ? "editing" : "reading"}`}>
        <thead>
          <tr>
            <th class="n">#</th>
            {columns.map(([name, f]) => (
              <th key={name} style={{ width: f["x-width"] }}>
                {f.title}
              </th>
            ))}
            {extra && <th>{extra.title}</th>}
            {editing && <th class="acts" />}
          </tr>
        </thead>
        <tbody ref={body}>
          {items.map((it, i) => {
            const lacks = missing(schema, it);
            return (
              <tr
                key={it.id}
                data-id={it.id}
                class={`${lacks.length ? "missing" : ""} ${props.selected === it.id ? "selected" : ""}`}
                title={lacks.length ? `Falta: ${lacks.join(", ")}` : undefined}
                onFocusIn={() => props.onSelect?.(it.id)}
                onClick={editing ? undefined : () => props.onSelect?.(it.id)}
              >
                <td class="n">{i + 1}</td>
                {columns.map(([name, f]) => (
                  <td key={name}>
                    {editing ? (
                      <Input
                        schema={f}
                        name={name}
                        item={it}
                        players={props.players}
                        onChange={(p) => patch(it.id, p)}
                      />
                    ) : (
                      <Value
                        schema={f}
                        name={name}
                        item={it}
                        players={props.players}
                      />
                    )}
                  </td>
                ))}
                {extra && <td class="nowrap">{extra.cell(it)}</td>}
                {editing && (
                  <td class="acts nowrap">
                    <button
                      class="sm"
                      title="Pujar"
                      disabled={i === 0}
                      onClick={() => move(i, i - 1)}
                    >
                      ↑
                    </button>
                    <button
                      class="sm"
                      title="Baixar"
                      disabled={i === items.length - 1}
                      onClick={() => move(i, i + 1)}
                    >
                      ↓
                    </button>
                    <button
                      class="sm"
                      title={`Inserir ${props.noun} a sota`}
                      onClick={() => insert(i + 1)}
                    >
                      +
                    </button>
                    <button
                      class="sm danger"
                      title="Esborrar"
                      onClick={() => remove(it, i)}
                    >
                      ✕
                    </button>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      <button class="sm add-item" onClick={() => insert(items.length)}>
        + Afegir {props.noun}
      </button>
    </div>
  );
}

/** The fields of the prova itself: its title and its points. */
export function SettingsEditor<T extends object>(props: {
  schema: ObjectSchema;
  value: T;
  editing: boolean;
  onChange: (value: T) => void;
}) {
  const { schema, value } = props;
  const fields = Object.entries(schema.properties);
  if (!props.editing) {
    return (
      <p class="muted">
        {fields
          .map(([name, f]) => `${f.title}: ${String(field(value, name) ?? "")}`)
          .join(" · ")}
      </p>
    );
  }
  return (
    <div class="row">
      {fields.map(([name, f]) => (
        <label key={name} class="field inline">
          <span>{f.title}</span>
          <Input
            schema={f}
            name={name}
            item={value}
            players={["", ""]}
            onChange={(p) => props.onChange({ ...value, ...p })}
          />
        </label>
      ))}
    </div>
  );
}

interface CellProps {
  schema: FieldSchema;
  name: string;
  item: object;
  players: [string, string];
}

function Value({ schema, name, item, players }: CellProps) {
  const v = field(item, name);
  switch (schema["x-widget"]) {
    case "seat":
      return <>{players[Number(v)] ?? ""}</>;
    case "letter":
      return <b class="big-letter">{String(v ?? "")}</b>;
    case "options": {
      const correct = field(item, "correct");
      return (
        <>
          {(v as QuoteOption[]).map((o, i) => (
            <div key={i} class={correct === i ? "ok" : ""}>
              {correct === i ? "✓" : "○"} {o.label || "—"}
              {o.note && <span class="muted"> · {o.note}</span>}
            </div>
          ))}
        </>
      );
    }
  }
  if (schema.type === "boolean") return <>{v ? "✓" : ""}</>;
  return <>{String(v ?? "") || <span class="muted">—</span>}</>;
}

function Input(props: CellProps & { onChange: (patch: Patch) => void }) {
  const { schema, name, item, players } = props;
  const v = field(item, name);
  const set = (value: unknown) => props.onChange({ [name]: value });

  switch (schema["x-widget"]) {
    case "seat":
      return (
        <select
          value={Number(v)}
          onChange={(e) => set(Number(e.currentTarget.value))}
        >
          {players.map((p, i) => (
            <option key={i} value={i}>
              {p}
            </option>
          ))}
        </select>
      );
    case "long":
      return (
        <textarea
          rows={1}
          value={String(v ?? "")}
          // One paragraph: a pasted line break would end up on the big screen.
          onInput={(e) => set(e.currentTarget.value.replace(/\s*\n\s*/g, " "))}
        />
      );
    case "letter":
      return (
        <input
          type="text"
          class="letter"
          value={String(v ?? "")}
          onFocus={(e) => e.currentTarget.select()}
          onInput={(e) => {
            // The last one typed, so typing over a letter replaces it.
            const typed = [...e.currentTarget.value.trim().toUpperCase()];
            const letter = typed[typed.length - 1] ?? "?";
            e.currentTarget.value = letter;
            set(letter);
          }}
        />
      );
    case "options": {
      const options = v as QuoteOption[];
      const change = (i: number, p: Partial<QuoteOption>) =>
        set(options.map((o, j) => (j === i ? { ...o, ...p } : o)));
      return (
        <>
          {options.map((o, i) => (
            <div key={i} class="opt-row">
              <input
                type="radio"
                name={`right-${String(field(item, "id"))}`}
                title="És la bona"
                checked={field(item, "correct") === i}
                onChange={() => props.onChange({ correct: i })}
              />
              <input
                type="text"
                placeholder={`Opció ${i === 0 ? "A" : "B"}`}
                value={o.label}
                onInput={(e) => change(i, { label: e.currentTarget.value })}
              />
              <input
                type="text"
                placeholder="Nota (en revelar)"
                value={o.note}
                onInput={(e) => change(i, { note: e.currentTarget.value })}
              />
            </div>
          ))}
        </>
      );
    }
  }
  if (schema.type === "boolean") {
    return (
      <input
        type="checkbox"
        checked={v === true}
        onChange={(e) => set(e.currentTarget.checked)}
      />
    );
  }
  if (schema.type === "integer") {
    return (
      <input
        type="number"
        class="num"
        min={schema.minimum}
        value={Number(v)}
        onInput={(e) =>
          set(
            Math.max(
              schema.minimum ?? -Infinity,
              Math.round(Number(e.currentTarget.value) || 0),
            ),
          )
        }
      />
    );
  }
  return (
    <input
      type="text"
      value={String(v ?? "")}
      onInput={(e) => set(e.currentTarget.value)}
    />
  );
}
