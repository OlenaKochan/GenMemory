// Dialogs about a family tree: create a tree, and invite family members.
import { Check, Copy, Link2, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useTree } from '../context/TreeContext.jsx';
import { useI18n } from '../i18n/index.jsx';
import { api } from '../lib/api.js';
import { formatDate } from '../lib/format.js';
import { Alert, Badge, Button, Input, Modal, Select, Spinner, Textarea } from './ui/index.js';

export function CreateTreeModal({ open, onClose, onCreated }) {
  const { user } = useAuth();
  const { t } = useI18n();
  const { createTree } = useTree();
  const toast = useToast();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (loading) return;
    if (!name.trim()) { setError(t('trees.nameRequired')); return; }
    setLoading(true);
    setError('');
    try {
      const tree = await createTree(name.trim(), description.trim() || null);
      toast.success(t('trees.created', { name: tree.name }));
      setName('');
      setDescription('');
      onClose();
      onCreated?.(tree);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('trees.createTitle')}
      description={t('trees.createSubtitle')}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" form="create-tree" loading={loading}>{t('trees.create')}</Button>
        </>
      )}
    >
      <form id="create-tree" onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <Input label={t('trees.name')} value={name} onChange={(e) => setName(e.target.value)} placeholder={t('trees.namePlaceholder', { lastName: user?.last_name || t('trees.defaultFamily') })} required data-autofocus />
        <Textarea label={t('trees.description')} value={description} onChange={(e) => setDescription(e.target.value)} rows={3} placeholder={t('common.optional')} />
      </form>
    </Modal>
  );
}

const STATUS_TONE = { pending: 'amber', active: 'mint', accepted: 'green', expired: 'gray' };
const inviteUrl = (token) => `${window.location.origin}/join/${token}`;

function CopyButton({ text }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt(t('invitations.copyPrompt'), text);
    }
  };
  return (
    <Button size="sm" variant="soft" icon={copied ? Check : Copy} onClick={copy} aria-label={t('invitations.copyAria')}>
      {copied ? t('invitations.copied') : t('invitations.copy')}
    </Button>
  );
}

/** Invite family members: create email or link invitations and manage existing ones. */
export function InvitationModal({ open, onClose }) {
  const { treeId, tree, isOwner } = useTree();
  const { t } = useI18n();
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('viewer');
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState(null);
  const [invitations, setInvitations] = useState(null);

  const load = useCallback(async () => {
    if (!treeId) return;
    try {
      const { invitations } = await api.get(`/trees/${treeId}/invitations`);
      setInvitations(invitations);
    } catch (e) {
      setError(e.message);
      setInvitations([]);
    }
  }, [treeId]);

  useEffect(() => {
    if (open) { setCreated(null); setError(''); load(); }
  }, [open, load]);

  const create = async (e) => {
    e.preventDefault();
    if (creating) return;
    setCreating(true);
    setError('');
    try {
      const { invitation } = await api.post(`/trees/${treeId}/invitations`, { email: email.trim(), role });
      setCreated(invitation);
      setEmail('');
      toast.success(t('invitations.created'));
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setCreating(false);
    }
  };

  const revoke = async (id) => {
    try {
      await api.delete(`/invitations/${id}`);
      load();
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={t('invitations.title')} description={t('invitations.subtitle', { tree: tree?.name ?? t('invitations.yourTree') })} size="lg">
      <form onSubmit={create} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-[1fr_160px]">
          <Input label={t('invitations.email')} type="email" value={email} onChange={(e) => setEmail(e.target.value)} hint={t('invitations.emailHint')} />
          <Select
            label={t('invitations.role')}
            value={role}
            onChange={(e) => setRole(e.target.value)}
            options={[
              { value: 'viewer', label: t('roles.Viewer') },
              ...(isOwner ? [{ value: 'editor', label: t('roles.Editor') }] : []),
            ]}
          />
        </div>
        <p className="muted text-xs">{t('invitations.rolesHelp')}</p>
        <Button type="submit" icon={Link2} loading={creating}>{t('invitations.create')}</Button>
      </form>

      {created && (
        <div className="mt-5 animate-fade-in rounded-xl border border-mint-200 bg-mint-50 p-4 dark:border-forest-700 dark:bg-forest-800">
          <p className="mb-2 text-sm font-medium">{t('invitations.link')}</p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="flex-1 truncate rounded-lg bg-white px-3 py-2 text-xs dark:bg-forest-950">{inviteUrl(created.token)}</code>
            <CopyButton text={inviteUrl(created.token)} />
          </div>
        </div>
      )}

      <h3 className="mt-8 mb-3 font-serif text-base font-semibold">{t('invitations.list')}</h3>
      {!invitations ? <Spinner /> : invitations.length === 0 ? <p className="muted text-sm">{t('invitations.none')}</p> : (
        <ul className="divide-y divide-forest-900/8 dark:divide-white/10">
          {invitations.map((inv) => (
            <li key={inv.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{inv.email || t('invitations.openLink')}</p>
                <p className="muted text-xs">
                  {t('invitations.meta', { role: t(`roles.${inv.role}`), date: formatDate(inv.created_at) })}
                  {inv.status === 'accepted' && inv.accepted_first_name && t('invitations.acceptedBy', { name: `${inv.accepted_first_name} ${inv.accepted_last_name}` })}
                  {['pending', 'active'].includes(inv.status) && t('invitations.expires', { date: formatDate(inv.expires_at) })}
                </p>
              </div>
              <Badge tone={STATUS_TONE[inv.status]}>{t(`invitations.status.${inv.status}`)}</Badge>
              {['pending', 'active'].includes(inv.status) && (
                <>
                  <CopyButton text={inviteUrl(inv.token)} />
                  <Button size="icon-sm" variant="ghost" icon={Trash2} onClick={() => revoke(inv.id)} aria-label={t('invitations.revoke')} />
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
