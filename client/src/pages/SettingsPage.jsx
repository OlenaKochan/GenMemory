import { Bell, Globe, LogOut, Monitor, Moon, Network, Palette, Shield, Sun, Trash2, Users } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Page } from '../components/layout/AppLayout.jsx';
import { TreeSettingsForm } from '../components/tree/TreeControls.jsx';
import { InvitationModal } from '../components/TreeModals.jsx';
import { Alert, Avatar, Badge, Button, Card, ConfirmDialog, Input, PasswordInput, Spinner, Switch, Textarea } from '../components/ui/index.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useTree } from '../context/TreeContext.jsx';
import { LANGUAGES, useI18n } from '../i18n/index.jsx';
import { api, tokenStore } from '../lib/api.js';
import { formatDate, fullName } from '../lib/format.js';

/** Change password. Other devices are signed out; this one receives a fresh token. */
function PasswordForm() {
  const { t } = useI18n();
  const toast = useToast();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    if (saving) return;
    const found = {};
    if (!form.currentPassword) found.currentPassword = t('password.currentRequired');
    if (form.newPassword.length < 8) found.newPassword = t('password.length');
    if (form.newPassword !== form.confirmPassword) found.confirmPassword = t('password.match');
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    setError('');
    try {
      const { token } = await api.put('/users/me/password', form);
      tokenStore.set(token);
      setForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      toast.success(t('password.changed'));
    } catch (err) {
      setError(err.message);
      setErrors(err.fields || {});
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {error && <Alert>{error}</Alert>}
      <PasswordInput label={t('password.current')} autoComplete="current-password" value={form.currentPassword} onChange={set('currentPassword')} error={errors.currentPassword} />
      <div className="grid gap-4 sm:grid-cols-2">
        <PasswordInput label={t('password.new')} autoComplete="new-password" value={form.newPassword} onChange={set('newPassword')} error={errors.newPassword} />
        <PasswordInput label={t('password.confirm')} autoComplete="new-password" value={form.confirmPassword} onChange={set('confirmPassword')} error={errors.confirmPassword} />
      </div>
      <Button type="submit" loading={saving}>{t('password.change')}</Button>
    </form>
  );
}

const SECTIONS = [
  { id: 'security', icon: Shield },
  { id: 'language', icon: Globe },
  { id: 'tree', icon: Network },
  { id: 'members', icon: Users },
  { id: 'notifications', icon: Bell },
  { id: 'appearance', icon: Palette },
];

const NOTIFICATIONS = [
  { key: 'notifyBirthdays', label: 'birthdays' },
  { key: 'notifyActivity', label: 'activity' },
  { key: 'notifyInvitations', label: 'invitations' },
];

/** Saves keys into user.preferences (JSON) on the server. */
function usePreferences() {
  const { user, setUser } = useAuth();
  const toast = useToast();
  const prefs = user.preferences || {};
  const update = async (patch) => {
    setUser({ ...user, preferences: { ...prefs, ...patch } });
    try {
      const { user: updated } = await api.patch('/users/me', { preferences: patch });
      setUser(updated);
    } catch (e) {
      toast.error(e.message);
    }
  };
  return [prefs, update];
}

function TreeDetails() {
  const { tree, treeId, isOwner, reloadTree, loadTrees } = useTree();
  const { t } = useI18n();
  const toast = useToast();
  const [name, setName] = useState(tree?.name ?? '');
  const [description, setDescription] = useState(tree?.description ?? '');
  const [saving, setSaving] = useState(false);
  useEffect(() => { setName(tree?.name ?? ''); setDescription(tree?.description ?? ''); }, [tree]);
  if (!tree || !isOwner) return null;
  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await api.patch(`/trees/${treeId}`, { name, description: description || null });
      await Promise.all([reloadTree(), loadTrees()]);
      toast.success(t('settings.treeSaved'));
    } catch (e) { toast.error(e.message); } finally { setSaving(false); }
  };
  return (
    <div className="mb-6 space-y-4 border-b border-forest-900/8 pb-6 dark:border-white/10">
      <Input label={t('settings.treeName')} value={name} onChange={(e) => setName(e.target.value)} />
      <Textarea label={t('settings.treeDescription')} rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
      <Button onClick={save} loading={saving}>{t('settings.saveTree')}</Button>
    </div>
  );
}

