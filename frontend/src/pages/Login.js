import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { Shield, Lock, Mail, ArrowRight, Eye, EyeOff } from 'lucide-react';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { PARTY_HERO, BRAND } from '../config/partyMedia';
import PortraitImg from '../components/PortraitImg';
import LoginDemoFilm from '../components/login/LoginDemoFilm';

/* ──────────────────────────────────────────────────────────────────────────
   Login: the "how it works" film plays on the page itself (left, muted by
   default, full-screen control), and the sign-in form sits on the right.
   Jana Sena colours — party red and white, red-white portrait ring.
   ────────────────────────────────────────────────────────────────────────── */

const RING = 'linear-gradient(180deg, #E11D2A 0 50%, #FFFFFF 50% 100%)';

const Login = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const emailRef = useRef(null);
  const { login } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const userData = await login(email, password);
      if (userData?.role === 'dial100') {
        navigate('/dial-100-incident-reporting');
      } else {
        navigate('/state-map'); // state map landing
      }
    } catch (err) {
      // toast handled inside AuthContext
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full flex flex-col lg:flex-row bg-[#1a0306]">
      {/* ───────── LEFT: the film ───────── */}
      <section className="relative w-full aspect-video lg:aspect-auto lg:flex-1 lg:h-screen">
        <LoginDemoFilm onSignIn={() => emailRef.current?.focus()} />
      </section>

      {/* ───────── RIGHT: sign in ───────── */}
      <section className="relative w-full lg:w-[460px] xl:w-[500px] lg:h-screen bg-white flex flex-col justify-center px-6 sm:px-10 py-10 overflow-y-auto">
        {/* identity */}
        <div className="flex items-center gap-4">
          <div className="h-16 w-16 rounded-full p-[3px] shrink-0" style={{ background: RING }}>
            <div className="h-full w-full rounded-full overflow-hidden">
              <PortraitImg src={PARTY_HERO.src} alt={PARTY_HERO.alt} className="h-full w-full object-cover" />
            </div>
          </div>
          <div className="min-w-0">
            <h1 className="text-xl font-heading font-extrabold tracking-wide uppercase text-red-900 leading-tight">
              {BRAND.appName}
            </h1>
            <p className="text-[11px] text-red-800/70 font-semibold tracking-[0.22em] uppercase mt-0.5">
              {BRAND.leaderName} · {BRAND.leaderRole}
            </p>
          </div>
        </div>

        <div className="mt-8 flex items-center gap-3 pb-4 border-b border-red-100">
          <div className="p-2.5 rounded-xl bg-gradient-to-br from-red-600 to-red-800">
            <Shield className="h-5 w-5 text-white" />
          </div>
          <div>
            <h2 className="text-lg sm:text-xl font-heading font-bold text-red-900">Secure Command Access</h2>
            <p className="text-[11px] text-red-700/80 font-medium tracking-wide">{BRAND.partyUnit} · Authorised personnel only</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-5" data-testid="login-form">
          <div className="space-y-1.5">
            <Label htmlFor="email" className="text-xs font-bold uppercase tracking-wider text-red-900">Email</Label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-red-600/70 pointer-events-none" />
              <Input
                ref={emailRef}
                id="email"
                type="email"
                placeholder="Enter your email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
                data-testid="email-input"
                className="h-12 pl-10 border border-slate-300 bg-white focus:border-red-700 focus-visible:ring-0 focus-visible:ring-offset-0 [&:-webkit-autofill]:shadow-[inset_0_0_0_1000px_white] text-base rounded-lg"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="password" className="text-xs font-bold uppercase tracking-wider text-red-900">Password</Label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-red-600/70 pointer-events-none" />
              <Input
                id="password"
                type={showPassword ? 'text' : 'password'}
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
                data-testid="password-input"
                className="h-12 pl-10 pr-11 border border-slate-300 bg-white focus:border-red-700 focus-visible:ring-0 focus-visible:ring-offset-0 [&:-webkit-autofill]:shadow-[inset_0_0_0_1000px_white] text-base rounded-lg"
              />
              {/* type="button" so toggling never submits the form */}
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
                data-testid="toggle-password-btn"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-red-600/70 hover:text-red-800 focus:outline-none transition-colors"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <Button
            type="submit"
            disabled={loading}
            data-testid="login-submit-btn"
            className="group relative w-full h-12 overflow-hidden text-base font-extrabold uppercase tracking-wider text-white border-0 rounded-lg transition-all duration-200 active:scale-[0.985] disabled:opacity-75"
            style={{
              background: 'linear-gradient(90deg, #7F0A12 0%, #C8102E 25%, #E11D2A 50%, #C8102E 75%, #7F0A12 100%)',
              backgroundSize: '200% 100%',
              animation: 'brandGradientShimmer 4s linear infinite',
            }}
          >
            <span className="relative z-10 flex items-center justify-center gap-2">
              {loading ? (
                <>
                  <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                  Authenticating…
                </>
              ) : (
                <>
                  <Shield className="h-4 w-4" />
                  Enter Command Centre
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                </>
              )}
            </span>
          </Button>
        </form>

        <div className="mt-5 grid grid-cols-3 gap-2 text-[10px] sm:text-[11px] font-semibold uppercase tracking-wide">
          <div className="flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-md bg-red-50 text-red-800 border border-red-100">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />Encrypted
          </div>
          <div className="flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-md bg-orange-50 text-orange-800 border border-orange-100">
            <span className="h-1.5 w-1.5 rounded-full bg-orange-500 animate-pulse" />24×7 Watch
          </div>
          <div className="flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-md bg-slate-50 text-slate-700 border border-slate-200">
            <span className="h-1.5 w-1.5 rounded-full bg-slate-500 animate-pulse" />Audit-Logged
          </div>
        </div>

        <p className="mt-8 text-center text-[10px] text-red-800/60">
          © {new Date().getFullYear()} {BRAND.appName} · {BRAND.partyName} · {BRAND.stateName}
        </p>
      </section>
    </div>
  );
};

export default Login;
