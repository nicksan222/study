import { Practice, Sidebar, WorkspaceCard, WorkspaceSurface } from '@study/ui';
import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { useI18n } from '#client/lib/i18n.tsx';

/** Follows available layout width until the learner explicitly toggles the context panel. */
export function PracticeWorkspace({
  title,
  parent,
  parentMark,
  icon,
  kind,
  actions,
  children
}: {
  title: string;
  parent?: ReactNode;
  parentMark?: ReactNode;
  icon?: ReactNode;
  kind?: ReactNode;
  actions: ReactNode;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const [progressSlot, setProgressSlot] = useState<HTMLSpanElement | null>(null);
  const workspace = useRef<HTMLDivElement>(null);
  const contextPanel = useRef<HTMLElement>(null);
  const contextToggle = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const manuallyToggled = useRef(false);

  useLayoutEffect(() => {
    const container = workspace.current?.parentElement;

    if (!container) return;

    const measure = () => {
      if (manuallyToggled.current) return;

      const nextOpen = container.clientWidth >= 960;

      if (!nextOpen && contextPanel.current?.contains(document.activeElement))
        contextToggle.current?.focus();

      setOpen(nextOpen);
    };

    measure();

    if (typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(measure);

    observer.observe(container);

    return () => observer.disconnect();
  }, []);

  return (
    <WorkspaceCard.Provider
      open={open}
      triggerRef={contextToggle}
      onOpenChange={(nextOpen) => {
        manuallyToggled.current = true;
        setOpen(nextOpen);
      }}
    >
      <WorkspaceSurface.Root ref={workspace} variant="practice">
        <Sidebar.Topbar
          parent={parent ?? t('AppName')}
          parentMark={parentMark}
          icon={icon}
          kind={kind}
          title={title}
        >
          <Practice.TopbarSlot ref={setProgressSlot} />
          <WorkspaceCard.Toggle label={t('PracticeActions')} />
        </Sidebar.Topbar>
        <Practice.TopbarTarget value={progressSlot}>
          <WorkspaceSurface.Body>{children}</WorkspaceSurface.Body>
        </Practice.TopbarTarget>
        <WorkspaceCard.Root ref={contextPanel} aria-label={t('PracticeActions')}>
          {actions}
        </WorkspaceCard.Root>
      </WorkspaceSurface.Root>
    </WorkspaceCard.Provider>
  );
}
