import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  ArrowRight,
  CheckCircle2,
  Copy,
  Lock,
  Mail,
  RefreshCw,
  User as UserIcon,
} from 'lucide-react';
import { motion } from 'motion/react';
import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import firebaseConfig from '../../firebase-applet-config.json';
import { useAppState } from '../context/AppStateContext';
import { auth } from '../lib/firebase';

type AuthView = 'login' | 'register' | 'verify';

const FIREBASE_AUTH_PROVIDERS_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/providers`;

function mapFirebaseAuthError(code: string): { message: string; needsProviderSetup?: boolean } {
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return { message: '이메일 또는 비밀번호가 올바르지 않습니다.' };
    case 'auth/email-already-in-use':
      return { message: '이미 가입된 이메일 주소입니다.' };
    case 'auth/weak-password':
      return { message: '비밀번호는 6자 이상이어야 합니다.' };
    case 'auth/invalid-email':
      return { message: '올바른 이메일 형식을 입력해 주세요.' };
    case 'auth/too-many-requests':
      return { message: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' };
    case 'auth/popup-closed-by-user':
      return { message: 'Google 로그인 창이 닫혔습니다.' };
    case 'auth/unauthorized-domain':
      return {
        message: `현재 도메인(${window.location.hostname})이 Firebase Authentication 승인된 도메인에 등록되어 있지 않습니다.`,
        needsProviderSetup: true,
      };
    case 'auth/operation-not-allowed':
    case 'auth/admin-restricted-operation':
    case 'auth/configuration-not-found':
      return {
        message:
          'Firebase 프로젝트에서 "이메일/비밀번호" 로그인 방식이 아직 활성화되지 않았습니다. 아래 안내에 따라 Firebase Console에서 활성화하거나 Google 계정으로 바로 가입해 주세요.',
        needsProviderSetup: true,
      };
    case 'auth/network-request-failed':
      return { message: '네트워크 연결이 불안정합니다. 인터넷 연결을 확인한 후 다시 시도해 주세요.' };
    default:
      return {
        message: `인증 처리 중 문제가 발생했습니다.${code ? ` (${code})` : ''}`,
      };
  }
}

export function AuthPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { authUser, authReady, showToast } = useAppState();

  const initialView: AuthView =
    searchParams.get('verify') === 'pending'
      ? 'verify'
      : location.pathname === '/register'
        ? 'register'
        : 'login';

  const [view, setView] = useState<AuthView>(initialView);
  const [nickname, setNickname] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [needsProviderSetup, setNeedsProviderSetup] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (authReady && authUser) {
      if (authUser.emailVerified) {
        navigate('/home', { replace: true });
      } else {
        setView('verify');
      }
    }
  }, [authReady, authUser, navigate]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = window.setTimeout(() => setResendCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(t);
  }, [resendCooldown]);

  const applyAuthError = (err: unknown) => {
    const code = (err as { code?: string })?.code || '';
    const mapped = mapFirebaseAuthError(code);
    setErrorMsg(mapped.message);
    setNeedsProviderSetup(Boolean(mapped.needsProviderSetup));
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setNeedsProviderSetup(false);
    setSubmitting(true);
    try {
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      if (!cred.user.emailVerified) {
        setView('verify');
        showToast('이메일 인증을 완료한 후 로그인해 주세요.', 'warning');
      } else {
        showToast('수호대에 오신 것을 환영합니다!', 'success');
        navigate('/home', { replace: true });
      }
    } catch (err: unknown) {
      applyAuthError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setNeedsProviderSetup(false);
    if (nickname.trim().length < 2) {
      setErrorMsg('닉네임은 2자 이상 입력해 주세요.');
      return;
    }
    if (password.length < 6) {
      setErrorMsg('비밀번호는 6자 이상 입력해 주세요.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('비밀번호 확인이 일치하지 않습니다.');
      return;
    }

    setSubmitting(true);
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      await updateProfile(cred.user, { displayName: nickname.trim() });
      try {
        await sendEmailVerification(cred.user);
        setResendCooldown(60);
        showToast('인증 메일을 발송했습니다. 메일함을 확인해 주세요.', 'success');
      } catch (verifyErr: unknown) {
        const vCode = (verifyErr as { code?: string })?.code || '';
        setErrorMsg(
          `계정은 생성되었으나 인증 메일 발송 중 오류가 발생했습니다.${vCode ? ` (${vCode})` : ''} 아래 "인증 메일 다시 보내기"를 눌러주세요.`,
        );
      }
      setView('verify');
    } catch (err: unknown) {
      applyAuthError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleLogin = async () => {
    setErrorMsg('');
    setNeedsProviderSetup(false);
    setSubmitting(true);
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
      showToast('Google 계정으로 로그인되었습니다.', 'success');
      navigate('/home', { replace: true });
    } catch (err: unknown) {
      applyAuthError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasswordReset = async () => {
    setErrorMsg('');
    setNeedsProviderSetup(false);
    if (!email.trim()) {
      setErrorMsg('비밀번호를 재설정할 이메일 주소를 먼저 입력해 주세요.');
      return;
    }
    try {
      await sendPasswordResetEmail(auth, email.trim());
      showToast('비밀번호 재설정 메일을 발송했습니다.', 'success');
    } catch (err: unknown) {
      applyAuthError(err);
    }
  };

  const handleCheckVerified = async () => {
    if (!auth.currentUser) return;
    setSubmitting(true);
    try {
      await auth.currentUser.reload();
      if (auth.currentUser.emailVerified) {
        await auth.currentUser.getIdToken(true);
        showToast('이메일 인증이 확인되었습니다!', 'success');
        navigate('/home', { replace: true });
      } else {
        setErrorMsg('아직 이메일 인증이 완료되지 않았습니다. 받은편지함의 링크를 클릭해 주세요.');
      }
    } catch {
      setErrorMsg('인증 상태를 확인하지 못했습니다.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    if (!auth.currentUser || resendCooldown > 0) return;
    try {
      await sendEmailVerification(auth.currentUser);
      setResendCooldown(60);
      setErrorMsg('');
      showToast('인증 메일을 다시 발송했습니다.', 'success');
    } catch (err: unknown) {
      applyAuthError(err);
    }
  };

  const handleCopyConsoleUrl = async () => {
    try {
      await navigator.clipboard.writeText(FIREBASE_AUTH_PROVIDERS_URL);
      showToast('Firebase Console 주소가 복사되었습니다.', 'success');
    } catch {
      showToast('주소를 직접 선택하여 복사해 주세요.', 'info');
    }
  };

  return (
    <div className="min-h-dvh bg-[#F8FAFC] flex flex-col items-center justify-center p-4 py-10">
      <div className="w-full max-w-[360px] space-y-6">
        {/* 브랜드 로고 헤더 */}
        <div className="flex flex-col items-center text-center">
          <div className="flex items-center gap-2.5">
            <img
              src="/assets/aistudio/image_ba3a5a4b.png"
              alt="수호대 로고"
              className="w-11 h-11 object-contain drop-shadow-sm"
            />
            <span className="text-3xl font-extrabold tracking-tight text-[#136F78]">수호대</span>
          </div>
          <p className="text-xs font-medium text-slate-500 mt-1.5">함께 만드는 안전한 일상</p>
        </div>

        {/* 메인 카드 */}
        <motion.div
          key={view}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18 }}
          className="bg-white rounded-3xl border border-[#E2E8F0] p-6 shadow-sm space-y-5"
        >
          {view === 'login' && (
            <>
              <div className="text-center">
                <h1 className="text-lg font-bold text-slate-900">이메일 로그인</h1>
                <p className="text-xs text-slate-500 mt-1">수호대 서비스에 로그인해 주세요.</p>
              </div>

              {errorMsg && (
                <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700 leading-relaxed space-y-2">
                  <p>{errorMsg}</p>
                  {needsProviderSetup && (
                    <div className="pt-1.5 border-t border-red-200/70 space-y-1.5 text-[11px] text-slate-700">
                      <p className="font-semibold text-slate-900">
                        Firebase Console 활성화 방법:
                      </p>
                      <p>1. Authentication &rarr; Sign-in method 이동</p>
                      <p>2. &lsquo;이메일/비밀번호&rsquo; 공급자 사용 설정 후 저장</p>
                      <div className="flex items-center gap-1.5 pt-0.5">
                        <code className="flex-1 truncate rounded bg-white px-2 py-1 text-[10px] border border-red-200 text-slate-700">
                          {FIREBASE_AUTH_PROVIDERS_URL}
                        </code>
                        <button
                          type="button"
                          onClick={handleCopyConsoleUrl}
                          className="px-2 py-1 rounded bg-white border border-red-200 text-slate-800 font-semibold inline-flex items-center gap-1 shrink-0"
                        >
                          <Copy className="w-3 h-3" />
                          복사
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <form onSubmit={handleEmailLogin} className="space-y-3.5">
                <div className="space-y-1.5">
                  <label htmlFor="login-email" className="block text-xs font-semibold text-slate-700">
                    이메일 주소
                  </label>
                  <div className="flex items-center gap-2 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 min-h-[46px] focus-within:border-[#136F78] focus-within:bg-white">
                    <Mail className="w-4 h-4 text-slate-400 shrink-0" />
                    <input
                      id="login-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="example@soohodae.kr"
                      className="w-full bg-transparent text-sm text-slate-900 focus:outline-none placeholder:text-slate-400"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="login-password"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      비밀번호
                    </label>
                    <button
                      type="button"
                      onClick={handlePasswordReset}
                      className="text-xs font-semibold text-[#136F78] hover:underline"
                    >
                      비밀번호 찾기
                    </button>
                  </div>
                  <div className="flex items-center gap-2 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 min-h-[46px] focus-within:border-[#136F78] focus-within:bg-white">
                    <Lock className="w-4 h-4 text-slate-400 shrink-0" />
                    <input
                      id="login-password"
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="비밀번호 입력"
                      className="w-full bg-transparent text-sm text-slate-900 focus:outline-none placeholder:text-slate-400"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[48px] rounded-2xl bg-[#136F78] hover:bg-[#0F5961] disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <span>{submitting ? '로그인 중...' : '이메일 로그인'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>

              <div className="relative flex items-center justify-center py-1">
                <span className="border-t border-slate-200 w-full" />
                <span className="bg-white px-3 text-[11px] text-slate-400 whitespace-nowrap">
                  간편 로그인
                </span>
                <span className="border-t border-slate-200 w-full" />
              </div>

              <button
                type="button"
                disabled={submitting}
                onClick={handleGoogleLogin}
                className="w-full min-h-[48px] rounded-2xl bg-white border border-[#E2E8F0] hover:bg-slate-50 text-slate-800 text-sm font-semibold flex items-center justify-center gap-2.5 transition-colors"
              >
                <svg className="w-4.5 h-4.5" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                <span>Google 계정으로 로그인</span>
              </button>
            </>
          )}

          {view === 'register' && (
            <>
              <div className="text-center">
                <h1 className="text-lg font-bold text-slate-900">회원가입</h1>
                <p className="text-xs text-slate-500 mt-1">우리 동네 안전 지킴이 수호대에 참여하세요.</p>
              </div>

              {errorMsg && (
                <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700 leading-relaxed space-y-2">
                  <p>{errorMsg}</p>
                  {needsProviderSetup && (
                    <div className="pt-1.5 border-t border-red-200/70 space-y-1.5 text-[11px] text-slate-700">
                      <p className="font-semibold text-slate-900">
                        이메일 회원가입 활성화 방법:
                      </p>
                      <p>1. Firebase Console &rarr; Authentication &rarr; Sign-in method 이동</p>
                      <p>2. &lsquo;이메일/비밀번호&rsquo; 선택 후 &lsquo;사용 설정&rsquo; 켜고 저장</p>
                      <div className="flex items-center gap-1.5 pt-0.5">
                        <code className="flex-1 truncate rounded bg-white px-2 py-1 text-[10px] border border-red-200 text-slate-700">
                          {FIREBASE_AUTH_PROVIDERS_URL}
                        </code>
                        <button
                          type="button"
                          onClick={handleCopyConsoleUrl}
                          className="px-2 py-1 rounded bg-white border border-red-200 text-slate-800 font-semibold inline-flex items-center gap-1 shrink-0"
                        >
                          <Copy className="w-3 h-3" />
                          복사
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <form onSubmit={handleRegister} className="space-y-3">
                <div className="space-y-1">
                  <label htmlFor="reg-name" className="block text-xs font-semibold text-slate-700">
                    닉네임
                  </label>
                  <div className="flex items-center gap-2 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 min-h-[44px] focus-within:border-[#136F78] focus-within:bg-white">
                    <UserIcon className="w-4 h-4 text-slate-400 shrink-0" />
                    <input
                      id="reg-name"
                      type="text"
                      required
                      maxLength={20}
                      value={nickname}
                      onChange={(e) => setNickname(e.target.value)}
                      placeholder="수호대 닉네임"
                      className="w-full bg-transparent text-sm text-slate-900 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor="reg-email" className="block text-xs font-semibold text-slate-700">
                    이메일 주소
                  </label>
                  <div className="flex items-center gap-2 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 min-h-[44px] focus-within:border-[#136F78] focus-within:bg-white">
                    <Mail className="w-4 h-4 text-slate-400 shrink-0" />
                    <input
                      id="reg-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="example@soohodae.kr"
                      className="w-full bg-transparent text-sm text-slate-900 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor="reg-pw" className="block text-xs font-semibold text-slate-700">
                    비밀번호 (6자 이상)
                  </label>
                  <div className="flex items-center gap-2 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 min-h-[44px] focus-within:border-[#136F78] focus-within:bg-white">
                    <Lock className="w-4 h-4 text-slate-400 shrink-0" />
                    <input
                      id="reg-pw"
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="6자 이상 입력"
                      className="w-full bg-transparent text-sm text-slate-900 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor="reg-pw2" className="block text-xs font-semibold text-slate-700">
                    비밀번호 확인
                  </label>
                  <div className="flex items-center gap-2 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 min-h-[44px] focus-within:border-[#136F78] focus-within:bg-white">
                    <Lock className="w-4 h-4 text-slate-400 shrink-0" />
                    <input
                      id="reg-pw2"
                      type="password"
                      required
                      minLength={6}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="비밀번호 재입력"
                      className="w-full bg-transparent text-sm text-slate-900 focus:outline-none"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[48px] rounded-2xl bg-[#136F78] hover:bg-[#0F5961] disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors mt-2"
                >
                  <span>{submitting ? '가입 처리 중...' : '인증 메일 받고 회원가입'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>

              <div className="relative flex items-center justify-center py-1">
                <span className="border-t border-slate-200 w-full" />
                <span className="bg-white px-3 text-[11px] text-slate-400 whitespace-nowrap">
                  간편 시작
                </span>
                <span className="border-t border-slate-200 w-full" />
              </div>

              <button
                type="button"
                disabled={submitting}
                onClick={handleGoogleLogin}
                className="w-full min-h-[46px] rounded-2xl bg-white border border-[#E2E8F0] hover:bg-slate-50 text-slate-800 text-sm font-semibold flex items-center justify-center gap-2.5 transition-colors"
              >
                <svg className="w-4.5 h-4.5" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                <span>Google 계정으로 바로 시작하기</span>
              </button>
            </>
          )}

          {view === 'verify' && (
            <div className="text-center space-y-4 py-2">
              <motion.div
                animate={{ y: [0, -6, 0] }}
                transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
                className="w-14 h-14 rounded-2xl bg-[#E6F4F1] text-[#136F78] flex items-center justify-center mx-auto"
              >
                <Mail className="w-7 h-7" />
              </motion.div>

              <div>
                <h1 className="text-lg font-bold text-slate-900">이메일 인증 대기 중</h1>
                <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                  <strong className="text-slate-900">{authUser?.email || email}</strong> 주소로
                  인증 링크를 보냈습니다. 메일함의 링크를 누른 뒤 아래 확인 버튼을 눌러주세요.
                </p>
              </div>

              {errorMsg && (
                <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                  {errorMsg}
                </div>
              )}

              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleCheckVerified}
                  className="w-full min-h-[46px] rounded-2xl bg-[#136F78] hover:bg-[#0F5961] text-white text-sm font-semibold flex items-center justify-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>인증 상태 완료 확인</span>
                </button>

                <button
                  type="button"
                  disabled={resendCooldown > 0}
                  onClick={handleResendVerification}
                  className="w-full min-h-[44px] rounded-2xl border border-[#E2E8F0] hover:bg-slate-50 disabled:opacity-60 text-xs font-semibold text-slate-700 flex items-center justify-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>
                    {resendCooldown > 0
                      ? `메일 다시 보내기 (${resendCooldown}초)`
                      : '인증 메일 다시 보내기'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    await signOut(auth);
                    setView('login');
                  }}
                  className="text-xs text-slate-500 hover:underline pt-1"
                >
                  다른 계정으로 로그인하기
                </button>
              </div>
            </div>
          )}
        </motion.div>

        {/* 하단 전환 링크 */}
        {view !== 'verify' && (
          <p className="text-center text-xs text-slate-500">
            {view === 'login' ? (
              <>
                아직 회원이 아니신가요?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setView('register');
                  }}
                  className="font-bold text-[#136F78] hover:underline"
                >
                  회원가입
                </button>
              </>
            ) : (
              <>
                이미 계정이 있으신가요?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setView('login');
                  }}
                  className="font-bold text-[#136F78] hover:underline"
                >
                  로그인하기
                </button>
              </>
            )}
          </p>
        )}
      </div>
    </div>
  );
}
