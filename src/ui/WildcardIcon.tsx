/**
 * A contestant's wildcard: people for the public's, an old telephone with its
 * dial for the call, both from 3 to 21 high. Spent, it fades under a cross. The page colours both:
 * the icon is `currentColor` and the cross is `.wild-cross`.
 */
export function WildcardIcon(props: {
  kind: "public" | "phone";
  spent: boolean;
}) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <g fill="currentColor" opacity={props.spent ? 0.45 : 1}>
        {props.kind === "public" ? (
          <>
            <circle cx="4.4" cy="9.4" r="2.5" />
            <circle cx="19.6" cy="9.4" r="2.5" />
            <path d="M0 21v-3.6a4.4 4.4 0 0 1 6-4.1A8 8 0 0 0 4.4 18v3z" />
            <path d="M24 21v-3.6a4.4 4.4 0 0 0-6-4.1A8 8 0 0 1 19.6 18v3z" />
            <circle cx="12" cy="6.6" r="3.6" />
            <path d="M5.8 21v-3.4a6.2 6.2 0 0 1 12.4 0V21z" />
          </>
        ) : (
          <>
            <path d="M1 10.6V9C1 1 23 1 23 9v1.6h-5.6V8.2c-3-.9-7.8-.9-10.8 0v2.4z" />
            <path
              fill-rule="evenodd"
              d="M8.4 9.3h7.2l5.9 7.6V21h-19v-4.1zM12 11.6a3.6 3.6 0 1 0 0 7.2 3.6 3.6 0 0 0 0-7.2z"
            />
            <circle cx="12" cy="15.2" r="1.7" />
          </>
        )}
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
