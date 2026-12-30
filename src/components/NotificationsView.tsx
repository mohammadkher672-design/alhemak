import { Bell, CheckCheck, Megaphone, MessageCircle, ShieldCheck } from 'lucide-react';
import type { AppNotification, UserProfile } from '../types';
import { formatRelativeTimeAr, getVisibleNotifications } from '../utils/logic';

interface NotificationsViewProps {
  currentUser: UserProfile;
  notifications: AppNotification[];
  onMarkAllRead: (ids: string[]) => void;
}

export function NotificationsView({
  currentUser,
  notifications,
  onMarkAllRead,
}: NotificationsViewProps) {
  const visible = getVisibleNotifications(notifications, currentUser);
  const unreadIds = visible.filter((n) => !n.readBy.includes(currentUser.id)).map((n) => n.id);

  const iconFor = (type: AppNotification['type']) => {
    switch (type) {
      case 'broadcast':
        return <Megaphone className="w-5 h-5 text-[#6D28D9] dark:text-violet-300" />;
      case 'comment':
        return <MessageCircle className="w-5 h-5 text-[#F59E0B]" />;
      case 'verification':
        return <ShieldCheck className="w-5 h-5 text-[#10B981]" />;
      default:
        return <Bell className="w-5 h-5 text-slate-500" />;
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-slate-100">
            الإشعارات
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            التعليقات الجديدة، الإعلانات العامة، وحالة الحساب
          </p>
        </div>

        {unreadIds.length > 0 && (
          <button
            type="button"
            onClick={() => onMarkAllRead(unreadIds)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white dark:bg-[#181B25] border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs font-bold text-[#6D28D9] dark:text-violet-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
          >
            <CheckCheck className="w-4 h-4" />
            <span>تحديد الكل كمقروء</span>
          </button>
        )}
      </div>

      {visible.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#181B25] border border-slate-200/70 dark:border-slate-800 p-10 text-center">
          <p className="text-base font-bold text-slate-800 dark:text-slate-200">
            لا توجد إشعارات حالياً
          </p>
        </div>
      ) : (
        <div className="rounded-2xl bg-white dark:bg-[#181B25] border border-slate-200/70 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
          {visible.map((item) => {
            const isUnread = !item.readBy.includes(currentUser.id);
            return (
              <div
                key={item.id}
                className={`p-4 sm:p-5 flex items-start gap-3.5 transition-colors ${
                  isUnread ? 'bg-[#6D28D9]/[0.03] dark:bg-[#6D28D9]/10' : ''
                }`}
              >
                <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                  {iconFor(item.type)}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="text-sm sm:text-[15px] font-bold text-slate-900 dark:text-slate-100">
                      {item.title}
                    </h2>
                    <span className="text-xs text-slate-400 tabular-nums shrink-0">
                      {formatRelativeTimeAr(item.createdAt)}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {item.body}
                  </p>
                  {item.type === 'broadcast' && (item.targetYear || item.targetSpecialty) && (
                    <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                      موجه إلى: {item.targetYear || 'كل السنوات'} · {item.targetSpecialty || 'كل الاختصاصات'}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
