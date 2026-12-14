// Current family tree: the list of trees, the selected tree, its people/relations graph,
// and the user's personal tree-view settings. (The open person lives in the URL: /tree?person=ID.)
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { buildFamilyIndex, makeRelationshipLabeller } from '../lib/kinship.js';
import { useI18n } from '../i18n/index.jsx';
import { useAuth } from './AuthContext.jsx';

const TreeContext = createContext(null);
const CURRENT_TREE_KEY = 'genmemory.currentTree';

export const DEFAULT_TREE_SETTINGS = {
  showPhotos: true,
  showDates: true,
  showEventIcons: false,
  showBirthdays: true,
  showAnniversaries: false,
  showDeceased: true,
  showEditButtons: true,
  showRelationship: true,
  showBioPreview: false,
  showFacts: false,
  generations: 3,
  viewMode: 'tree',
};

export function TreeProvider({ children }) {
  const { user } = useAuth();
  const { t } = useI18n();
  const [trees, setTrees] = useState(null);
  const [treesFailed, setTreesFailed] = useState(false);
  // The selected tree is only UI state (remembered per user in this browser). It decides which
  // tree's data is shown; it never changes the user's memberships in other trees.
  const storageKey = user ? `${CURRENT_TREE_KEY}.${user.id}` : null;
  const [treeId, setTreeIdState] = useState(null);
  const [tree, setTree] = useState(null);
  const [graph, setGraph] = useState({ persons: [], relations: [] });
  const [graphLoading, setGraphLoading] = useState(false);
  const [error, setError] = useState('');
  const [settings, setSettings] = useState(DEFAULT_TREE_SETTINGS);

  const setTreeId = useCallback((id) => {
    setTreeIdState(id);
    if (!storageKey) return;
    try {
      if (id) localStorage.setItem(storageKey, String(id));
      else localStorage.removeItem(storageKey);
    } catch { /* storage unavailable: selection just isn't remembered */ }
  }, [storageKey]);

  // Restore this user's last selected tree when they log in.
  useEffect(() => {
    if (!storageKey) { setTreeIdState(null); return; }
    try {
      setTreeIdState(Number(localStorage.getItem(storageKey)) || null);
    } catch {
      setTreeIdState(null);
    }
  }, [storageKey]);

  /** Refreshes the list of trees the user can access (does not change the selected tree). */
  const loadTrees = useCallback(async () => {
    try {
      const { trees } = await api.get('/trees');
      setTrees(trees);
      setTreesFailed(false);
      return trees;
    } catch (e) {
      // Keep whatever we had: a network error must not look like "you have no trees".
      setError(e.message);
      setTreesFailed(true);
      setTrees((current) => current ?? []);
      return null;
    }
  }, []);

  const userId = user?.id;
  useEffect(() => {
    if (userId) loadTrees();
    else { setTrees(null); setTree(null); }
  }, [userId, loadTrees]);

  // Pick a valid current tree once the list is loaded (own trees come first in the list).
  useEffect(() => {
    if (!trees || treesFailed) return;
    if (trees.length === 0) { if (treeId) setTreeId(null); return; }
    if (!trees.some((t) => t.id === treeId)) setTreeId(trees[0].id);
  }, [trees, treesFailed, treeId, setTreeId]);

  const reloadGraph = useCallback(async () => {
    if (!treeId) return;
    const data = await api.get(`/trees/${treeId}/graph`);
    setGraph(data);
  }, [treeId]);

  const reloadTree = useCallback(async () => {
    if (!treeId) return;
    const { tree } = await api.get(`/trees/${treeId}`);
    setTree(tree);
    setSettings({ ...DEFAULT_TREE_SETTINGS, ...tree.tree_settings });
  }, [treeId]);

  useEffect(() => {
    if (!treeId || !user) { setTree(null); setGraph({ persons: [], relations: [] }); return; }
    let cancelled = false;
    setGraphLoading(true);
    setError('');
    Promise.all([api.get(`/trees/${treeId}`), api.get(`/trees/${treeId}/graph`)])
      .then(([{ tree }, graphData]) => {
        if (cancelled) return;
        setTree(tree);
        setSettings({ ...DEFAULT_TREE_SETTINGS, ...tree.tree_settings });
        setGraph(graphData);
      })
      .catch((e) => !cancelled && setError(e.message))
      .finally(() => !cancelled && setGraphLoading(false));
    return () => { cancelled = true; };
  }, [treeId, user]);

  /** Saves personal settings optimistically. */
  const updateSettings = useCallback((patch) => {
    setSettings((s) => ({ ...s, ...patch }));
    if (treeId) api.put(`/trees/${treeId}/settings`, patch).catch(() => {});
  }, [treeId]);

  const createTree = useCallback(async (name, description) => {
    const { tree } = await api.post('/trees', { name, description });
    await loadTrees();
    setTreeId(tree.id);
    return tree;
  }, [loadTrees, setTreeId]);

  const index = useMemo(() => buildFamilyIndex(graph.persons, graph.relations), [graph]);
  const rootId = tree?.root_person_id ?? null;
  const myPersonId = tree?.my_person_id ?? null;
  // personId → translated relationship to the root ("Мати", "Cousin", "Ви" / "You" for the root).
  const relationshipOf = useMemo(() => {
    const label = makeRelationshipLabeller(index, rootId, t);
    const self = t(rootId === myPersonId ? 'relationship.self' : 'relationship.root');
    return (id) => {
      const value = label(id);
      return value === 'self' ? self : value;
    };
  }, [index, rootId, myPersonId, t]);

  const role = tree?.role ?? null;
  const value = useMemo(() => ({
    trees, loadTrees, treeId, setTreeId, tree, reloadTree, createTree,
    graph, index, reloadGraph, graphLoading, error,
    rootId, myPersonId, relationshipOf,
    role, canEdit: role === 'owner' || role === 'editor', isOwner: role === 'owner',
    settings, updateSettings,
  }), [trees, loadTrees, treeId, setTreeId, tree, reloadTree, createTree, graph, index, reloadGraph,
    graphLoading, error, rootId, myPersonId, relationshipOf, role, settings, updateSettings]);

  return <TreeContext.Provider value={value}>{children}</TreeContext.Provider>;
}

export const useTree = () => useContext(TreeContext);
