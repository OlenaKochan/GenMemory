import {
  ArrowRight, CalendarDays, Clock, Heart, ImagePlus, Images, Layers, Network, Plus, UserPlus, Users, Wand2,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CreateTreeModal } from '../components/TreeModals.jsx';
import { InvitationModal } from '../components/TreeModals.jsx';
import { Page } from '../components/layout/AppLayout.jsx';
import { Avatar, Badge, Button, Card, EmptyState, ErrorState, PageLoader, Spinner, StatCard } from '../components/ui/index.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useTree } from '../context/TreeContext.jsx';
import { useI18n } from '../i18n/index.jsx';
import { activityText } from '../lib/format.js';
import { api } from '../lib/api.js';
import { age, formatDate, fullName, genderLabel, timeAgo } from '../lib/format.js';
import { lastVisit } from '../lib/format.js';

const ACTIVITY_ICONS = {
  person_added: UserPlus, person_updated: Users, event_added: CalendarDays, photo_uploaded: Images,
  photo_restored: Wand2, member_invited: Heart, member_joined: Users, tree_created: Network,
};

function greetingKey() {
  const h = new Date().getHours();
  if (h < 12) return 'dashboard.greetingMorning';
  if (h < 18) return 'dashboard.greetingAfternoon';
  return 'dashboard.greetingEvening';
}

/** Upcoming birthdays of living people in the next 30 days. */
function upcomingBirthdays(persons) {
  const today = new Date();
  return persons
    .filter((p) => p.birth_date && !p.death_date && !p.is_deceased)
    .map((p) => {
      const [, m, d] = p.birth_date.split('-').map(Number);
      let next = new Date(today.getFullYear(), m - 1, d);
      if (next < new Date(today.getFullYear(), today.getMonth(), today.getDate())) next = new Date(today.getFullYear() + 1, m - 1, d);
      return { person: p, next, days: Math.round((next - today) / 86400000) };
    })
    .filter((b) => b.days <= 30)
    .sort((a, b) => a.next - b.next)
    .slice(0, 4);
}

