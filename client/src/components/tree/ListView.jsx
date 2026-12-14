import { ArrowDown, ArrowUp, CalendarDays, Images, Pencil, UserRound } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../../i18n/index.jsx';
import { formatDate, fullName, genderLabel, genderOptions, isDeceased } from '../../lib/format.js';
import { Avatar, Button, EmptyState } from '../ui/index.js';

const PAGE_SIZE = 25;
const COLUMNS = ['name', 'gender', 'birth', 'death', 'relationship', 'events', 'photos'];

const sortValue = (p, key, rel) => ({
  name: `${p.last_name ?? ''} ${p.first_name}`.toLowerCase(),
  gender: p.gender,
  birth: p.birth_date || '9999',
  death: p.death_date || '9999',
  relationship: rel || 'zzz',
  events: p.event_count,
  photos: p.photo_count,
}[key]);

/** All people in a sortable, filterable, paginated table. */
export function ListView({ persons, relationshipOf, selectedId, onSelect, onEdit, canEdit, focusRequest }) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [gender, setGender] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState({ key: 'birth', dir: 1 });
  const [page, setPage] = useState(1);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return persons
      .filter((p) => !q || `${p.first_name} ${p.last_name ?? ''} ${p.maiden_name ?? ''} ${p.birth_place ?? ''}`.toLowerCase().includes(q))
      .filter((p) => !gender || p.gender === gender)
      .filter((p) => !status || (status === 'deceased' ? isDeceased(p) : !isDeceased(p)))
      .map((p) => ({ person: p, relationship: relationshipOf(p.id) }))
      .sort((a, b) => {
        const va = sortValue(a.person, sort.key, a.relationship);
        const vb = sortValue(b.person, sort.key, b.relationship);
        return (va < vb ? -1 : va > vb ? 1 : 0) * sort.dir;
      });
  }, [persons, query, gender, status, sort, relationshipOf]);

  useEffect(() => setPage(1), [query, gender, status]);

  // Search from the toolbar jumps to the page that contains the person.
  useEffect(() => {
    if (!focusRequest) return;
    const i = rows.findIndex((r) => r.person.id === focusRequest.id);
    if (i >= 0) setPage(Math.floor(i / PAGE_SIZE) + 1);
  }, [focusRequest]); // eslint-disable-line react-hooks/exhaustive-deps

  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const visible = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const toggleSort = (key) => setSort((s) => ({ key, dir: s.key === key ? -s.dir : 1 }));

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-forest-900/8 p-3 dark:border-white/10">
        <input type="search" className="input max-w-xs py-2" placeholder={t('list.filter')} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t('list.filterLabel')} />
        <select className="input w-auto py-2" value={gender} onChange={(e) => setGender(e.target.value)} aria-label={t('list.genderFilter')}>
          <option value="">{t('list.allGenders')}</option>
          {genderOptions().map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <select className="input w-auto py-2" value={status} onChange={(e) => setStatus(e.target.value)} aria-label={t('list.statusFilter')}>
          <option value="">{t('list.livingAndDeceased')}</option>
          <option value="living">{t('list.living')}</option>
          <option value="deceased">{t('list.deceased')}</option>
        </select>
        <p className="muted ml-auto text-sm">{t('list.showing', { from: visible.length ? (page - 1) * PAGE_SIZE + 1 : 0, to: (page - 1) * PAGE_SIZE + visible.length, total: rows.length })}</p>
      </div>

      <div className="flex-1 overflow-auto">
        {rows.length === 0 ? <EmptyState icon={UserRound} title={t('list.noMatch')} message={t('list.noMatchText')} /> : (
          <table className="w-full min-w-[760px] text-sm">
            <thead className="sticky top-0 z-10 bg-cream-50 text-left dark:bg-forest-900">
              <tr>
                {COLUMNS.map((key) => (
                  <th key={key} scope="col" className="px-4 py-3 font-medium whitespace-nowrap" aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
                    <button type="button" onClick={() => toggleSort(key)} className="inline-flex items-center gap-1 hover:text-forest-700">
                      {t(`list.columns.${key}`)}
                      {sort.key === key && (sort.dir === 1 ? <ArrowUp className="size-3.5" aria-hidden /> : <ArrowDown className="size-3.5" aria-hidden />)}
                    </button>
                  </th>
                ))}
                <th scope="col" className="px-4 py-3"><span className="sr-only">{t('list.columns.actions')}</span></th>
              </tr>
            </thead>
            <tbody>
              {visible.map(({ person: p, relationship }) => (
                <tr
                  key={p.id}
                  onClick={() => onSelect(p.id)}
                  className={`cursor-pointer border-t border-forest-900/6 transition-colors hover:bg-mint-50 dark:border-white/5 dark:hover:bg-white/5
                    ${selectedId === p.id ? 'bg-mint-50 shadow-[inset_3px_0_0] shadow-forest-600 dark:bg-white/5' : ''}`}
                >
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-3">
                      <Avatar person={p} size="sm" />
                      <div>
                        <p className="font-medium whitespace-nowrap">{fullName(p)}</p>
                        {p.maiden_name && <p className="muted text-xs">{t('list.nee', { name: p.maiden_name })}</p>}
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-2.5">{genderLabel(p.gender)}</td>
                  <td className="px-4 py-2.5 whitespace-nowrap">{formatDate(p.birth_date)}<span className="muted block text-xs">{p.birth_place}</span></td>
                  <td className="px-4 py-2.5 whitespace-nowrap">{formatDate(p.death_date) || (isDeceased(p) ? t('date.deceased') : '')}</td>
                  <td className="px-4 py-2.5 text-forest-700 dark:text-mint-300">{relationship}</td>
                  <td className="px-4 py-2.5"><span className="inline-flex items-center gap-1"><CalendarDays className="size-3.5 text-forest-500" aria-hidden />{p.event_count}</span></td>
                  <td className="px-4 py-2.5"><span className="inline-flex items-center gap-1"><Images className="size-3.5 text-forest-500" aria-hidden />{p.photo_count}</span></td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                    <Link to={`/profile/person/${p.id}`} className="mr-1 rounded-lg px-2 py-1 text-xs font-medium text-forest-700 hover:bg-forest-100 dark:text-mint-300">{t('list.profile')}</Link>
                    {canEdit && <Button size="icon-sm" variant="ghost" icon={Pencil} onClick={() => onEdit(p.id)} aria-label={t('tree.editPerson', { name: fullName(p) })} />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {pages > 1 && (
        <nav aria-label={t('list.pagination')} className="flex items-center justify-center gap-2 border-t border-forest-900/8 p-3 dark:border-white/10">
          <Button size="sm" variant="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>{t('common.previous')}</Button>
          <span className="text-sm">{t('common.page', { page, pages })}</span>
          <Button size="sm" variant="secondary" disabled={page === pages} onClick={() => setPage(page + 1)}>{t('common.next')}</Button>
        </nav>
      )}
    </div>
  );
}
