import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { InteractionManager } from 'react-native';
import api from "@/services/api";
import { useAuth } from "./AuthContext";
import {
    PILOT_LOOKUP_CACHE_SPECS,
    readPilotCacheJson,
    writePilotCacheJson,
} from "@/services/encryptedCacheAdapter";

interface User {
    _id: string;
    id: string;
    fullName: string;
    name: string;
    email: string;
    teams?: string[];
    team?: string; // Keep for backward compatibility
}

interface UserContextType {
    users: User[];
    teams: any[];
    userIndex: Map<string, User>;
    teamIndex: Map<string, any>;
    loading: boolean;
    findUser: (id: string) => User | undefined;
    findTeam: (id: string) => any | undefined;
    refreshUsers: () => Promise<void>;
}

const UserContext = createContext<UserContextType | undefined>(undefined);

export const UserProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [users, setUsers] = useState<User[]>([]);
    const [teams, setTeams] = useState<any[]>([]);
    const [userIndex, setUserIndex] = useState<Map<string, User>>(new Map());
    const [teamIndex, setTeamIndex] = useState<Map<string, any>>(new Map());
    const [loading, setLoading] = useState(true);
    const { isAuthenticated, user, sessionGeneration, lastCacheCleanup } = useAuth();
    const userId = user?._id || user?.id ? String(user._id || user.id) : null;
    const cleanupUncertain = lastCacheCleanup?.success === false;
    const inFlightRef = useRef(false);

    const refreshUsers = useCallback(async () => {
        if (!isAuthenticated || !userId) {
            setUsers([]);
            setTeams([]);
            setUserIndex(new Map());
            setTeamIndex(new Map());
            setLoading(false);
            return;
        }
        if (inFlightRef.current) return;
        inFlightRef.current = true;
        let hydratedFromCache = false;
        const pilotSession = { isAuthenticated, userId, sessionGeneration, cleanupUncertain };

        // 1. Strict post-auth encrypted cache read
        try {
            const [cachedUsersRes, cachedTeamsRes] = await Promise.all([
                readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.users, pilotSession),
                readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.teams, pilotSession),
            ]);

            if (Array.isArray(cachedUsersRes.value)) {
                const parsedUsers = cachedUsersRes.value;
                setUsers(parsedUsers);
                const newUIndex = new Map<string, User>();
                parsedUsers.forEach((u: User) => {
                    if (u && u._id) newUIndex.set(u._id, u);
                    if (u && u.id) newUIndex.set(u.id, u);
                });
                setUserIndex(newUIndex);
                setLoading(false);
                hydratedFromCache = true;
            }
            if (Array.isArray(cachedTeamsRes.value)) {
                const parsedTeams = cachedTeamsRes.value;
                setTeams(parsedTeams);
                const newTIndex = new Map<string, any>();
                parsedTeams.forEach((t: any) => {
                    if (t && t._id) newTIndex.set(t._id, t);
                    if (t && t.id) newTIndex.set(t.id, t);
                });
                setTeamIndex(newTIndex);
            }
        } catch (e) { console.warn("[UserContext] Cache read failed", e); }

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
            const [usersRes, teamsRes] = await Promise.all([
                api.get('/users', { params: { limit: 1000 } }).catch(() => null),
                api.get('/teams', { params: { limit: 100 } }).catch(() => null)
            ]);

            if (usersRes?.data) {
                const userData = usersRes.data?.records || usersRes.data?.data || (Array.isArray(usersRes.data) ? usersRes.data : []);
                if (Array.isArray(userData)) {
                    setUsers(userData);
                    writePilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.users, userData, pilotSession).catch(() => {});
                    const newUIndex = new Map<string, User>();
                    userData.forEach(u => {
                        if (u && u._id) newUIndex.set(u._id, u);
                        if (u && u.id) newUIndex.set(u.id, u);
                    });
                    setUserIndex(newUIndex);
                }
            }

            if (teamsRes?.data) {
                const teamData = teamsRes.data?.records || teamsRes.data?.data || (Array.isArray(teamsRes.data) ? teamsRes.data : []);
                if (Array.isArray(teamData)) {
                    setTeams(teamData);
                    writePilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.teams, teamData, pilotSession).catch(() => {});
                    const newTIndex = new Map<string, any>();
                    teamData.forEach(t => {
                        if (t && t._id) newTIndex.set(t._id, t);
                        if (t && t.id) newTIndex.set(t.id, t);
                    });
                    setTeamIndex(newTIndex);
                }
            }
        } catch (error: any) {
            if (
                error?.response?.status === 401 ||
                error?.message === 'SESSION_EXPIRED' ||
                error?.code === 'SESSION_EXPIRED'
            ) {
                console.warn('[UserContext] Session expired or unauthorized. Global handler will manage logout.');
            } else {
                console.error('[UserContext] Failed to fetch users/teams:', error);
            }
        } finally {
            inFlightRef.current = false;
            setLoading(false);
        }
    }, [isAuthenticated, userId, sessionGeneration, cleanupUncertain]);

    useEffect(() => {
        refreshUsers();
    }, [refreshUsers]);

    const findUser = useCallback((id: string) => {
        return userIndex.get(id);
    }, [userIndex]);

    const findTeam = useCallback((id: string) => {
        return teamIndex.get(id);
    }, [teamIndex]);

    const contextValue = useMemo(
        () => ({ users, teams, userIndex, teamIndex, loading, findUser, findTeam, refreshUsers }),
        [users, teams, userIndex, teamIndex, loading, findUser, findTeam, refreshUsers]
    );

    return (
        <UserContext.Provider value={contextValue}>
            {children}
        </UserContext.Provider>
    );
};

const EMPTY_USER_CONTEXT: UserContextType = {
    users: [],
    teams: [],
    userIndex: new Map(),
    teamIndex: new Map(),
    loading: false,
    findUser: () => undefined,
    findTeam: () => undefined,
    refreshUsers: async () => {},
};

export const useUsers = () => {
    const context = useContext(UserContext);
    return context ?? EMPTY_USER_CONTEXT;
};
