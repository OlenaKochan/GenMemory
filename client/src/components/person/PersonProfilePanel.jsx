import {
  Activity, Crosshair, ExternalLink, Images, MapPin, MoreHorizontal, Pencil, Trash2, UserPlus, UserRound, X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useToast } from '../../context/ToastContext.jsx';
import { useTree } from '../../context/TreeContext.jsx';
import { useI18n } from '../../i18n/index.jsx';
import { api } from '../../lib/api.js';
import { age, emptyToNull, formatDate, fullName, isDeceased } from '../../lib/format.js';
import { Alert, AvatarUpload, Badge, Button, ConfirmDialog, ErrorState, Spinner, Tabs } from '../ui/index.js';
import { AddRelativeForm, PersonForm, personToForm } from './PersonForms.jsx';
import { EventsSection } from './Events.jsx';
import { PersonMedia, RelativesList, usePerson } from './PersonSections.jsx';

export const PANEL_TABS = [
  { id: 'profile', icon: UserRound },
  { id: 'edit', icon: Pencil },
  { id: 'add', icon: UserPlus },
  { id: 'more', icon: MoreHorizontal },
];

/** A person's photo with an upload button for editors (used by the panel and the profile page). */
export function PersonAvatarUpload({ person, size = 'lg', onUploaded, canEdit }) {
  const { t } = useI18n();
  return (
    <AvatarUpload
      person={person}
      size={size}
      canEdit={canEdit}
      uploadUrl={`/persons/${person.id}/avatar`}
      label={t('person.changePhoto')}
      successMessage={t('person.photoUpdated')}
      onUploaded={onUploaded}
    />
  );
}

function Section({ title, children }) {
  return (
    <section className="border-t border-forest-900/8 py-5 dark:border-white/10">
      <h3 className="muted mb-3 text-[11px] font-semibold tracking-wider uppercase">{title}</h3>
      {children}
    </section>
  );
}

/**
 * Side panel that slides in from the left when a person is clicked in Tree, Fan or List view.
 * Takes the full screen on mobile.
 */
