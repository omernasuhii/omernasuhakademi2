// FILE: src/components/chat/FloatingChatWidget.tsx
import { useEffect, useMemo, useState } from 'react';
import { MessageCircle, X } from 'lucide-react';
import {
  useLiveUserConversations,
  type LiveConversationItem,
} from '@/lib/services/chat.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { formatNotificationBadgeCount } from '@/lib/utils/notification-listener-guard';
import { ChatConversationList } from './ChatConversationList';
import { ChatMessagePane } from './ChatMessagePane';

export interface FloatingChatWidgetProps {
  userUid: string | null | undefined;
}

export function FloatingChatWidget({ userUid }: FloatingChatWidgetProps) {
  const { t } = useI18nStore();
  const { conversations, totalUnreadCount, isLoading, error } = useLiveUserConversations(userUid);

  const [isOpen, setIsOpen] = useState(false);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [optimisticConversation, setOptimisticConversation] = useState<LiveConversationItem | null>(
    null
  );

  useEffect(() => {
    setIsOpen(false);
    setActiveConversationId(null);
    setOptimisticConversation(null);
  }, [userUid]);

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const activeConversation = useMemo<LiveConversationItem | null>(() => {
    if (!activeConversationId) return null;
    const liveMatch = conversations.find((c) => c.id === activeConversationId);
    if (liveMatch) return liveMatch;
    if (optimisticConversation?.id === activeConversationId) return optimisticConversation;
    return null;
  }, [activeConversationId, conversations, optimisticConversation]);

  if (!userUid) {
    return null;
  }

  const unreadBadgeText = formatNotificationBadgeCount(totalUnreadCount);

  const handleSelectConversation = (
    conversationId: string,
    fallbackMeta?: LiveConversationItem
  ) => {
    if (fallbackMeta) {
      setOptimisticConversation(fallbackMeta);
    }
    setActiveConversationId(conversationId);
  };

  const handleBackToList = () => {
    setActiveConversationId(null);
    setOptimisticConversation(null);
  };

  return (
    <>
      {isOpen && (
        <div
          role="dialog"
          aria-modal={false}
          aria-label={t('chatWidget.panelTitle')}
          className="fixed inset-0 z-[var(--z-drawer,1200)] h-dvh w-full pb-[env(safe-area-inset-bottom,0px)] sm:inset-auto sm:right-[clamp(1rem,2.2vw,1.5rem)] sm:bottom-[calc(8.75rem+env(safe-area-inset-bottom,0px))] lg:bottom-[5.25rem] sm:w-[min(390px,calc(100vw-2rem))] sm:h-[min(560px,calc(100dvh-6.5rem))] sm:pb-0 sm:rounded-[var(--shell-radius-lg,16px)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] shadow-[var(--shadow-glass)] flex flex-col overflow-hidden"
        >
          {activeConversation ? (
            <div className="relative flex-1 min-h-0 flex flex-col">
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label={t('chatWidget.closePanel')}
                className="absolute top-3 right-3 z-10 w-8 h-8 rounded-[var(--radius-sm)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
              >
                <X size={17} aria-hidden={true} />
              </button>
              <ChatMessagePane
                currentUid={userUid}
                conversation={activeConversation}
                isPaneVisible={isOpen}
                onBackToList={handleBackToList}
              />
            </div>
          ) : (
            <>
              <div className="h-14 px-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 shrink-0 bg-[var(--bg-elevated)]">
                <div className="flex items-center gap-2 min-w-0">
                  <MessageCircle size={18} className="text-[var(--accent-primary)] shrink-0" aria-hidden={true} />
                  <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)] truncate">
                    {t('chatWidget.panelTitle')}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  aria-label={t('chatWidget.closePanel')}
                  className="w-8 h-8 rounded-[var(--radius-sm)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer shrink-0"
                >
                  <X size={17} aria-hidden={true} />
                </button>
              </div>
              <ChatConversationList
                currentUid={userUid}
                conversations={conversations}
                isLoadingConversations={isLoading}
                conversationsError={error}
                onSelectConversation={handleSelectConversation}
              />
            </>
          )}
        </div>
      )}

      <button
        type="button"
        data-tour-id="floating-chat-launcher"
        aria-expanded={isOpen}
        aria-label={t('chatWidget.launcherAria')}
        onClick={() => setIsOpen((prev) => !prev)}
        className="fixed right-[clamp(1rem,2.2vw,1.5rem)] bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] lg:bottom-6 z-[var(--z-floating,50)] w-[52px] h-[52px] rounded-full bg-gradient-to-br from-[var(--accent-primary)] to-[var(--accent-secondary)] text-[var(--text-on-danger)] shadow-[var(--shadow-md)] hover:brightness-105 active:scale-95 transition-all flex items-center justify-center cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
      >
        {isOpen ? (
          <X size={22} aria-hidden={true} />
        ) : (
          <MessageCircle size={22} aria-hidden={true} />
        )}

        {unreadBadgeText && !isOpen && (
          <span className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1.5 rounded-full bg-[var(--status-danger)] text-[var(--text-on-danger)] text-[11px] font-bold tabular-nums flex items-center justify-center shadow-[var(--shadow-sm)] ring-2 ring-[var(--bg-canvas)]">
            {unreadBadgeText}
          </span>
        )}
      </button>
    </>
  );
}
