import {
  Dialog,
  DialogHeading,
  DialogPopup,
  Practice,
  Sidebar,
  WorkspaceCard,
  WorkspaceSurface
} from '@study/ui';
import { useRef, useState } from 'react';
import type { ReactNode } from 'react';

import {
  contextSheetWidth,
  sidePanelWidth,
  useContainerWidth
} from '#client/lib/container-width.ts';
import { useI18n } from '#client/lib/i18n.tsx';

/** Follows available layout width until the learner explicitly toggles the context panel; phones present it as a sheet. */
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
  const contextPanel = useRef<HTMLElement>(null);
  const contextToggle = useRef<HTMLButtonElement>(null);
  const [chosen, setChosen] = useState<boolean>();
  const { workspace, width } = useContainerWidth({
    panel: contextPanel,
    toggle: contextToggle,
    keepsFocus: () => chosen !== undefined
  });
  const sheet = width > 0 && width < contextSheetWidth;
  const open = chosen ?? width >= sidePanelWidth;
  const setOpen = (nextOpen: boolean) => setChosen(nextOpen);

  return (
    <WorkspaceCard.Provider open={open} triggerRef={contextToggle} onOpenChange={setOpen}>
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
        {!sheet && (
          <WorkspaceCard.Root ref={contextPanel} aria-label={t('PracticeActions')}>
            {actions}
          </WorkspaceCard.Root>
        )}
      </WorkspaceSurface.Root>
      {sheet && (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogPopup
            variant="practice-details"
            closeLabel={t('Close')}
            finalFocus={contextToggle}
          >
            <DialogHeading title={t('PracticeDetails')} density="details" />
            <WorkspaceCard.Root
              ref={contextPanel}
              aria-label={t('PracticeActions')}
              onClick={(event) => {
                // An action dismisses the sheet so its result shows, except one that opens its own
                // dialog: that dialog is rendered inside the sheet, and clicks in it bubble here
                // through its portal.
                const action = (event.target as Element).closest('button, a');

                if (
                  action &&
                  event.currentTarget.contains(action) &&
                  !action.hasAttribute('aria-haspopup')
                )
                  setOpen(false);
              }}
            >
              {actions}
            </WorkspaceCard.Root>
          </DialogPopup>
        </Dialog>
      )}
    </WorkspaceCard.Provider>
  );
}