function Members() {
  const { treeId, tree, isOwner, canEdit, loadTrees } = useTree();
  const { user } = useAuth();
  const { t } = useI18n();
  const toast = useToast();
  const [members, setMembers] = useState(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [removing, setRemoving] = useState(null);

  const load = useCallback(() => api.get(`/trees/${treeId}/members`)
    .then((r) => setMembers(r.members))
    .catch((e) => { toast.error(e.message); setMembers([]); }), [treeId, toast]);
  useEffect(() => { if (treeId) load(); }, [treeId, load]);

  const changeRole = async (id, role) => {
    try { await api.patch(`/trees/${treeId}/members/${id}`, { role }); load(); toast.success(t('settings.roleUpdated')); } catch (e) { toast.error(e.message); }
  };
  const remove = async () => {
    try {
      await api.delete(`/trees/${treeId}/members/${removing.id}`);
      if (removing.id === user.id) await loadTrees(); else load();
      toast.success(t(removing.id === user.id ? 'settings.left' : 'settings.removed'));
    } catch (e) { toast.error(e.message); } finally { setRemoving(null); }
  };

  if (!treeId) return <p className="muted text-sm">{t('settings.createFirst')}</p>;
  const leaving = removing?.id === user.id;
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="muted text-sm">{t('settings.membersText', { tree: tree?.name })}</p>
        {canEdit && <Button size="sm" icon={Users} onClick={() => setInviteOpen(true)}>{t('settings.invite')}</Button>}
      </div>
      {!members ? <Spinner /> : (
        <ul className="divide-y divide-forest-900/8 dark:divide-white/10">
          {members.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-3 py-3">
              <Avatar person={m} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{fullName(m)} {m.id === user.id && <span className="muted">({t('common.you')})</span>}</p>
                <p className="muted truncate text-xs">{m.email} · {t('settings.joined', { date: formatDate(m.joined_at) })}</p>
              </div>
              {isOwner && m.role !== 'owner' ? (
                <select className="input w-auto py-1.5 text-xs" value={m.role} onChange={(e) => changeRole(m.id, e.target.value)} aria-label={t('settings.roleOf', { name: fullName(m) })}>
                  <option value="editor">{t('roles.Editor')}</option>
                  <option value="viewer">{t('roles.Viewer')}</option>
                </select>
              ) : <Badge tone={m.role === 'owner' ? 'green' : m.role === 'editor' ? 'mint' : 'gray'}>{t(`roles.${m.role}`)}</Badge>}
              {m.role !== 'owner' && (isOwner || m.id === user.id) && (
                <Button size="icon-sm" variant="ghost" icon={Trash2} onClick={() => setRemoving(m)} aria-label={m.id === user.id ? t('settings.leaveTree') : t('settings.removeMember', { name: fullName(m) })} />
              )}
            </li>
          ))}
        </ul>
      )}
      <InvitationModal open={inviteOpen} onClose={() => setInviteOpen(false)} />
      <ConfirmDialog
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        onConfirm={remove}
        confirmLabel={leaving ? t('common.leave') : t('common.remove')}
        title={t(leaving ? 'settings.leaveTitle' : 'settings.removeTitle')}
        message={leaving ? t('settings.leaveText') : t('settings.removeText', { name: fullName(removing) })}
      />
    </>
  );
}

/** Language switch: applies immediately and is saved in the user's account preferences. */
function LanguageSection({ updatePrefs }) {
  const { t, language, setLanguage } = useI18n();
  const toast = useToast();
  const choose = async (code) => {
    if (code === language) return;
    setLanguage(code);
    await updatePrefs({ language: code });
    toast.success(t('settings.languageSaved'));
  };
  return (
    <Card title={t('settings.language')}>
      <p className="muted mb-4 text-sm">{t('settings.languageText')}</p>
      <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label={t('settings.language')}>
        {LANGUAGES.map((l) => (
          <button key={l.code} type="button" role="radio" aria-checked={language === l.code} lang={l.code} onClick={() => choose(l.code)}
            className={`flex items-center gap-3 rounded-xl border-2 p-4 text-sm font-medium transition ${language === l.code ? 'border-forest-600 bg-mint-50 dark:bg-forest-800' : 'border-forest-900/10 hover:border-forest-300 dark:border-white/10'}`}>
            <Globe className="size-5" aria-hidden /> {l.label}
          </button>
        ))}
      </div>
    </Card>
  );
}

