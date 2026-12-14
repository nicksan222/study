/** A landscape unfolding from the pages of a book. */
export function WelcomeArt() {
  return (
    <svg className="ui-welcome-art" viewBox="0 0 320 132" fill="none" aria-hidden="true">
      <g stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
        <ellipse
          cx="160"
          cy="118"
          rx="116"
          ry="5"
          stroke="none"
          fill="currentColor"
          opacity=".07"
        />
        <g stroke="var(--identity-orange)" strokeWidth="1.6">
          <circle cx="160" cy="54" r="32" fill="var(--identity-orange)" fillOpacity=".15" />
          <circle cx="160" cy="54" r="25" fill="var(--identity-orange)" stroke="none" />
          <path d="M160 4v9m-19-5 4 8m-21 2 7 6m-20 8 10 4m58-28-4 8m21 2-7 6m20 8-10 4" />
        </g>
        <g strokeWidth="1.6">
          <path d="M60 75 110 39l37 28 44-27 21 21 15-9 37 32-104 23Z" fill="var(--background)" />
          <path
            d="m93 52 16-12 21 16-15-6-4 6-5-8Z"
            fill="currentColor"
            stroke="none"
            opacity=".45"
          />
          <path
            d="M54 83q20-22 48-21c29 1 43 20 66 8s42-23 64-9l38 23-111 24Z"
            fill="var(--identity-teal)"
            stroke="var(--identity-teal)"
          />
          <path
            d="M133 71q15 4 39 1c-42 9 23 10-13 25l-16-3c38-10-25-10 10-21Z"
            stroke="none"
            fill="var(--background)"
          />
          <path d="M72 28q6 0 9 5 1-7 8-9m4-8q4 0 6 3 1-4 5-6m124 14q5 0 8 4 2-6 7-7" />
          <path
            d="M37 67q-20-10-19-20 16 1 19 20Zm2-1q-3-18 6-23 6 9-6 23Zm244 5q3-16 19-17-1 12-19 17Zm-1-2q-12-10-6-21 9 6 6 21Z"
            fill="var(--identity-teal)"
            stroke="var(--identity-teal)"
          />
          <path
            d="M31 91h-8m3-5v10m267-5h8m-4-5v10M53 28h8m-4-4v8m201 2h10m-5-5v10"
            stroke="var(--identity-orange)"
          />
        </g>
        <g strokeWidth="2" strokeLinejoin="round">
          <path
            d="m56 74-15 33q-1 4 4 4l93 4q22 12 44 0l93-4q5 0 4-4l-15-33Z"
            fill="var(--identity-orange)"
          />
          <path
            d="M160 91Q126 68 59 69l-11 34q76 0 112 11 36-11 112-11l-11-34q-67-1-101 22Z"
            fill="var(--background)"
          />
          <path
            d="M160 90q-37-27-91-28L56 96q68 2 104 18 36-16 104-18l-13-34q-54 1-91 28Z"
            fill="var(--background)"
          />
          <path d="M160 90v23" />
          <path
            d="M78 74q38 4 67 19m-70-12q34 3 55 12m-58-5q17 1 32 5m138-19q-38 4-67 19m70-12q-34 3-55 12m58-5q-17 1-32 5"
            strokeWidth="1.4"
            opacity=".48"
          />
          <path
            d="M199 95q5 0 12-3l7 31-8-4-5 7Z"
            fill="var(--identity-orange)"
            strokeWidth="1.5"
          />
        </g>
      </g>
    </svg>
  );
}
