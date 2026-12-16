import { Award, Check } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useAppState } from '../context/AppStateContext';

const CONFETTI_PIECES = [
  { x: -95, y: -70, rotate: -35, color: '#136F78', delay: 0 },
  { x: -60, y: -105, rotate: 22, color: '#14B8A6', delay: 0.03 },
  { x: -18, y: -118, rotate: -14, color: '#F59E0B', delay: 0.05 },
  { x: 24, y: -114, rotate: 38, color: '#0EA5E9', delay: 0.02 },
  { x: 68, y: -96, rotate: -28, color: '#10B981', delay: 0.04 },
  { x: 102, y: -64, rotate: 45, color: '#136F78', delay: 0.06 },
  { x: -82, y: 20, rotate: 18, color: '#F59E0B', delay: 0.05 },
  { x: 86, y: 24, rotate: -24, color: '#14B8A6', delay: 0.03 },
];

export function PointsConfettiModal() {
  const { pointsModal, closePointsModal, pointsBalance } = useAppState();

  return (
    <AnimatePresence>
      {pointsModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="points-reward-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-xs"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.92, y: 10 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="relative w-full max-w-[340px] bg-white rounded-3xl border border-[#E2E8F0] p-6 text-center shadow-2xl overflow-visible"
          >
            <div className="relative flex items-center justify-center mx-auto w-16 h-16 rounded-2xl bg-[#E6F4F1] text-[#136F78] mb-4">
              {CONFETTI_PIECES.map((piece, idx) => (
                <motion.span
                  key={idx}
                  initial={{ opacity: 1, x: 0, y: 0, scale: 0.5, rotate: 0 }}
                  animate={{
                    opacity: [1, 1, 0],
                    x: piece.x,
                    y: piece.y,
                    scale: [0.6, 1.15, 0.9],
                    rotate: piece.rotate,
                  }}
                  transition={{ duration: 0.85, delay: piece.delay, ease: 'easeOut' }}
                  style={{ backgroundColor: piece.color }}
                  className="absolute w-2.5 h-2.5 rounded-xs pointer-events-none"
                />
              ))}
              <Award className="w-8 h-8" />
            </div>

            <p className="text-xs font-semibold text-[#136F78] mb-1">수호 리워드 적립</p>
            <h2
              id="points-reward-title"
              className="text-2xl font-bold text-slate-900 tabular-nums mb-2"
            >
              +{pointsModal.amount}P 적립 완료!
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed mb-5">{pointsModal.reason}</p>

            <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-4 py-3 mb-5 flex items-center justify-between text-sm">
              <span className="text-slate-600">현재 보유 포인트</span>
              <span className="font-bold text-[#136F78] tabular-nums">
                {pointsBalance.toLocaleString()}P
              </span>
            </div>

            <button
              type="button"
              onClick={closePointsModal}
              className="w-full min-h-[46px] rounded-xl bg-[#136F78] hover:bg-[#0F5961] active:scale-[0.98] text-white font-semibold text-sm flex items-center justify-center gap-1.5 transition-all"
            >
              <Check className="w-4 h-4" />
              확인
            </button>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
