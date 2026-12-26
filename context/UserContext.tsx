import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { InteractionManager } from 'react-native';
import api from "@/services/api";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useAuth } from "./AuthContext";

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
    const { isAuthenticated } = useAuth();
    const inFlightRef = useRef(false);

    const refreshUsers = useCallback(async () => {
        if (inFlightRef.current) return;
        inFlightRef.current = true;
        let hydratedFromCache = false;
        // 1. Try to load from cache first
        try {
            const [cachedUsers, cachedTeams] = await Promise.all([
                AsyncStorage.getItem("@cache_users"),
                AsyncStorage.getItem("@cache_teams")
            ]);

            if (cachedUsers) {
                const parsedUsers = JSON.parse(cachedUsers);
                if (Array.isArray(parsedUsers)) {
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
            }
            if (cachedTeams) {
                const parsedTeams = JSON.parse(cachedTeams);
                if (Array.isArray(parsedTeams)) {
                    setTeams(parsedTeams);
                    const newTIndex = new Map<string, any>();
                    parsedTeams.forEach((t: any) => {
                        if (t && t._id) newTIndex.set(t._id, t);
                        if (t && t.id) newTIndex.set(t.id, t);
                    });
                    setTeamIndex(newTIndex);
                }
            }
        } catch (e) { console.warn("[UserContext] Cache read failed", e); }

        if (!isAuthenticated) {
            inFlightRef.current = false;
            setLoading(false);
            return;
        }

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
                    AsyncStorage.setItem("@cache_users", JSON.stringify(userData)).catch(() => {});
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
                    AsyncStorage.setItem("@cache_teams", JSON.stringify(teamData)).catch(() => {});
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
    }, [isAuthenticated]);

    useEffect(() => {
        refreshUsers();
    }, [refreshUsers]);

    const findUser = useCallback((id: string) => {
        return userIndex.get(id);
    }, [userIndex]);

    const findTeam = useCallback((id: string) => {
        return teamIndex.get(id);
    }, [teamIndex]);

    return (
        <UserContext.Provider value={{ users, teams, userIndex, teamIndex, loading, findUser, findTeam, refreshUsers }}>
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
