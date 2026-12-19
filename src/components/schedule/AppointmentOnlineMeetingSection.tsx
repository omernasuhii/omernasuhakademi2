// FILE: src/components/schedule/AppointmentOnlineMeetingSection.tsx
import { Calendar, Copy, ExternalLink, Video } from 'lucide-react';
import { Button } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface AppointmentOnlineMeetingSectionProps {
  isOnline: boolean;
  meetingUrl: string | null;
  viewerRole: 'student' | 'coach';
  canModifyStatus: boolean;
  calendarHtmlLink: string | null;
  onCopyLink: (url: string) => void | Promise<void>;
  onOpenGoogleSyncConfirm: () => void;
}

export function AppointmentOnlineMeetingSection({
  isOnline,
  meetingUrl,
  viewerRole,
  canModifyStatus,
  calendarHtmlLink,
  onCopyLink,
  onOpenGoogleSyncConfirm,
}: AppointmentOnlineMeetingSectionProps) {
  const { t } = useI18nStore();

  if (!isOnline) {
    if (viewerRole !== 'coach' || !canModifyStatus) return null;
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          leftIcon={<Calendar className="h-3.5 w-3.5" />}
          onClick={onOpenGoogleSyncConfirm}
        >
          {t('googleCalendar.syncOnlyCta')}
        </Button>
        {calendarHtmlLink && (
          <a
            href={calendarHtmlLink}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[length:var(--text-xs)] text-[var(--accent-primary)] underline inline-flex items-center gap-1"
          >
            <ExternalLink className="h-3 w-3" />
            <span>{t('googleCalendar.openInGoogleCalendar')}</span>
          </a>
        )}
      </div>
    );
  }

  return (
    <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] p-[var(--space-4)] space-y-2.5">
      <h3 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] flex items-center gap-2">
        <Video className="h-4 w-4 text-[var(--accent-primary)]" />
        <span>{t('appointments.onlineMeetingTitle')}</span>
      </h3>

      {meetingUrl ? (
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={meetingUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-[var(--radius-md)] bg-[var(--accent-primary)] text-[var(--text-inverse)] text-[length:var(--text-xs)] font-medium hover:opacity-90"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>{t('appointments.joinMeetingCta')}</span>
          </a>
          <Button
            variant="outline"
            size="sm"
            leftIcon={<Copy className="h-3.5 w-3.5" />}
            onClick={() => void onCopyLink(meetingUrl)}
          >
            {t('appointments.copyMeetingLink')}
          </Button>
        </div>
      ) : (
        <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
          {t('appointments.noMeetingUrlYet')}
        </p>
      )}

      {viewerRole === 'coach' && canModifyStatus && (
        <div className="pt-1 flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            leftIcon={<Calendar className="h-3.5 w-3.5" />}
            onClick={onOpenGoogleSyncConfirm}
          >
            {t('googleCalendar.syncAndMeetCta')}
          </Button>
          {calendarHtmlLink && (
            <a
              href={calendarHtmlLink}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[length:var(--text-xs)] text-[var(--accent-primary)] underline inline-flex items-center gap-1"
            >
              <ExternalLink className="h-3 w-3" />
              <span>{t('googleCalendar.openInGoogleCalendar')}</span>
            </a>
          )}
        </div>
      )}
    </section>
  );
}
