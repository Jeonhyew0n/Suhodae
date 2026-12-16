import {
  AlertTriangle,
  Award,
  Bell,
  CheckCheck,
  ChevronLeft,
  Droplets,
  MessageSquareText,
  Users,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAppState } from '../context/AppStateContext';
import { AppNotification } from '../types/suhodae';

function NotificationIcon({ type }: { type: AppNotification['type'] }) {
  switch (type) {
    case '침수 위험':
      return <AlertTriangle className="w-4.5 h-4.5 text-red-600" />;
    case '빗물받이 제보':
      return <Droplets className="w-4.5 h-4.5 text-[#136F78]" />;
    case '청소팀 모집':
      return <Users className="w-4.5 h-4.5 text-sky-700" />;
    case '청소 인증':
    case '포인트':
      return <Award className="w-4.5 h-4.5 text-emerald-700" />;
    default:
      return <MessageSquareText className="w-4.5 h-4.5 text-slate-600" />;
  }
}

export function NotificationsPage() {
  const navigate = useNavigate();
  const {
    notifications,
    unreadNotificationCount,
    markNotificationRead,
    markAllNotificationsAsRead,
  } = useAppState();

  const handleNotificationClick = async (item: AppNotification) => {
    if (!item.isRead) {
      await markNotificationRead(item.notificationId);
    }
    if (item.targetPath) {
      navigate(item.targetPath);
    }
  };

  return (
    <div className="min-h-dvh bg-[#F8FAFC] pb-28">
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-[#E2E8F0]">
        <div className="max-w-lg mx-auto md:max-w-3xl px-4 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigate(-1)}
              aria-label="뒤로 가기"
              className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-700"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <h1 className="text-base font-bold text-slate-900">알림 센터</h1>
          </div>

          <button
            type="button"
            disabled={unreadNotificationCount === 0}
            onClick={() => void markAllNotificationsAsRead()}
            className="min-h-[36px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            전체 읽음
          </button>
        </div>
      </header>

      <main className="max-w-lg mx-auto md:max-w-3xl px-4 pt-4 space-y-2.5">
        {notifications.length === 0 ? (
          <div className="rounded-3xl bg-white border border-[#E2E8F0] p-10 text-center space-y-2">
            <Bell className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-700">새로운 알림이 없습니다</p>
            <p className="text-xs text-slate-500">
              빗물받이 제보, 청소팀 모집, 포인트 적립 소식이 실시간으로 도착합니다.
            </p>
          </div>
        ) : (
          notifications.map((item) => (
            <button
              key={item.notificationId}
              type="button"
              onClick={() => void handleNotificationClick(item)}
              className={`w-full text-left rounded-2xl border p-4 flex items-start gap-3 transition-colors ${
                item.isRead
                  ? 'bg-white border-[#E2E8F0] opacity-80'
                  : 'bg-[#E6F4F1]/45 border-[#136F78]/30'
              }`}
            >
              <span className="w-10 h-10 rounded-xl bg-white border border-[#E2E8F0] flex items-center justify-center shrink-0">
                <NotificationIcon type={item.type} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#136F78]">{item.type}</span>
                  <span className="text-slate-400 tabular-nums">{item.createdAt}</span>
                </div>
                <p className="text-sm font-bold text-slate-900 mt-0.5">{item.title}</p>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">{item.content}</p>
              </div>
            </button>
          ))
        )}
      </main>
    </div>
  );
}
