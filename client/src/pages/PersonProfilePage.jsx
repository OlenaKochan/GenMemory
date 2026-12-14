import { ArrowLeft, CalendarDays, FileText, Images, MapPin, Network, Pencil, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Page } from '../components/layout/AppLayout.jsx';
import { EventsSection } from '../components/person/Events.jsx';
import { PersonAvatarUpload } from '../components/person/PersonProfilePanel.jsx';
import { PersonForm, personToForm } from '../components/person/PersonForms.jsx';
import { PersonMedia, RelativesList } from '../components/person/PersonSections.jsx';
import { Badge, Button, Card, ErrorState, Modal, PageLoader } from '../components/ui/index.js';
import { useToast } from '../context/ToastContext.jsx';
import { useTree } from '../context/TreeContext.jsx';
import { usePerson } from '../components/person/PersonSections.jsx';
import { api } from '../lib/api.js';
import { useI18n } from '../i18n/index.jsx';
import { age, emptyToNull, formatDate, fullName, genderLabel, isDeceased } from '../lib/format.js';
import { rememberVisit } from '../lib/format.js';

/** Full-page profile: /profile/person/:id */
export default function PersonProfilePage() {
  const { id } = useParams();
  const personId = Number(id);
  const navigate = useNavigate();
  const toast = useToast();
  const { treeId, setTreeId, relationshipOf, reloadGraph } = useTree();
  const { t } = useI18n();
  const { data, loading, error, reload } = usePerson(personId);
  const [editing, setEditing] = useState(false);
  const person = data?.person;
  const canEdit = data?.role === 'owner' || data?.role === 'editor';

  // Opening a link to a person in another tree switches the current tree.
  useEffect(() => {
    if (person && person.tree_id !== treeId) setTreeId(person.tree_id);
  }, [person, treeId, setTreeId]);

  useEffect(() => {
    if (person) rememberVisit(`/profile/person/${person.id}`, 'person.lastVisit', { name: fullName(person) });
  }, [person]);

  if (loading && !data) return <PageLoader label={t('person.loading')} />;
  if (error) return <Page><div className="card"><ErrorState message={error} onRetry={reload} /></div></Page>;
  if (!person) return null;

  const refresh = () => Promise.all([reload(), reloadGraph()]);
  const relationship = relationshipOf(person.id);
  const save = async (form) => {
    await api.patch(`/persons/${person.id}`, emptyToNull(form));
    toast.success(t('person.profileSaved'));
    setEditing(false);
    refresh();
  };

  const facts = [
    [t('personForm.gender'), genderLabel(person.gender)],
    [t('personForm.birthDate'), [formatDate(person.birth_date), person.birth_place].filter(Boolean).join(', ')],
    [t('personForm.deathDate'), [formatDate(person.death_date), person.death_place].filter(Boolean).join(', ')],
    [t('person.age'), person.birth_date ? t(isDeceased(person) ? 'person.ageAtDeath' : 'person.ageYears', { count: age(person) }) : ''],
    [t('person.maidenName'), person.maiden_name],
  ].filter(([, v]) => v);

  return (
    <Page>
      <button type="button" onClick={() => navigate(-1)} className="muted mb-4 inline-flex items-center gap-1.5 text-sm hover:text-forest-800">
        <ArrowLeft className="size-4" aria-hidden /> {t('common.back')}
      </button>

      <section className="card relative mb-6 overflow-hidden">
        <div className="h-28 bg-gradient-to-r from-forest-700 via-forest-600 to-mint-400" aria-hidden />
        <div className="flex flex-wrap items-end gap-5 px-6 pb-6">
          <div className="-mt-14 rounded-full bg-white p-1.5 dark:bg-forest-900">
            <PersonAvatarUpload person={person} size="xl" canEdit={canEdit} onUploaded={refresh} />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-3xl font-semibold">{fullName(person)}</h1>
            {person.maiden_name && <p className="muted">{t('person.nee', { name: person.maiden_name })}</p>}
            <div className="mt-2 flex flex-wrap gap-2">
              {relationship && <Badge tone="mint">{relationship}</Badge>}
              {isDeceased(person) && <Badge tone="gray">{t('person.deceased')}</Badge>}
              {person.birth_place && <Badge tone="cream"><MapPin className="size-3" aria-hidden /> {person.birth_place}</Badge>}
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" icon={Network} onClick={() => navigate(`/tree?person=${person.id}`)}>{t('person.showInTree')}</Button>
            {canEdit && <Button icon={Pencil} onClick={() => setEditing(true)}>{t('common.edit')}</Button>}
          </div>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title={t('person.biography')}>
            {person.biography ? <p className="leading-relaxed whitespace-pre-line">{person.biography}</p> : <p className="muted text-sm">{t(canEdit ? 'person.noBiographyEdit' : 'person.noBiography')}</p>}
            {person.extra_info && <p className="muted mt-4 text-sm whitespace-pre-line">{person.extra_info}</p>}
          </Card>
          <Card title={<span className="inline-flex items-center gap-2"><CalendarDays className="size-4" aria-hidden /> {t('person.timeline')}</span>}>
            <EventsSection person={person} events={data.events} canEdit={canEdit} onChanged={refresh} />
          </Card>
          <Card title={<span className="inline-flex items-center gap-2"><Images className="size-4" aria-hidden /> {t('nav.photos')}</span>} action={<Link to={`/photos?person=${person.id}`} className="text-sm font-medium text-forest-700 hover:underline dark:text-mint-300">{t('person.openInGallery')}</Link>}>
            <PersonMedia personId={person.id} media={data.media} canEdit={canEdit} onChanged={refresh} only="photos" />
          </Card>
        </div>
        <div className="space-y-6">
          <Card title={t('person.facts')}>
            <dl className="space-y-2.5 text-sm">
              {facts.map(([k, v]) => <div key={k} className="flex justify-between gap-4"><dt className="muted">{k}</dt><dd className="text-right">{v}</dd></div>)}
            </dl>
          </Card>
          <Card title={<span className="inline-flex items-center gap-2"><Users className="size-4" aria-hidden /> {t('person.relatives_')}</span>}>
            <RelativesList relatives={data.relatives} onSelect={(pid) => navigate(`/profile/person/${pid}`)} />
          </Card>
          <Card title={<span className="inline-flex items-center gap-2"><FileText className="size-4" aria-hidden /> {t('person.documents')}</span>}>
            <PersonMedia personId={person.id} media={data.media} canEdit={canEdit} onChanged={refresh} only="documents" />
          </Card>
        </div>
      </div>

      <Modal open={editing} onClose={() => setEditing(false)} title={t('person.editTitle', { name: fullName(person) })} size="lg">
        <PersonForm key={person.updated_at} initial={personToForm(person)} onSubmit={save} onCancel={() => setEditing(false)} />
      </Modal>
    </Page>
  );
}
