import { ChecklistIcon, FlashcardsIcon, HistoryIcon, PageIcon } from '@study/icons';
import type { MaterialId, ProjectId } from '@study/server/api';
import {
  ContextMenu,
  ContextMenuItem,
  ContextMenuPopup,
  ContextMenuSeparator,
  ContextMenuSubmenu,
  ContextMenuSubmenuPopup,
  ContextMenuSubmenuTrigger,
  ContextMenuTrigger,
  Practice
} from '@study/ui';
import type { FlashcardRating } from '@study/ui';
import { Link, useRouter } from '@tanstack/react-router';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { appUrl, deferContextMenu } from '#client/lib/context-menu.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { projectSearch } from '#client/lib/navigation/search-project.ts';

import { CopySubmenu } from '../note-workspace/copy-submenu';
import { AttemptsDialog } from './history-dialog';

/** The card on screen, published by the review so the page menu can act on it. */
type CardActions = {
  revealed: boolean;
  pending: boolean;
  reveal: () => void;
  rate: (value: FlashcardRating) => void;
};

const CurrentCard = createContext<((actions: CardActions | undefined) => void) | null>(null);

const ratings = [
  ['again', 'RateAgain'],
  ['hard', 'RateHard'],
  ['good', 'RateGood'],
  ['easy', 'RateEasy']
] as const;

/** Offers the card on screen to the surrounding menu while it is shown. */
export function useCurrentCardActions(actions: CardActions | undefined) {
  const publish = useContext(CurrentCard);

  useEffect(() => {
    if (!publish) return;

    publish(actions);

    return () => publish(undefined);
  });
}

/**
 * The practice surface's menu: the shown flashcard's reveal and rating, then the material's own
 * destinations. It never shows quiz answers, so right-clicking a question reveals nothing.
 */
export function MaterialContextMenu({
  id,
  kind,
  title,
  project,
  children
}: {
  id: MaterialId;
  kind: 'quiz' | 'flashcards';
  title: string;
  project?: ProjectId;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const current = useRef<CardActions | undefined>(undefined);
  const publish = useCallback((actions: CardActions | undefined) => {
    current.current = actions;
  }, []);
  const [card, setCard] = useState<CardActions>();
  const [history, setHistory] = useState(false);
  const search = projectSearch(project);
  const params = { materialId: String(id) };
  const destination = kind === 'flashcards' ? '/flashcards/$materialId' : '/practice/$materialId';

  return (
    <CurrentCard value={publish}>
      <ContextMenu
        onOpenChange={(open) => {
          if (open) setCard(current.current);
        }}
      >
        <ContextMenuTrigger render={<Practice.Content />} onContextMenu={deferContextMenu}>
          {children}
        </ContextMenuTrigger>
        <ContextMenuPopup>
          {card && !card.revealed && (
            <ContextMenuItem disabled={card.pending} onClick={card.reveal}>
              <FlashcardsIcon aria-hidden="true" />
              {t('ShowAnswer')}
            </ContextMenuItem>
          )}
          {card?.revealed && (
            <ContextMenuSubmenu>
              <ContextMenuSubmenuTrigger disabled={card.pending}>
                <ChecklistIcon aria-hidden="true" />
                {t('PracticeRateCard')}
              </ContextMenuSubmenuTrigger>
              <ContextMenuSubmenuPopup>
                {ratings.map(([value, label]) => (
                  <ContextMenuItem key={value} onClick={() => card.rate(value)}>
                    {t(label)}
                  </ContextMenuItem>
                ))}
              </ContextMenuSubmenuPopup>
            </ContextMenuSubmenu>
          )}
          {card && <ContextMenuSeparator />}
          <ContextMenuItem
            render={<Link to="/materials/$materialId" params={params} search={search} />}
          >
            <PageIcon aria-hidden="true" />
            {t('PracticeViewMaterial')}
          </ContextMenuItem>
          {kind === 'quiz' && (
            <ContextMenuItem onClick={() => setHistory(true)}>
              <HistoryIcon aria-hidden="true" />
              {t('PracticeAttempts')}
            </ContextMenuItem>
          )}
          <CopySubmenu
            choices={[
              {
                label: 'CopyLink',
                value: appUrl(router.buildLocation({ to: destination, params, search }).href)
              },
              { label: 'CopyTitle', value: title }
            ]}
          />
        </ContextMenuPopup>
      </ContextMenu>
      {history && <AttemptsDialog id={id} open onOpenChange={setHistory} />}
    </CurrentCard>
  );
}
