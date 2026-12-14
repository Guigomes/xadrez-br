'use client';

import { Link, usePathname } from '@/i18n/navigation';
import { cn } from '@/lib/utils/cn';
import { useUnreadChatCount } from '@/lib/hooks/use-chat';
import { useMyStaffInvites } from '@/lib/hooks/use-staff';
import { useProfile } from '@/lib/hooks/use-auth';
import { hasAccountInterest, playerAreaLinks } from '@/lib/account-interests';

/** No celular, as mesmas seções ficam no menu do cabeçalho. */
export function PlayerAreaTabs() {
  const pathname = usePathname();
  const { data: profile } = useProfile();
  const { data: unread = 0 } = useUnreadChatCount(true);
  const { data: inviteList } = useMyStaffInvites(hasAccountInterest(profile, 'arbiter'));
  const tabs = playerAreaLinks(pathname, profile, unread, inviteList?.length ?? 0);
  return (
    <nav aria-label="Sua área" className="mb-6 hidden overflow-x-auto border-b border-gray-200 sm:flex dark:border-gray-800">
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={tab.active ? 'page' : undefined}
          className={cn(
            'flex min-h-11 shrink-0 items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors',
            tab.active
              ? 'border-brand-600 text-brand-600 dark:border-brand-400 dark:text-brand-400'
              : 'border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200',
          )}
        >
          {tab.label}
          {!!tab.badge && (
            <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-[11px] font-bold leading-5 text-white">
              {tab.badge > 99 ? '99+' : tab.badge}
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}