const isoDay = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export default function DashboardPage() {
  const { user } = useAuth();
  const { t } = useI18n();
  const { trees, tree, treeId, graph, canEdit } = useTree();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const visit = lastVisit();
  // Entries saved before localisation have no labelKey (English text only) — skip them.
  const resume = visit?.labelKey ? visit : null;

  const load = useCallback(async () => {
    if (!treeId) return;
    setError('');
    try {
      const [{ stats }, { activity }, { media }] = await Promise.all([
        api.get(`/trees/${treeId}/stats`),
        api.get(`/trees/${treeId}/activity?limit=8`),
        api.get(`/trees/${treeId}/media?kind=photo&pageSize=6`),
      ]);
      setData({ stats, activity, photos: media });
    } catch (e) {
      setError(e.message);
    }
  }, [treeId]);

  useEffect(() => { setData(null); load(); }, [load]);

  if (trees === null) return <PageLoader label={t('common.loading')} />;

  const header = (
    <div className="mb-8 flex flex-wrap items-center gap-5">
      <Avatar person={user} size="lg" />
      <div className="flex-1">
        <p className="muted text-sm">{t(greetingKey())}</p>
        <h1 className="text-3xl font-semibold">{user.first_name}</h1>
        <p className="muted mt-1 text-sm">{t('dashboard.tagline')}</p>
      </div>
    </div>
  );

  if (trees.length === 0) {
    return (
      <Page>
        {header}
        <div className="card">
          <EmptyState
            icon={Network}
            title={t('dashboard.startTitle')}
            message={t('dashboard.startText')}
            action={<Button icon={Plus} onClick={() => setCreateOpen(true)}>{t('dashboard.createTree')}</Button>}
          />
        </div>
        <CreateTreeModal open={createOpen} onClose={() => setCreateOpen(false)} onCreated={() => navigate('/tree')} />
      </Page>
    );
  }

  const stats = data?.stats;
  const showBirthdays = user.preferences?.notifyBirthdays !== false;
  const birthdays = showBirthdays ? upcomingBirthdays(graph.persons) : [];
  const quickActions = [
    { label: t('dashboard.actions.openTree'), icon: Network, onClick: () => navigate('/tree') },
    canEdit && { label: t('dashboard.actions.addPerson'), icon: UserPlus, onClick: () => navigate('/tree?add=1') },
    canEdit && { label: t('dashboard.actions.uploadPhotos'), icon: ImagePlus, onClick: () => navigate('/photos?upload=1') },
    canEdit && { label: t('dashboard.actions.invite'), icon: Heart, onClick: () => setInviteOpen(true) },
  ].filter(Boolean);
  const editLink = 'text-sm font-medium text-forest-700 hover:underline dark:text-mint-300';

  return (
    <Page>
      {header}

      {resume && (
        <Link to={resume.path} className="card group mb-6 flex items-center gap-4 p-4 transition hover:shadow-lift">
          <span className="flex size-11 items-center justify-center rounded-xl bg-cream-200 text-forest-800"><Clock className="size-5" aria-hidden /></span>
          <div className="flex-1">
            <p className="text-sm font-semibold">{t('dashboard.continue')}</p>
            <p className="muted text-sm">{t(resume.labelKey, resume.params)} · {timeAgo(resume.at)}</p>
          </div>
          <ArrowRight className="size-5 text-forest-600 transition group-hover:translate-x-1" aria-hidden />
        </Link>
      )}

      <section aria-label={t('dashboard.quickActions')} className="mb-6 grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-3">
        {quickActions.map(({ label, icon: Icon, onClick }) => (
          <button key={label} type="button" onClick={onClick} className="card flex flex-col items-center gap-2 p-4 text-center text-sm font-medium transition hover:-translate-y-0.5 hover:border-forest-300 hover:shadow-lift">
            <span className="flex size-10 items-center justify-center rounded-xl bg-mint-100 text-forest-700 dark:bg-forest-800 dark:text-mint-300"><Icon className="size-5" aria-hidden /></span>
            {label}
          </button>
        ))}
      </section>

      {error ? <div className="card mb-6"><ErrorState message={error} onRetry={load} /></div> : (
        <section aria-label={t('dashboard.stats.label')} className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatCard icon={Users} label={t('dashboard.stats.people')} value={stats?.people} />
          <StatCard icon={Layers} label={t('dashboard.stats.generations')} value={stats?.generations} tone="mint" />
          <StatCard icon={Images} label={t('dashboard.stats.photos')} value={stats?.photos} tone="cream" />
          <StatCard icon={Users} label={t('dashboard.stats.members')} value={stats?.members} tone="cream" />
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title={t('dashboard.currentTree')} action={<Link to="/tree" className={editLink}>{t('common.open')}</Link>}>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="font-serif text-xl font-semibold">{tree?.name}</p>
                {tree?.description && <p className="muted mt-1 text-sm">{tree.description}</p>}
                <div className="mt-3 flex flex-wrap gap-2">
                  {tree?.role && <Badge tone="mint">{t('dashboard.yourRole', { role: t(`roles.${tree.role}`) })}</Badge>}
                  {stats && <Badge tone="cream">{t('dashboard.livingDeceased', { deceased: stats.deceased, living: stats.people - stats.deceased })}</Badge>}
                  {stats && <Badge tone="gray">{t('dashboard.documents', { count: stats.documents })}</Badge>}
                </div>
              </div>
              <div className="flex -space-x-2">
                {graph.persons.slice(0, 6).map((p) => <Avatar key={p.id} person={p} size="sm" className="ring-2 ring-white dark:ring-forest-900" />)}
              </div>
            </div>
          </Card>

          <Card title={t('dashboard.recentPhotos')} action={<Link to="/photos" className={editLink}>{t('dashboard.gallery')}</Link>}>
            {!data ? <Spinner /> : data.photos.length === 0 ? (
              <EmptyState icon={Images} title={t('dashboard.noPhotos')} message={t('dashboard.noPhotosText')} className="py-6" />
            ) : (
              <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
                {data.photos.map((m) => (
                  <Link key={m.id} to={`/photos?photo=${m.id}`} className="group relative aspect-square overflow-hidden rounded-xl bg-cream-100">
                    <img src={m.file_path} alt={m.title || ''} loading="lazy" className="size-full object-cover transition duration-300 group-hover:scale-105" />
                    {m.is_restored && <span className="absolute top-1.5 left-1.5 rounded-full bg-white/90 p-1"><Wand2 className="size-3 text-forest-700" aria-label={t('dashboard.restored')} /></span>}
                  </Link>
                ))}
              </div>
            )}
            {stats && <p className="muted mt-3 text-xs">{t('dashboard.photoTotals', { photos: stats.photos, restored: stats.restored })}</p>}
          </Card>

          <Card title={t('dashboard.recentActivity')}>
            {!data ? <Spinner /> : data.activity.length === 0 ? <p className="muted text-sm">{t('dashboard.nothingYet')}</p> : (
              <ol className="space-y-4">
                {data.activity.map((a) => {
                  const Icon = ACTIVITY_ICONS[a.action] || Clock;
                  return (
                    <li key={a.id} className="flex items-start gap-3">
                      <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-forest-50 text-forest-700 dark:bg-forest-800 dark:text-mint-300"><Icon className="size-4" aria-hidden /></span>
                      <div className="text-sm">
                        <p><span className="font-medium">{a.user_first_name ? `${a.user_first_name} ${a.user_last_name}` : t('dashboard.someone')}</span> {activityText(a)}</p>
                        <p className="muted text-xs">{timeAgo(a.created_at)}</p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card title={t('dashboard.yourProfile')} action={<Link to="/profile" className={editLink}>{t('common.edit')}</Link>}>
            <div className="flex items-center gap-4">
              <Avatar person={user} size="md" />
              <div>
                <p className="font-semibold">{fullName(user)}</p>
                <p className="muted text-sm">{genderLabel(user.gender)}</p>
              </div>
            </div>
            <dl className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between"><dt className="muted">{t('profilePage.birthDate')}</dt><dd>{formatDate(user.birth_date)}</dd></div>
              <div className="flex justify-between"><dt className="muted">{t('dashboard.age')}</dt><dd>{age(user)}</dd></div>
              <div className="flex justify-between"><dt className="muted">{t('dashboard.trees')}</dt><dd>{trees.length}</dd></div>
            </dl>
          </Card>

          {showBirthdays && (
            <Card title={t('dashboard.birthdays')}>
              {birthdays.length === 0 ? <p className="muted text-sm">{t('dashboard.noBirthdays')}</p> : (
                <ul className="space-y-3">
                  {birthdays.map(({ person, next, days }) => (
                    <li key={person.id}>
                      <Link to={`/profile/person/${person.id}`} className="flex items-center gap-3 rounded-xl p-1 hover:bg-forest-50 dark:hover:bg-white/5">
                        <Avatar person={person} size="sm" />
                        <div className="flex-1 text-sm">
                          <p className="font-medium">{fullName(person)}</p>
                          <p className="muted text-xs">{formatDate(isoDay(next)).replace(/ \d{4}$/, '')} · {t('dashboard.turns', { age: next.getFullYear() - Number(person.birth_date.slice(0, 4)) })}</p>
                        </div>
                        <Badge tone={days === 0 ? 'amber' : 'mint'}>{days === 0 ? t('dashboard.today') : t('dashboard.inDays', { count: days })}</Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>
      </div>

      <InvitationModal open={inviteOpen} onClose={() => setInviteOpen(false)} />
    </Page>
  );
}
