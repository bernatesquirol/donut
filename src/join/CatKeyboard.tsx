/**
 * An on-screen keyboard for Catalan, drawn by the page.
 *
 * Picalletres is a spelling test, and a phone's own keyboard comes with a
 * dictionary that corrects the spelling for you. So the answer is never typed
 * into a text field: the display is a plain element, the phone's keyboard
 * never opens, and every character comes from these keys — the alphabet, the
 * accented vowels Catalan uses, ç, the middle dot of l·l, the apostrophe and
 * the hyphen.
 */

const ROWS = [
  ["à", "è", "é", "í", "ï", "ò", "ó", "ú", "ü"],
  ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"],
  ["a", "s", "d", "f", "g", "h", "j", "k", "l", "ç"],
  ["z", "x", "c", "v", "b", "n", "m", "·", "'", "-"],
];

export function CatKeyboard(props: {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  submitLabel: string;
  disabled?: boolean;
}) {
  const press = (k: string) => {
    if (props.disabled) return;
    if (props.value.length >= 40) return;
    props.onChange(props.value + k);
  };
  return (
    <div class={`kb ${props.disabled ? "off" : ""}`}>
      <div class="kb-display" aria-live="polite">
        {props.value ? (
          props.value.toUpperCase()
        ) : (
          <span class="kb-ph">Escriu amb aquest teclat</span>
        )}
        <span class="kb-caret" />
      </div>
      {ROWS.map((row, r) => (
        <div class={`kb-row ${r === 0 ? "accents" : ""}`} key={r}>
          {row.map((k) => (
            <button
              type="button"
              key={k}
              class="kb-key"
              // pointerdown, so a fast thumb does not lose letters to the
              // click delay, and no focus is ever taken.
              onPointerDown={(e) => {
                e.preventDefault();
                press(k);
              }}
            >
              {k === "·" ? "·" : k.toUpperCase()}
            </button>
          ))}
        </div>
      ))}
      <div class="kb-row">
        <button
          type="button"
          class="kb-key wide"
          onPointerDown={(e) => {
            e.preventDefault();
            if (!props.disabled) props.onChange(props.value.slice(0, -1));
          }}
        >
          ⌫
        </button>
        <button
          type="button"
          class="kb-key space"
          onPointerDown={(e) => {
            e.preventDefault();
            press(" ");
          }}
        >
          espai
        </button>
        <button
          type="button"
          class="kb-key send"
          disabled={props.disabled || !props.value.trim()}
          onClick={props.onSubmit}
        >
          {props.submitLabel}
        </button>
      </div>
    </div>
  );
}