export function PersonProfilePanel({ personId, initialTab = 'profile', onClose, onSelect, onFocus }) {
  const { canEdit, relationshipOf, rootId, reloadGraph, treeId, reloadTree } = useTree();
  const { t } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const { data, loading, error, reload } = usePerson(personId);
  const [tab, setTab] = useState(initialTab);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => setTab(initialTab), [personId, initialTab]);
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && !document.querySelector('[role="dialog"][aria-modal="true"]') && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const person = data?.person;
  const relationship = person ? relationshipOf(person.id) : null;
  const tabs = (canEdit ? PANEL_TABS : PANEL_TABS.filter((x) => x.id === 'profile' || x.id === 'more'))
    .map((x) => ({ ...x, label: t(`person.tabs.${x.id}`) }));

  const refresh = async () => { await Promise.all([reload(), reloadGraph()]); };

  const save = async (form) => {
    await api.patch(`/persons/${personId}`, emptyToNull(form));
    toast.success(t('person.saved'));
    await refresh();
    setTab('profile');
  };

  const remove = async () => {
    if (deleting) return;
    setDeleting(true);
    try {
      await api.delete(`/persons/${personId}`);
      toast.success(t('person.removed', { name: fullName(person) }));
      await reloadGraph();
      onClose();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  const makeRoot = async () => {
    try {
      await api.put(`/trees/${treeId}/root`, { personId });
      await reloadTree();
      toast.success(t('person.centred', { name: person.first_name }));
    } catch (e) {
      toast.error(e.message);
    }
  };

  return (
    <aside
      aria-label={person ? t('person.profileOf', { name: fullName(person) }) : t('person.profile')}
      className="absolute inset-y-0 left-0 z-30 flex w-full animate-slide-in-left flex-col border-r border-forest-900/10 bg-white shadow-lift sm:w-[400px] dark:border-white/10 dark:bg-forest-900"
    >
      <div className="flex items-center justify-end gap-1 px-3 pt-3">
        {onFocus && <Button size="icon-sm" variant="ghost" icon={Crosshair} onClick={() => onFocus(personId)} aria-label={t('person.showInTree')} />}
        <Button size="icon-sm" variant="ghost" icon={X} onClick={onClose} aria-label={t('person.closePanel')} />
      </div>

      {loading && !data ? <div className="p-8"><Spinner /></div> : error ? <ErrorState message={error} onRetry={reload} /> : person && (
        <>
          <header className="flex items-start gap-4 px-5 pb-4">
            <PersonAvatarUpload person={person} canEdit={canEdit} onUploaded={refresh} />
            <div className="min-w-0 flex-1">
              <h2 className="text-xl leading-tight font-semibold">{fullName(person)}</h2>
              {person.maiden_name && <p className="muted text-sm">{t('person.nee', { name: person.maiden_name })}</p>}
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {relationship && <Badge tone="mint">{relationship}</Badge>}
                {isDeceased(person) && <Badge tone="gray">{t('person.deceased')}</Badge>}
              </div>
              <dl className="mt-2 space-y-0.5 text-xs">
                {(person.birth_date || person.birth_place) && (
                  <div>
                    <dt className="muted inline">{t('person.born')} </dt>
                    <dd className="inline">
                      {formatDate(person.birth_date)}
                      {person.birth_date && !isDeceased(person) && ` ${t('person.years', { count: age(person) })}`}
                      {person.birth_place && <> · <MapPin className="inline size-3" aria-hidden /> {person.birth_place}</>}
                    </dd>
                  </div>
                )}
                {(person.death_date || person.death_place) && (
                  <div>
                    <dt className="muted inline">{t('person.died')} </dt>
                    <dd className="inline">
                      {formatDate(person.death_date)}
                      {person.death_date && person.birth_date && ` ${t('person.agedAt', { count: age(person) })}`}
                      {person.death_place && <> · {person.death_place}</>}
                    </dd>
                  </div>
                )}
              </dl>
            </div>
          </header>

          <Tabs tabs={tabs} active={tab} onChange={setTab} className="border-b border-forest-900/8 px-4 pb-3 dark:border-white/10" />

          <div key={tab} className="flex-1 animate-fade-in overflow-y-auto px-5">
            {tab === 'profile' && (
              <>
                <Section title={t('person.biography')}>
                  {person.biography ? <p className="text-sm whitespace-pre-line">{person.biography}</p> : <p className="muted text-sm">{t('person.noBiography')}</p>}
                  {person.extra_info && <p className="muted mt-3 text-sm whitespace-pre-line">{person.extra_info}</p>}
                </Section>
                <Section title={t('person.closeRelatives')}><RelativesList relatives={data.relatives} onSelect={onSelect} /></Section>
                <Section title={t('person.lifeEvents')}><EventsSection person={person} events={data.events} canEdit={canEdit} onChanged={refresh} compact /></Section>
                <Section title={t('person.photosDocuments')}><PersonMedia personId={person.id} media={data.media} canEdit={canEdit} onChanged={refresh} /></Section>
              </>
            )}
            {tab === 'edit' && (
              <div className="py-5"><PersonForm key={person.updated_at} initial={personToForm(person)} onSubmit={save} onCancel={() => setTab('profile')} /></div>
            )}
            {tab === 'add' && (
              <div className="py-5"><AddRelativeForm person={person} relatives={data.relatives} onAdded={() => { reload(); setTab('profile'); }} /></div>
            )}
            {tab === 'more' && (
              <div className="space-y-2 py-5">
                <MoreAction icon={ExternalLink} label={t('person.more.openProfile')} description={t('person.more.openProfileText')} onClick={() => navigate(`/profile/person/${person.id}`)} />
                <MoreAction icon={Images} label={t('person.more.media')} description={t('person.more.mediaText', { count: data.media.length })} onClick={() => navigate(`/photos?person=${person.id}`)} />
                <MoreAction icon={Crosshair} label={t('person.more.centre')} description={t('person.more.centreText')} onClick={makeRoot} disabled={!canEdit || rootId === person.id} />
                <div className="rounded-xl border border-forest-900/8 p-3 text-sm dark:border-white/10">
                  <p className="mb-1 flex items-center gap-2 font-medium"><Activity className="size-4" aria-hidden /> {t('person.more.details')}</p>
                  <ul className="muted space-y-0.5 text-xs">
                    <li>{t('person.more.parentsPartners', { parents: data.relatives.parents.length, partners: data.relatives.partners.length })}</li>
                    <li>{t('person.more.siblings', { count: data.relatives.siblings.length })}</li>
                    <li>{t('person.more.children', { count: data.relatives.children.length })}</li>
                    <li>{t('person.more.added', { created: formatDate(person.created_at), updated: formatDate(person.updated_at) })}</li>
                  </ul>
                </div>
                {canEdit && (
                  rootId === person.id
                    ? <Alert tone="info">{t('person.more.rootNoDelete')}</Alert>
                    : <Button variant="danger-soft" icon={Trash2} className="w-full justify-center" onClick={() => setConfirmDelete(true)}>{t('person.more.delete')}</Button>
                )}
                <p className="pt-2 text-center"><Link to={`/profile/person/${person.id}`} className="text-sm font-medium text-forest-700 hover:underline dark:text-mint-300">{t('person.more.viewFull')}</Link></p>
              </div>
            )}
          </div>
        </>
      )}

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={remove}
        loading={deleting}
        title={t('person.deleteTitle')}
        message={person ? t('person.deleteMessage', { name: fullName(person) }) : ''}
      />
    </aside>
  );
}

function MoreAction({ icon: Icon, label, description, onClick, disabled }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className="flex w-full items-center gap-3 rounded-xl border border-forest-900/8 p-3 text-left transition hover:bg-mint-50 disabled:opacity-50 dark:border-white/10 dark:hover:bg-white/5">
      <span className="flex size-9 items-center justify-center rounded-lg bg-mint-100 text-forest-700 dark:bg-forest-800 dark:text-mint-300"><Icon className="size-4" aria-hidden /></span>
      <span><span className="block text-sm font-medium">{label}</span><span className="muted block text-xs">{description}</span></span>
    </button>
  );
}
