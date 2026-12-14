import { Camera, Network, Wand2 } from 'lucide-react';
import { useState } from 'react';
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Logo } from '../components/layout/AppLayout.jsx';
import { Alert, Button, Input, PasswordInput, Select } from '../components/ui/index.js';
import { useAuth } from '../context/AuthContext.jsx';
import { LANGUAGES, useI18n } from '../i18n/index.jsx';
import { genderOptions, todayIso } from '../lib/format.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateLogin({ email, password }, t) {
  const errors = {};
  if (!EMAIL_RE.test(email.trim())) errors.email = t('auth.validation.email');
  if (!password) errors.password = t('auth.validation.passwordRequired');
  return errors;
}

function validateRegister(f, t) {
  const errors = {};
  if (!f.firstName.trim()) errors.firstName = t('auth.validation.firstName');
  if (!f.lastName.trim()) errors.lastName = t('auth.validation.lastName');
  if (!EMAIL_RE.test(f.email.trim())) errors.email = t('auth.validation.email');
  if (f.password.length < 8) errors.password = t('auth.validation.passwordLength');
  if (f.confirmPassword !== f.password) errors.confirmPassword = t('auth.validation.passwordMatch');
  if (!f.birthDate) errors.birthDate = t('auth.validation.birthRequired');
  else if (f.birthDate > todayIso() || f.birthDate < '1900-01-01') errors.birthDate = t('auth.validation.birthInvalid');
  if (!f.gender) errors.gender = t('auth.validation.gender');
  return errors;
}

