import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Page } from '../components/layout/AppLayout.jsx';
import { Alert, AvatarUpload, Button, Card, Input, Select, Textarea } from '../components/ui/index.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useI18n } from '../i18n/index.jsx';
import { api } from '../lib/api.js';
import { age, formatDate, fullName, genderLabel, genderOptions, todayIso } from '../lib/format.js';

export default function ProfilePage() {
  const { user, setUser } = useAuth();
  const { t } = useI18n();
  const toast = useToast();
  const [form, setForm] = useState({
    firstName: user.first_name, lastName: user.last_name, birthDate: user.birth_date, gender: user.gender, biography: user.biography ?? '',
  });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    if (saving) return;
    const found = {};
    if (!form.firstName.trim()) found.firstName = t('profilePage.required');
    if (!form.lastName.trim()) found.lastName = t('profilePage.required');
    if (!form.birthDate || form.birthDate > todayIso()) found.birthDate = t('profilePage.invalidBirth');
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    setError('');
    try {
      const { user: updated } = await api.patch('/users/me', { ...form, biography: form.biography || null });
      setUser(updated);
      toast.success(t('profilePage.saved'));
    } catch (err) {
      setError(err.message);
      setErrors(err.fields || {});
    } finally {
      setSaving(false);
    }
  };

  return (
    <Page title={t('profilePage.title')} subtitle={t('profilePage.subtitle')}>
      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <div className="flex flex-col items-center text-center">
            <AvatarUpload person={user} size="xl" uploadUrl="/users/me/avatar" label={t('profilePage.changePhoto')} successMessage={t('profilePage.photoUpdated')} onUploaded={(r) => setUser(r.user)} />
            <h2 className="mt-4 text-xl font-semibold">{fullName(user)}</h2>
            <p className="muted text-sm">{user.email}</p>
          </div>
          <dl className="mt-6 space-y-2.5 border-t border-forest-900/8 pt-4 text-sm dark:border-white/10">
            <div className="flex justify-between"><dt className="muted">{t('profilePage.birthDate')}</dt><dd>{formatDate(user.birth_date)}</dd></div>
            <div className="flex justify-between"><dt className="muted">{t('profilePage.age')}</dt><dd>{age(user)}</dd></div>
            <div className="flex justify-between"><dt className="muted">{t('profilePage.gender')}</dt><dd>{genderLabel(user.gender)}</dd></div>
            <div className="flex justify-between"><dt className="muted">{t('profilePage.memberSince')}</dt><dd>{formatDate(user.created_at)}</dd></div>
          </dl>
          {user.biography && <p className="mt-4 border-t border-forest-900/8 pt-4 text-sm whitespace-pre-line dark:border-white/10">{user.biography}</p>}
        </Card>

        <div className="space-y-6 lg:col-span-2">
          <Card title={t('profilePage.personal')}>
            <form onSubmit={save} noValidate className="space-y-4">
              {error && <Alert>{error}</Alert>}
              <div className="grid gap-4 sm:grid-cols-2">
                <Input label={t('auth.firstName')} value={form.firstName} onChange={set('firstName')} error={errors.firstName} required />
                <Input label={t('auth.lastName')} value={form.lastName} onChange={set('lastName')} error={errors.lastName} required />
                <Input label={t('auth.birthDate')} type="date" max={todayIso()} value={form.birthDate} onChange={set('birthDate')} error={errors.birthDate} required />
                <Select label={t('auth.gender')} value={form.gender} onChange={set('gender')} options={genderOptions()} />
              </div>
              <Input label={t('auth.email')} value={user.email} disabled hint={t('profilePage.emailHint')} />
              <Textarea label={t('profilePage.biography')} value={form.biography} onChange={set('biography')} rows={4} placeholder={t('profilePage.biographyPlaceholder')} />
              <Button type="submit" loading={saving}>{t('common.saveChanges')}</Button>
            </form>
          </Card>
          <Card title={t('profilePage.password')}>
            {/* Changing the password lives in Settings → Security (one place for it). */}
            <Link to="/settings?section=security" className="text-sm font-medium text-forest-700 underline dark:text-mint-300">{t('password.change')} →</Link>
          </Card>
        </div>
      </div>
    </Page>
  );
}