export default function SettingsPage() {
  const { logout, logoutEverywhere } = useAuth();
  const { t } = useI18n();
  const toast = useToast();
  const [prefs, updatePrefs] = usePreferences();
  // The open section lives in the URL, so it survives the re-render after a language change.
  const [params, setParams] = useSearchParams();
  const section = SECTIONS.some((s) => s.id === params.get('section')) ? params.get('section') : 'security';
  const setSection = (id) => setParams({ section: id }, { replace: true });
  const theme = prefs.theme || 'light';

  const logoutAll = async () => {
    try { await logoutEverywhere(); } catch (e) { toast.error(e.message); }
  };

  const content = {
    security: (
      <div className="space-y-6">
        <Card title={t('settings.password')}><PasswordForm /></Card>
        <Card title={t('settings.sessions')}>
          <p className="mb-4 text-sm">{t('settings.sessionsText')}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" icon={LogOut} onClick={() => logout()}>{t('settings.logout')}</Button>
            <Button variant="danger-soft" icon={Shield} onClick={logoutAll}>{t('settings.logoutAll')}</Button>
          </div>
        </Card>
      </div>
    ),
    language: <LanguageSection updatePrefs={updatePrefs} />,
    tree: (
      <Card title={t('settings.sections.tree')}>
        <TreeDetails />
        <p className="muted mb-2 text-sm">{t('settings.treePrefsText')}</p>
        <TreeSettingsForm />
      </Card>
    ),
    members: <Card title={t('settings.membersTitle')}><Members /></Card>,
    notifications: (
      <Card title={t('settings.sections.notifications')}>
        <p className="muted mb-2 text-sm">{t('settings.notificationsText')}</p>
        <div className="divide-y divide-forest-900/6 dark:divide-white/10">
          {NOTIFICATIONS.map((n) => (
            <Switch key={n.key} label={t(`settings.notifications.${n.label}`)} description={t(`settings.notifications.${n.label}Text`)} checked={prefs[n.key] !== false} onChange={(v) => updatePrefs({ [n.key]: v })} />
          ))}
        </div>
      </Card>
    ),
    appearance: (
      <Card title={t('settings.sections.appearance')}>
        <p className="label">{t('settings.theme')}</p>
        <div className="grid gap-3 sm:grid-cols-3" role="radiogroup" aria-label={t('settings.theme')}>
          {[['light', Sun], ['dark', Moon], ['system', Monitor]].map(([id, Icon]) => (
            <button key={id} type="button" role="radio" aria-checked={theme === id} onClick={() => updatePrefs({ theme: id })}
              className={`flex items-center gap-3 rounded-xl border-2 p-4 text-sm font-medium transition ${theme === id ? 'border-forest-600 bg-mint-50 dark:bg-forest-800' : 'border-forest-900/10 hover:border-forest-300 dark:border-white/10'}`}>
              <Icon className="size-5" aria-hidden /> {t(`settings.themes.${id}`)}
            </button>
          ))}
        </div>
      </Card>
    ),
  };

  return (
    <Page title={t('settings.title')}>
      <div className="grid gap-6 md:grid-cols-[220px_1fr]">
        <nav aria-label={t('settings.sectionsLabel')} className="no-scrollbar flex gap-1 overflow-x-auto md:flex-col">
          {SECTIONS.map(({ id, icon: Icon }) => (
            <button key={id} type="button" onClick={() => setSection(id)} aria-current={section === id ? 'page' : undefined}
              className={`flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition ${section === id ? 'bg-forest-700 text-white' : 'hover:bg-forest-900/5 dark:hover:bg-white/10'}`}>
              <Icon className="size-4" aria-hidden /> {t(`settings.sections.${id}`)}
            </button>
          ))}
        </nav>
        <div key={section} className="animate-fade-in">{content[section]}</div>
      </div>
    </Page>
  );
}
