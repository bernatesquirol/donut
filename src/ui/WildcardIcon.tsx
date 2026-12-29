/**
 * A contestant's wildcard, the public's: people. Spent, it fades under a
 * cross. The page colours both: the icon is `currentColor` and the cross is
 * `.wild-cross`.
 */
export function WildcardIcon(props: { spent: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <g fill="currentColor" opacity={props.spent ? 0.45 : 1}>
        <circle cx="4.4" cy="9.4" r="2.5" />
        <circle cx="19.6" cy="9.4" r="2.5" />
        <path d="M0 21v-3.6a4.4 4.4 0 0 1 6-4.1A8 8 0 0 0 4.4 18v3z" />
        <path d="M24 21v-3.6a4.4 4.4 0 0 0-6-4.1A8 8 0 0 1 19.6 18v3z" />
        <circle cx="12" cy="6.6" r="3.6" />
        <path d="M5.8 21v-3.4a6.2 6.2 0 0 1 12.4 0V21z" />
      </g>
      {props.spent && (
        <path
          class="wild-cross"
          d="M4 4l16 16M20 4L4 20"
          fill="none"
          stroke-width="3.6"
        />
      )}
    </svg>
  );
}
