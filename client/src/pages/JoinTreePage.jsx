import { Heart } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Page } from '../components/layout/AppLayout.jsx';
import { Alert, Badge, Button, PageLoader } from '../components/ui/index.js';
import { useInvitations } from '../context/InvitationsContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useTree } from '../context/TreeContext.jsx';
import { useI18n } from '../i18n/index.jsx';
import { api } from '../lib/api.js';
import { formatDate } from '../lib/format.js';

/** /join/:token — accept an invitation to someone's family tree. */
export default function JoinTreePage() {
  const { token } = useParams();
  const { t } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const { loadTrees, setTreeId } = useTree();
  const { reload: reloadInvitations } = useInvitations();
  const [invitation, setInvitation] = useState(null);
  const [error, setError] = useState('');
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    api.get(`/invitations/token/${token}`).then((r) => setInvitation(r.invitation)).catch((e) => setError(e.message));
  }, [token]);

  const accept = async () => {
    if (joining) return;
    setJoining(true);
    try {
      const { treeId } = await api.post(`/invitations/token/${token}/accept`);
      await loadTrees();
      setTreeId(treeId);
      toast.success(t('invitations.join.welcome'));
      navigate('/tree');
    } catch (e) {
      setError(e.message);
      setJoining(false);
    }
  };

  const decline = async () => {
    if (joining) return;
    setJoining(true);
    try {
      await api.post(`/invitations/token/${token}/decline`);
      toast.info(t('incoming.declined'));
      reloadInvitations();
      navigate('/tree');
    } catch (e) {
      setError(e.message);
      setJoining(false);
    }
  };

  if (!invitation && !error) return <PageLoader label={t('invitations.join.checking')} />;

  const usable = invitation && ['pending', 'active'].includes(invitation.status);
  return (
    <Page>
      <div className="card mx-auto max-w-md p-8 text-center">
        <span className="mx-auto mb-4 flex size-14 items-center justify-center rounded-2xl bg-mint-100 text-forest-700"><Heart className="size-7" aria-hidden /></span>
        {error && <Alert>{error}</Alert>}
        {invitation && (
          <>
            <h1 className="text-2xl font-semibold">{t('invitations.join.title', { tree: invitation.tree_name })}</h1>
            <p className="muted mt-2 text-sm">{t('invitations.join.invitedBy', { name: `${invitation.inviter_first_name} ${invitation.inviter_last_name}` })}</p>
            <div className="mt-4 flex justify-center gap-2">
              <Badge tone="mint">{t('invitations.join.role', { role: t(`roles.${invitation.role}`) })}</Badge>
              <Badge tone={usable ? 'cream' : 'gray'}>{usable ? t('invitations.join.validUntil', { date: formatDate(invitation.expires_at) }) : t(`invitations.status.${invitation.status}`)}</Badge>
            </div>
            <div className="mt-6">
              {invitation.already_member ? (
                <Button onClick={() => { setTreeId(invitation.tree_id); navigate('/tree'); }}>{t('invitations.join.alreadyMember')}</Button>
              ) : usable ? (
                <div className="flex flex-wrap justify-center gap-2">
                  <Button size="lg" onClick={accept} loading={joining}>{t('invitations.join.accept')}</Button>
                  {invitation.email && <Button size="lg" variant="secondary" onClick={decline} disabled={joining}>{t('incoming.decline')}</Button>}
                </div>
              ) : (
                <p className="text-sm">{t('invitations.join.unusable')}</p>
              )}
            </div>
          </>
        )}
      </div>
    </Page>
  );
}
