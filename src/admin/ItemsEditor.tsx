import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef } from "preact/hooks";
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
 * A list of questions, drawn from its schema. Every text is a field, dressed
 * as plain text until it is pointed at, so the list reads as one and there is
 * nothing to switch on before changing it.
 */
export function ItemsEditor<T extends Item>(props: {
  schema: ObjectSchema;
  noun: string;
  items: T[];
  players: [string, string];
  onChange: (items: T[]) => void;
  /** The row picked elsewhere (a letter clicked on the donut). */
  selected?: string | null;
  onSelect?: (id: string) => void;
  /** A last column the schema knows nothing about: the song's audio. */
  extra?: { title: string; cell: (item: T) => ComponentChildren };
}) {
  const { schema, items, extra } = props;
  const body = useRef<HTMLTableSectionElement>(null);
  /** The row just added, to put the cursor in once it is drawn. */
  const added = useRef("");
  const columns = Object.entries(schema.properties).filter(
    ([, f]) => f["x-widget"] !== "hidden" && !f["x-under"],
  );

  function row(id: string): HTMLElement | null {
    return body.current?.querySelector(`[data-id="${CSS.escape(id)}"]`) ?? null;
  }

  useEffect(() => {
    if (!added.current) return;
    const el = row(added.current);
    if (!el) return;
    added.current = "";
    el.querySelector<HTMLElement>("input, textarea")?.focus();
    el.scrollIntoView({ block: "nearest" });
  }, [items]);

  useEffect(() => {
    // Only the list scrolls: the page stays on the board that was clicked.
    const el = props.selected ? row(props.selected) : null;
    const list = el?.closest(".donut-letters");
    if (!el || !list) return;
    const a = el.getBoundingClientRect();
    const b = list.getBoundingClientRect();
    if (a.top < b.top) list.scrollTop -= b.top - a.top;
    if (a.bottom > b.bottom) list.scrollTop += a.bottom - b.bottom;
  }, [props.selected]);

  function patch(id: string, p: Patch): void {
    props.onChange(items.map((it) => (it.id === id ? { ...it, ...p } : it)));
  }

  function insert(at: number): void {
    const item = newItem<T>(schema, items[at - 1]);
    added.current = item.id;
    props.onChange([...items.slice(0, at), item, ...items.slice(at)]);
  }

  function move(from: number, to: number): void {
    const next = [...items];
    next.splice(to, 0, ...next.splice(from, 1));
    props.onChange(next);
  }

  function remove(item: T, i: number): void {
    // Nothing to lose in a row where nothing required was filled in.
    const blank = missing(schema, item).length === schema.required.length;
    if (!blank && !confirm(`Vols esborrar la ${props.noun} ${i + 1}?`)) return;
    props.onChange(items.filter((it) => it.id !== item.id));
  }

  return (
    <div>
      <table class="items">
        <thead>
          <tr>
            <th class="acts" />
            <th class="n">#</th>
            {columns.map(([name, f]) => (
              <th
                key={name}
                style={{ width: f["x-width"] }}
                title={f.description}
              >
                {f.title}
              </th>
            ))}
            {extra && <th>{extra.title}</th>}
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
              >
                <td class="acts">
                  <div class="acts-grid">
                    <button
                      class="sm"
                      title="Puja"
                      disabled={i === 0}
                      onClick={() => move(i, i - 1)}
                    >
                      ↑
                    </button>
                    <button
                      class="sm"
                      title="Baixa"
                      disabled={i === items.length - 1}
                      onClick={() => move(i, i + 1)}
                    >
                      ↓
                    </button>
                    <button
                      class="sm"
                      title={`Insereix una ${props.noun} a sota`}
                      onClick={() => insert(i + 1)}
                    >
                      +
                    </button>
                    <button
                      class="sm danger"
                      title="Esborra"
                      onClick={() => remove(it, i)}
                    >
                      ✕
                    </button>
                  </div>
                </td>
                <td class="n">{i + 1}</td>
                {columns.map(([name]) => (
                  <td key={name}>
                    <Field
                      schema={schema}
                      name={name}
                      item={it}
                      players={props.players}
                      onChange={(p) => patch(it.id, p)}
                    />
                  </td>
                ))}
                {extra && <td class="nowrap">{extra.cell(it)}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
      <button class="sm add-item" onClick={() => insert(items.length)}>
        + Afegeix una {props.noun}
      </button>
    </div>
  );
}

/** The fields of the prova itself: its title and its points. */
export function SettingsEditor<T extends object>(props: {
  schema: ObjectSchema;
  value: T;
  onChange: (value: T) => void;
}) {
  const { schema, value } = props;
  const fields = Object.entries(schema.properties).filter(
    ([, f]) => f["x-widget"] !== "hidden",
  );
  return (
    <div class="row">
      {fields.map(([name, f]) => (
        <label key={name} class="field inline" title={f.description}>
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

/** A field, with whatever the schema tucks under it. */
export function Field(props: {
  schema: ObjectSchema;
  name: string;
  item: object;
  players: [string, string];
  onChange: (patch: Patch) => void;
}) {
  const { schema, name, ...rest } = props;
  const fields = schema.properties;
  return (
    <>
      <Input {...rest} schema={fields[name]} name={name} />
      {Object.entries(fields)
        .filter(([, f]) => f["x-under"] === name)
        .map(([under, f]) => (
          <label key={under} class="under" title={f.description}>
            <Input {...rest} schema={f} name={under} />
            {f.title}
          </label>
        ))}
    </>
  );
}

/** Text that is always seen whole: the box grows with it. */
export function Text(props: {
  value: string;
  /** Several paragraphs, for the presenter. Everything else is one. */
  multiline?: boolean;
  placeholder?: string;
  class?: string;
  onInput: (value: string) => void;
}) {
  const el = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    // The stylesheet does it where the browser knows how.
    if (!el.current || CSS.supports("field-sizing", "content")) return;
    el.current.style.height = "auto";
    el.current.style.height = `${el.current.scrollHeight + 2}px`;
  }, [props.value]);
  return (
    <textarea
      ref={el}
      rows={1}
      class={`text ${props.class ?? ""}`}
      value={props.value}
      placeholder={props.placeholder}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !props.multiline) e.preventDefault();
      }}
      // One paragraph: a pasted line break would end up on the big screen.
      onInput={(e) =>
        props.onInput(
          props.multiline
            ? e.currentTarget.value
            : e.currentTarget.value.replace(/\s*\n\s*/g, " "),
        )
      }
    />
  );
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
              <Text
                class={field(item, "correct") === i ? "ok" : ""}
                placeholder={`Opció ${i === 0 ? "A" : "B"}`}
                value={o.label}
                onInput={(label) => change(i, { label })}
              />
              <Text
                class="muted"
                placeholder="nota per al presentador"
                value={o.note}
                onInput={(note) => change(i, { note })}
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
        value={Number(v ?? schema.default)}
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
  return <Text value={String(v ?? "")} placeholder="—" onInput={set} />;
}
