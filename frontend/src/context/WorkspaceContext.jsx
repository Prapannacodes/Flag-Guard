import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { getEnvironments, getHealth } from '../services/environmentApi.js';
import { useAuth } from './AuthContext.jsx';

const WorkspaceContext = createContext(null);

export function WorkspaceProvider({ children }) {
  const { isAuthenticated } = useAuth();
  const [health, setHealth] = useState(null);
  const [organisations, setOrganisations] = useState([]);
  const [environments, setEnvironments] = useState([]);
  const [selectedProjectId, setSelectedProjectId] = useState('all');
  const [lastSyncedAt, setLastSyncedAt] = useState(null);
  const [hasPartialFailures, setHasPartialFailures] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const inFlightRef = useRef(false);

  const refreshWorkspace = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setLoading(true);
    setError(null);

    try {
      const healthData = await getHealth();
      setHealth(healthData);

      if (isAuthenticated) {
        const envData = await getEnvironments();
        setOrganisations(envData.organisations || []);
        setEnvironments(envData.environments || []);
        setLastSyncedAt(envData.lastSyncedAt || null);
        setHasPartialFailures(Boolean(envData.hasPartialFailures));
      }
    } catch (err) {
      setError(err.message || 'Failed to synchronize Flagsmith workspace.');
    } finally {
      setLoading(false);
      inFlightRef.current = false;
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (isAuthenticated) {
      refreshWorkspace();
    } else {
      setEnvironments([]);
      setOrganisations([]);
      setLastSyncedAt(null);
      setHasPartialFailures(false);
      getHealth()
        .then(setHealth)
        .catch(() => setHealth(null));
    }
  }, [isAuthenticated, refreshWorkspace]);

  const projects = useMemo(() => {
    const map = new Map();
    for (const env of environments) {
      if (!map.has(env.projectId)) {
        map.set(env.projectId, {
          projectId: env.projectId,
          projectName: env.projectName
        });
      }
    }
    return [...map.values()];
  }, [environments]);

  const filteredEnvironments = useMemo(() => {
    if (selectedProjectId === 'all') return environments;
    return environments.filter((env) => String(env.projectId) === String(selectedProjectId));
  }, [environments, selectedProjectId]);

  const value = {
    health,
    organisations,
    projects,
    environments,
    filteredEnvironments,
    selectedProjectId,
    setSelectedProjectId,
    lastSyncedAt,
    hasPartialFailures,
    loading,
    error,
    refreshWorkspace
  };

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used inside WorkspaceProvider.');
  }
  return ctx;
}
