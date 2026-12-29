// v1.0.2 - Fixed 401 handling
import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { InteractionManager } from 'react-native';
import api from "@/services/api";
import { useAuth } from "./AuthContext";
import {
    PILOT_LOOKUP_CACHE_SPECS,
    readPilotCacheJson,
    writePilotCacheJson,
} from "@/services/encryptedCacheAdapter";

interface Project {
    _id: string;
    id: string;
    name: string;
    address?: {
        city?: string;
        location?: string;
    };
    blocks?: any[];
}

interface ProjectContextType {
    projects: Project[];
    loading: boolean;
    refreshProjects: () => Promise<void>;
    findProject: (id: string) => Project | undefined;
}

const ProjectContext = createContext<ProjectContextType | undefined>(undefined);

export const ProjectProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [projects, setProjects] = useState<Project[]>([]);
    const [projectIndex, setProjectIndex] = useState<Map<string, Project>>(new Map());
    const [loading, setLoading] = useState(true);
    const { isAuthenticated, user, sessionGeneration, lastCacheCleanup } = useAuth();
    const userId = user?._id || user?.id ? String(user._id || user.id) : null;
    const cleanupUncertain = lastCacheCleanup?.success === false;
    const inFlightRef = useRef(false);

    const refreshProjects = useCallback(async () => {
        if (!isAuthenticated || !userId) {
            setProjects([]);
            setProjectIndex(new Map());
            setLoading(false);
            return;
        }
        if (inFlightRef.current) return;
        inFlightRef.current = true;
        let hydratedFromCache = false;
        const pilotSession = { isAuthenticated, userId, sessionGeneration, cleanupUncertain };

        // 1. Strict post-auth encrypted cache read
        try {
            const cachedRes = await readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.projects, pilotSession);
            if (Array.isArray(cachedRes.value)) {
                const parsed = cachedRes.value;
                setProjects(parsed);
                const index = new Map<string, Project>();
                parsed.forEach((p: Project) => {
                    if (p && p._id) index.set(p._id, p);
                    if (p && p.id) index.set(p.id, p);
                });
                setProjectIndex(index);
                setLoading(false);
                hydratedFromCache = true;
            }
        } catch (e) { console.warn("[ProjectContext] Cache read failed", e); }

        if (hydratedFromCache) {
            await new Promise<void>((resolve) => {
                if (typeof InteractionManager?.runAfterInteractions === 'function') {
                    InteractionManager.runAfterInteractions(() => resolve());
                } else {
                    resolve();
                }
            });
        }

        try {
            const res = await api.get('/projects', {
                params: { limit: 500, view: 'compact', includeFacets: false }
            });
            const data = res.data?.records || res.data?.data || (Array.isArray(res.data) ? res.data : []);

            if (Array.isArray(data)) {
                setProjects(data);
                writePilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.projects, data, pilotSession).catch(() => {});
                
                const index = new Map<string, Project>();
                data.forEach((p: Project) => {
                    if (p && p._id) index.set(p._id, p);
                    if (p && p.id) index.set(p.id, p);
                });
                setProjectIndex(index);
            }
        } catch (error: any) {
            if (
                error?.response?.status === 401 ||
                error?.message === 'SESSION_EXPIRED' ||
                error?.code === 'SESSION_EXPIRED'
            ) {
                console.warn('[ProjectContext] Session expired or unauthorized. Global handler will manage logout.');
            } else {
                console.error('[ProjectContext] Failed to fetch projects:', error.message || error);
            }
        } finally {
            inFlightRef.current = false;
            setLoading(false);
        }
    }, [isAuthenticated, userId, sessionGeneration, cleanupUncertain]);

    useEffect(() => {
        refreshProjects();
    }, [refreshProjects]);

    const findProject = useCallback((id: string) => {
        return projectIndex.get(id);
    }, [projectIndex]);

    const contextValue = useMemo(
        () => ({ projects, loading, refreshProjects, findProject }),
        [projects, loading, refreshProjects, findProject]
    );

    return (
        <ProjectContext.Provider value={contextValue}>
            {children}
        </ProjectContext.Provider>
    );
};

export const useProjects = () => {
    const context = useContext(ProjectContext);
    if (!context) {
        throw new Error('useProjects must be used within a ProjectProvider');
    }
    return context;
};
