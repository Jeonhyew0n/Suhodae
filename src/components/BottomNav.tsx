import { Home, Map, MessageSquareText, Plus, User } from 'lucide-react';
import { NavLink, useLocation } from 'react-router-dom';

const LEFT_TABS = [
  { to: '/home', label: '홈', icon: Home },
  { to: '/map', label: '지도', icon: Map },
];

const RIGHT_TABS = [
  { to: '/community', label: '커뮤니티', icon: MessageSquareText },
  { to: '/profile', label: '마이', icon: User },
];

export function BottomNav() {
  const location = useLocation();

  if (
    location.pathname === '/' ||
    location.pathname === '/login' ||
    location.pathname === '/register'
  ) {
    return null;
  }

  return (
    <nav
      aria-label="주요 메뉴"
      className="fixed bottom-0 left-0 right-0 z-40 md:bottom-4 md:left-1/2 md:-translate-x-1/2 md:w-full md:max-w-[460px]"
    >
      <div className="bg-white/95 backdrop-blur-md border-t border-[#E2E8F0] md:border md:rounded-2xl md:shadow-[0_10px_30px_rgba(15,23,42,0.08)] pb-safe">
        <div className="grid grid-cols-5 items-center h-16 px-1">
          {LEFT_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = location.pathname.startsWith(tab.to);
            return (
              <NavLink
                key={tab.to}
                to={tab.to}
                className={`flex flex-col items-center justify-center min-h-[44px] gap-1 transition-colors whitespace-nowrap shrink-0 ${
                  active ? 'text-[#136F78] font-semibold' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className="w-[21px] h-[21px]" strokeWidth={active ? 2.4 : 1.9} />
                <span className="text-[11px] leading-none tracking-tight">{tab.label}</span>
              </NavLink>
            );
          })}

          <div className="flex items-center justify-center">
            <NavLink
              to="/report"
              aria-label="빗물받이 제보하기"
              className="group -mt-6 flex flex-col items-center justify-center focus:outline-none"
            >
              <span className="w-13 h-13 rounded-full bg-[#136F78] group-hover:bg-[#0F5961] group-active:scale-95 text-white shadow-[0_6px_18px_rgba(19,111,120,0.34)] border-4 border-white flex items-center justify-center transition-all duration-150">
                <Plus className="w-6 h-6" strokeWidth={2.5} />
              </span>
              <span className="text-[11px] font-semibold text-[#136F78] mt-1 leading-none whitespace-nowrap">
                제보하기
              </span>
            </NavLink>
          </div>

          {RIGHT_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = location.pathname.startsWith(tab.to);
            return (
              <NavLink
                key={tab.to}
                to={tab.to}
                className={`flex flex-col items-center justify-center min-h-[44px] gap-1 transition-colors whitespace-nowrap shrink-0 ${
                  active ? 'text-[#136F78] font-semibold' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className="w-[21px] h-[21px]" strokeWidth={active ? 2.4 : 1.9} />
                <span className="text-[11px] leading-none tracking-tight">{tab.label}</span>
              </NavLink>
            );
          })}
        </div>
      </div>
    </nav>
  );
}
