// Incoming invitations for the logged-in user (shown in the bell).
// Accepting adds access to one more tree; the currently selected tree does not change.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { useAuth } from './AuthContext.jsx';
import { useTree } from './TreeContext.jsx';

const InvitationsContext = createContext(null);
const REFRESH_MS = 60_000;

export function InvitationsProvider({ children }) {
  const { user } = useAuth();
  const { loadTrees } = useTree();
  const [invitations, setInvitations] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const userId = user?.id;

  const reload = useCallback(async () => {
    try {
      const { invitations } = await api.get('/invitations/incoming');
      setInvitations(invitations);
    } catch {
      // A failed refresh keeps the last known list; the next refresh tries again.
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (!userId) { setInvitations([]); setLoaded(false); return undefined; }
    reload();
    const timer = setInterval(reload, REFRESH_MS);
    return () => clearInterval(timer);
  }, [userId, reload]);

  const accept = useCallback(async (id) => {
    const result = await api.post(`/invitations/${id}/accept`);
    setInvitations((list) => list.filter((i) => i.id !== id));
    await loadTrees(); // the new tree appears in the switcher; the active tree stays the same
    return result;
  }, [loadTrees]);

  const decline = useCallback(async (id) => {
    await api.post(`/invitations/${id}/decline`);
    setInvitations((list) => list.filter((i) => i.id !== id));
  }, []);

  const value = useMemo(() => ({ invitations, loaded, reload, accept, decline }), [invitations, loaded, reload, accept, decline]);
  return <InvitationsContext.Provider value={value}>{children}</InvitationsContext.Provider>;
}

export const useInvitations = () => useContext(InvitationsContext);
