import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppState } from '../context/AppStateContext';

const LOADING_MESSAGES = [
  '안전한 동네 데이터를 불러오는 중...',
  '실시간 빗물받이 상태를 확인하고 있습니다...',
  '수호대 연결을 준비하고 있습니다...',
];

export function SplashPage() {
  const navigate = useNavigate();
  const { authReady, authUser } = useAppState();
  const [minDelayDone, setMinDelayDone] = useState(false);
  const [msgIndex, setMsgIndex] = useState(0);

  useEffect(() => {
    const minTimer = window.setTimeout(() => setMinDelayDone(true), 700);
    const msgTimer = window.setInterval(() => {
      setMsgIndex((idx) => (idx + 1) % LOADING_MESSAGES.length);
    }, 550);
    return () => {
      window.clearTimeout(minTimer);
      window.clearInterval(msgTimer);
    };
  }, []);

  useEffect(() => {
    if (!authReady || !minDelayDone) return;
    if (authUser && authUser.emailVerified) {
      navigate('/home', { replace: true });
    } else if (authUser && !authUser.emailVerified) {
      navigate('/login?verify=pending', { replace: true });
    } else {
      navigate('/login', { replace: true });
    }
  }, [authReady, minDelayDone, authUser, navigate]);

  return (
    <div className="min-h-dvh bg-gradient-to-b from-white via-[#F8FAFC] to-[#EEF4F5] flex flex-col items-center justify-center p-6 text-center">
      <motion.div
        initial={{ opacity: 0, scale: 0.85, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 260, damping: 20 }}
        className="flex flex-col items-center"
      >
        <img
          src="/assets/aistudio/image_ba3a5a4b.png"
          alt="수호대 로고"
          className="w-20 h-20 object-contain drop-shadow-[0_12px_24px_rgba(19,111,120,0.22)] mb-5"
        />

        <h1 className="text-3xl font-extrabold tracking-tight text-[#136F78]">수호대</h1>
        <p className="text-sm font-medium text-slate-600 mt-1.5">함께 만드는 안전한 일상</p>
      </motion.div>

      <div className="mt-12 space-y-3">
        <p className="text-xs font-medium text-slate-500 min-h-[18px]">
          {LOADING_MESSAGES[msgIndex]}
        </p>
        <div className="flex items-center justify-center gap-1.5" aria-hidden="true">
          {[0, 1, 2].map((dot) => (
            <motion.span
              key={dot}
              animate={{ y: [0, -5, 0] }}
              transition={{
                duration: 0.7,
                repeat: Infinity,
                delay: dot * 0.14,
                ease: 'easeInOut',
              }}
              className="w-2 h-2 rounded-full bg-[#136F78]"
            />
          ))}
        </div>
      </div>
    </div>
  );
}
