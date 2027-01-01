import { SelectedIcon } from '@study/icons';
import { useId } from 'react';
import type { ReactNode, Ref } from 'react';

/** `empty` invites adding something, `info` only explains, and `error` reports a failure. */
type StateMessageTone = 'empty' | 'info' | 'error';

type StateMessageArt = 'note' | 'file' | 'cards';

const strong = 'var(--ui-state-art-strong)';

const soft = 'var(--ui-state-art-soft)';

function NoteArt({ tone }: { tone: StateMessageTone }) {
  if (tone !== 'error')
    return (
      <>
        <rect
          x="40"
          y="10"
          width="56"
          height="74"
          rx="6"
          transform="rotate(7 68 47)"
          fill="var(--card)"
          stroke={soft}
          strokeWidth="1.5"
        />
        <rect
          x="28"
          y="14"
          width="56"
          height="74"
          rx="6"
          fill="var(--card)"
          stroke={strong}
          strokeWidth="1.5"
        />
        <path d="M38 28h24" stroke={strong} strokeWidth="4" strokeLinecap="round" />
        <path
          d="M38 42h36M38 51h30M38 60h34M38 69h18"
          stroke={soft}
          strokeWidth="3"
          strokeLinecap="round"
        />
      </>
    );

  return (
    <>
      <g transform="rotate(-5 60 50)">
        <path
          d="M34 14h44a6 6 0 0 1 6 6v24l-9 5-9-6-9 6-9-6-9 6-11-6V20a6 6 0 0 1 6-6z"
          fill="var(--card)"
          stroke={strong}
          strokeWidth="1.5"
        />
        <path d="M44 26h22M44 35h30" stroke={soft} strokeWidth="3" strokeLinecap="round" />
      </g>
      <g transform="translate(4 7) rotate(4 60 70)">
        <path
          d="M28 56l11 6 9-6 9 6 9-6 9 6 9-5v25a6 6 0 0 1-6 6H34a6 6 0 0 1-6-6z"
          fill="var(--card)"
          stroke={strong}
          strokeWidth="1.5"
        />
        <path d="M44 73h30M44 81h18" stroke={soft} strokeWidth="3" strokeLinecap="round" />
      </g>
    </>
  );
}

function FileArt({ tone }: { tone: StateMessageTone }) {
  return (
    <>
      <path
        d="M34 12h34l18 18v52a6 6 0 0 1-6 6H34a6 6 0 0 1-6-6V18a6 6 0 0 1 6-6z"
        fill="var(--card)"
        stroke={strong}
        strokeWidth="1.5"
      />
      <path d="M68 12v12a6 6 0 0 0 6 6h12" stroke={strong} strokeWidth="1.5" />
      <path
        d="M38 44h38M38 53h30M38 62h36M38 71h20"
        stroke={soft}
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray={tone === 'error' ? '1 7' : undefined}
      />
      {tone === 'error' && (
        <path
          d="M22 58h70"
          stroke="var(--ui-state-art-error)"
          strokeWidth="1.5"
          strokeLinecap="round"
          opacity="0.7"
        />
      )}
    </>
  );
}

function CardsArt({ tone }: { tone: StateMessageTone }) {
  return (
    <>
      <rect
        x="38"
        y="14"
        width="60"
        height="42"
        rx="7"
        transform="rotate(8 68 35)"
        fill="var(--card)"
        stroke={soft}
        strokeWidth="1.5"
      />
      <rect
        x="30"
        y="20"
        width="60"
        height="42"
        rx="7"
        transform="rotate(-4 60 41)"
        fill="var(--card)"
        stroke={soft}
        strokeWidth="1.5"
      />
      <rect
        x="24"
        y="34"
        width="64"
        height="46"
        rx="7"
        fill="var(--card)"
        stroke={strong}
        strokeWidth="1.5"
      />
      <path d="M36 50h28" stroke={strong} strokeWidth="4" strokeLinecap="round" />
      <path
        d="M36 62h40M36 70h24"
        stroke={soft}
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray={tone === 'error' ? '1 7' : undefined}
      />
    </>
  );
}

function Badge({ tone }: { tone: StateMessageTone }) {
  if (tone === 'info') return null;

  if (tone === 'empty')
    return (
      <>
        <circle cx="104" cy="74" r="15" fill="var(--background)" />
        <circle cx="104" cy="74" r="12" fill="var(--primary)" />
        <path
          d="M104 68.5v11M98.5 74h11"
          stroke="var(--primary-foreground)"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </>
    );

  return (
    <>
      <circle cx="104" cy="74" r="15" fill="var(--background)" />
      <circle
        cx="104"
        cy="74"
        r="12"
        fill="var(--ui-state-art-error-fill)"
        stroke="var(--ui-state-art-error)"
        strokeWidth="1.5"
      />
      <path
        d="M104 67.5v7.5"
        stroke="var(--ui-state-art-error)"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="104" cy="79.5" r="1.3" fill="var(--ui-state-art-error)" />
    </>
  );
}

const arts = { note: NoteArt, file: FileArt, cards: CardsArt };

/** A centred illustration, message and actions for an empty or failed screen. */
export function StateMessage({
  tone,
  art,
  title,
  body,
  fact,
  actions,
  detail,
  notice,
  titleRef,
  placement = 'inline'
}: {
  placement?: 'inline' | 'page';
  tone: StateMessageTone;
  art: StateMessageArt;
  title: string;
  body: ReactNode;
  fact?: string;
  actions?: ReactNode;
  detail?: string;
  /** What became of an action, announced apart from the message it leaves standing. */
  notice?: ReactNode;
  /** Lets the title take the focus, when this replaces what held it. */
  titleRef?: Ref<HTMLHeadingElement>;
}) {
  const id = useId();
  const Art = arts[art];
  const message = (
    <>
      <section
        aria-labelledby={id}
        role={tone === 'error' ? 'alert' : undefined}
        className="ui-state-message"
        data-tone={tone}
      >
        <svg aria-hidden="true" width="136" height="104" viewBox="0 0 136 104" fill="none">
          <Art tone={tone} />
          <Badge tone={tone} />
        </svg>
        <div className="ui-state-message-text">
          <h2 id={id} ref={titleRef} tabIndex={titleRef ? -1 : undefined}>
            {title}
          </h2>
          <p>{body}</p>
        </div>
        {fact && (
          <span className="ui-state-message-fact">
            <SelectedIcon aria-hidden="true" size={12} />
            {fact}
          </span>
        )}
        {actions && <div className="ui-state-message-actions">{actions}</div>}
        {detail && <span className="ui-state-message-detail">{detail}</span>}
      </section>
      {notice}
    </>
  );

  if (placement === 'inline') return message;

  return (
    <div className="ui-state-message-page">
      <div className="ui-state-message-column">{message}</div>
    </div>
  );
}