function LoginForm() {
  const { login } = useAuth();
  const { t } = useI18n();
  const [form, setForm] = useState({ email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [loading, setLoading] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    if (loading) return;
    const found = validateLogin(form, t);
    setErrors(found);
    if (Object.keys(found).length) return;
    setLoading(true);
    setServerError('');
    try {
      await login(form.email.trim(), form.password);
    } catch (err) {
      setServerError(err.message);
      setErrors(err.fields || {});
      setLoading(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {serverError && <Alert>{serverError}</Alert>}
      <Input label={t('auth.email')} type="email" autoComplete="email" value={form.email} onChange={set('email')} error={errors.email} required />
      <PasswordInput label={t('auth.password')} autoComplete="current-password" value={form.password} onChange={set('password')} error={errors.password} required />
      <Button type="submit" size="lg" loading={loading} className="w-full justify-center">{t('auth.loginButton')}</Button>
    </form>
  );
}

function RegisterForm() {
  const { register } = useAuth();
  const { t } = useI18n();
  const [form, setForm] = useState({
    firstName: '', lastName: '', email: '', password: '', confirmPassword: '', birthDate: '', gender: '',
  });
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [loading, setLoading] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    if (loading) return;
    const found = validateRegister(form, t);
    setErrors(found);
    if (Object.keys(found).length) return;
    setLoading(true);
    setServerError('');
    try {
      await register({ ...form, email: form.email.trim() });
    } catch (err) {
      setServerError(err.message);
      setErrors(err.fields || {});
      setLoading(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {serverError && <Alert>{serverError}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label={t('auth.firstName')} autoComplete="given-name" value={form.firstName} onChange={set('firstName')} error={errors.firstName} required />
        <Input label={t('auth.lastName')} autoComplete="family-name" value={form.lastName} onChange={set('lastName')} error={errors.lastName} required />
      </div>
      <Input label={t('auth.email')} type="email" autoComplete="email" value={form.email} onChange={set('email')} error={errors.email} required />
      <div className="grid gap-4 sm:grid-cols-2">
        <PasswordInput label={t('auth.password')} autoComplete="new-password" value={form.password} onChange={set('password')} error={errors.password} hint={t('auth.passwordHint')} required />
        <PasswordInput label={t('auth.confirmPassword')} autoComplete="new-password" value={form.confirmPassword} onChange={set('confirmPassword')} error={errors.confirmPassword} required />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label={t('auth.birthDate')} type="date" min="1900-01-01" max={todayIso()} value={form.birthDate} onChange={set('birthDate')} error={errors.birthDate} required />
        <Select label={t('auth.gender')} value={form.gender} onChange={set('gender')} options={genderOptions()} placeholder={t('common.choose')} error={errors.gender} required />
      </div>
      <Button type="submit" size="lg" loading={loading} className="w-full justify-center">{t('auth.registerButton')}</Button>
    </form>
  );
}

/** Small language toggle on the login page (before the account preference exists). */
function LanguageToggle() {
  const { language, setLanguage } = useI18n();
  return (
    <div className="flex justify-end gap-1 text-xs" role="radiogroup" aria-label="Language / Мова">
      {LANGUAGES.map((l) => (
        <button key={l.code} type="button" role="radio" aria-checked={language === l.code} onClick={() => setLanguage(l.code)}
          className={`rounded-lg px-2.5 py-1 font-medium ${language === l.code ? 'bg-forest-700 text-white' : 'muted hover:bg-forest-900/5'}`}>
          {l.label}
        </button>
      ))}
    </div>
  );
}

export default function AuthPage() {
  const { user, sessionMessage } = useAuth();
  const { t } = useI18n();
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const mode = params.get('mode') === 'register' ? 'register' : 'login';

  if (user) return <Navigate to={location.state?.from || '/'} replace />;

  const switchMode = (next) => {
    navigate({ search: next === 'register' ? '?mode=register' : '' }, { replace: true, state: location.state });
  };

  const features = [
    { icon: Network, title: t('auth.features.treeTitle'), text: t('auth.features.treeText') },
    { icon: Camera, title: t('auth.features.photosTitle'), text: t('auth.features.photosText') },
    { icon: Wand2, title: t('auth.features.aiTitle'), text: t('auth.features.aiText') },
  ];

  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <section className="relative hidden overflow-hidden bg-gradient-to-br from-forest-800 via-forest-700 to-forest-900 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -top-32 -right-32 size-96 rounded-full bg-mint-400/20 blur-3xl" aria-hidden />
        <div className="absolute -bottom-40 -left-20 size-96 rounded-full bg-cream-200/10 blur-3xl" aria-hidden />
        <div className="relative flex items-center gap-3">
          <img src="/logo.jpg" alt="" className="size-14 rounded-2xl bg-white object-cover p-1" />
          <div>
            <p className="font-serif text-2xl font-bold">GenMemory</p>
            <p className="text-sm text-mint-200">{t('app.slogan')}</p>
          </div>
        </div>
        <div className="relative max-w-md">
          <h1 className="font-serif text-4xl leading-tight font-semibold">{t('auth.heroTitle')}</h1>
          <ul className="mt-10 space-y-6">
            {features.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex gap-4">
                <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-white/10"><Icon className="size-5 text-mint-200" aria-hidden /></span>
                <div>
                  <p className="font-semibold">{title}</p>
                  <p className="text-sm text-white/70">{text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-white/50">© {new Date().getFullYear()} GenMemory</p>
      </section>

      <section className="flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-lg">
          <LanguageToggle />
          <Logo className="mb-8 lg:hidden" />
          <h2 className="text-3xl font-semibold">{mode === 'login' ? t('auth.welcomeBack') : t('auth.createAccount')}</h2>
          <p className="muted mt-1.5 mb-6 text-sm">{mode === 'login' ? t('auth.loginSubtitle') : t('auth.registerSubtitle')}</p>

          <div role="tablist" aria-label={t('auth.tabsLabel')} className="mb-6 grid grid-cols-2 rounded-xl bg-forest-900/5 p-1 dark:bg-white/10">
            {[['login', t('auth.loginTab')], ['register', t('auth.registerTab')]].map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={mode === key}
                onClick={() => switchMode(key)}
                className={`rounded-lg py-2 text-sm font-medium transition ${mode === key ? 'bg-white shadow-sm dark:bg-forest-800' : 'muted hover:text-forest-900'}`}
              >
                {label}
              </button>
            ))}
          </div>

          {sessionMessage && mode === 'login' && <div className="mb-4"><Alert tone="info">{sessionMessage}</Alert></div>}
          <div key={mode} className="animate-fade-in">{mode === 'login' ? <LoginForm /> : <RegisterForm />}</div>
        </div>
      </section>
    </div>
  );
}
