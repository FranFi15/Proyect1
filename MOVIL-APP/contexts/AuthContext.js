import React, { createContext, useState, useContext, useEffect, useCallback, useMemo } from 'react';
import authService from '../services/authService';
import notificationService from '../services/notificationService';
import AsyncStorage from '@react-native-async-storage/async-storage';
import apiClient from '../services/apiClient';
import { useRouter } from 'expo-router'; 
import { registerSessionExpiredHandler } from '../services/sessionEvent';
import { getAvailableViews, resolveActiveView } from '../utils/roleViews';

export const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
    const [user, setUser] = useState(null);
    const [clientId, setClientId] = useState(null);
    const [gymName, setGymName] = useState(null);
    const [gymLogo, setGymLogo] = useState(null);
    const [gymColor, setGymColor] = useState('#150224'); // Color por defecto
    const [loading, setLoading] = useState(true);

    const [sessionAlertVisible, setSessionAlertVisible] = useState(false);
    // Saved view preference per user: { userId, view }. Only trusted when userId matches the current user.
    const [viewPref, setViewPref] = useState({ userId: null, view: null });
    const router = useRouter();

    const userId = user?._id;

    useEffect(() => {
        if (!userId) return undefined;
        let cancelled = false;
        AsyncStorage.getItem(`activeView:${userId}`)
            .catch(() => null)
            .then((stored) => {
                if (!cancelled) setViewPref({ userId, view: stored });
            });
        return () => { cancelled = true; };
    }, [userId]);

    const viewPrefLoaded = !userId || viewPref.userId === userId;
    const preferredView = viewPref.userId === userId ? viewPref.view : null;

    const activeView = useMemo(
        () => (user ? resolveActiveView(user.roles, preferredView) : null),
        [user, preferredView]
    );
    const availableViews = useMemo(() => getAvailableViews(user?.roles), [user?.roles]);

    const setActiveView = useCallback(async (view) => {
        if (!userId) return;
        setViewPref({ userId, view });
        try {
            await AsyncStorage.setItem(`activeView:${userId}`, view);
        } catch (e) {
            console.log('No se pudo guardar la vista activa', e?.message || e);
        }
    }, [userId]);

    
    const refreshSessionToken = async (currentUser) => {
        try {
            // Asegurarnos de que el token actual esté en los headers para la petición
            if (currentUser && currentUser.token) {
                apiClient.defaults.headers.common['Authorization'] = `Bearer ${currentUser.token}`;
            }
            
            const response = await apiClient.get('/auth/refresh-token');
            
            if (response.data && response.data.token) {
                const newToken = response.data.token;
                
                // Actualizamos el objeto user local y en AsyncStorage
                const updatedUser = { ...currentUser, token: newToken };
                setUser(updatedUser);
                await AsyncStorage.setItem('user', JSON.stringify(updatedUser));
                
                // Actualizamos los headers de Axios para futuras peticiones
                apiClient.defaults.headers.common['Authorization'] = `Bearer ${newToken}`;
                
                console.log("Token actualizado silenciosamente (Sesión extendida)");
            }
        } catch (error) {
            console.log("No se pudo refrescar el token silenciosamente. Se usará el actual.", error.message);
            // Si falla (ej: sin internet), no hacemos nada, el usuario sigue con su token actual.
            // Si el token actual ya está vencido, la primera petición real que haga tirará error 401
            // y activará el modal de sesión expirada.
        }
    };

    useEffect(() => {
        const checkInitialState = async () => {
            try {
                const storedClientId = await AsyncStorage.getItem('clientId');
                const storedGymName = await AsyncStorage.getItem('gymName');
                const storedGymLogo = await AsyncStorage.getItem('gymLogo');
                const storedGymColor = await AsyncStorage.getItem('gymColor');
                const storedUser = await authService.getCurrentUser();

                if (storedGymName) setGymName(storedGymName);
                if (storedGymLogo) setGymLogo(storedGymLogo);
                if (storedGymColor) setGymColor(storedGymColor);


                if (storedClientId) {
                    setClientId(storedClientId);
                    apiClient.defaults.headers.common['x-client-id'] = storedClientId;
                }
                
                if (storedUser) {
                    setUser(storedUser);
                    // Extend session, then refresh profile so fields like qrIngresoUrl are current.
                    await refreshSessionToken(storedUser);
                    try {
                        const updatedUserData = await authService.getMe();
                        if (updatedUserData) {
                            setUser(updatedUserData);
                        }
                    } catch (e) {
                        console.log('No se pudo refrescar el perfil al iniciar:', e?.message || e);
                    }

                    try { 
                        await notificationService.registerForPushNotificationsAsync(); 
                    } catch(e) { console.log("No se pudo registrar notificaciones", e) }
                }
            } catch (e) {
                console.error("No se pudo verificar el estado inicial", e);
            } finally {
                setLoading(false);
            }
        };
        checkInitialState();
    }, []);

    const setGymContext = async (data) => {
        try {
            await AsyncStorage.setItem('clientId', data.clientId);
            await AsyncStorage.setItem('gymName', data.gymName);
            await AsyncStorage.setItem('gymLogo', data.logoUrl || '');
            await AsyncStorage.setItem('gymColor', data.primaryColor || '#4e4e4eff'); 
            
            setClientId(data.clientId);
            setGymName(data.gymName);
            setGymLogo(data.logoUrl || '');
            setGymColor(data.primaryColor || '#818181ff'); 

            apiClient.defaults.headers.common['x-client-id'] = data.clientId;
            apiClient.defaults.headers.common['x-gym-domain'] = data.urlIdentifier;
            return data;
        } catch (error) {
            console.error("Error guardando el contexto del gym", error);
            throw error;
        }
    };

   const login = async (credentials) => {
        const userDataFromServer = await authService.login(credentials);
        if (userDataFromServer && userDataFromServer.token) {
            setUser(userDataFromServer);
            await AsyncStorage.setItem('user', JSON.stringify(userDataFromServer));
        
            try { 
                await notificationService.registerForPushNotificationsAsync(); 
            } catch(e) { console.log("No se pudo registrar notificaciones", e) }
            
        } else {
            throw new Error('La respuesta del servidor no fue válida.');
        }
        return userDataFromServer;
    };

    const logout = useCallback(async (redirect = true) => {
        try {
            // Intentamos notificar al backend (opcional)
            try { await authService.logout(); } catch(e){}

            await AsyncStorage.multiRemove(['clientId', 'gymName', 'gymLogo', 'user', 'gymColor', 'gymId']); 
            
            setUser(null);
            setClientId(null);
            setGymName(null);
            setGymLogo(null);
            setGymColor('#150224');
            
            delete apiClient.defaults.headers.common['Authorization'];
            delete apiClient.defaults.headers.common['x-client-id'];
            delete apiClient.defaults.headers.common['x-gym-domain'];

            if (redirect) {
                router.replace('/(auth)/login'); // O la ruta correcta a tu login
            }
        } catch (error) {
            console.error('[AuthContext] Error durante el logout:', error);
        }
    }, [router]);

    const handleSessionExpiredConfirm = useCallback(async () => {
        setSessionAlertVisible(false); 
        setTimeout(async () => {
            await logout(true); 
        }, 300);
    }, [logout]);

    useEffect(() => {
        registerSessionExpiredHandler(() => {
            setSessionAlertVisible(true);
        });
    }, []);

    const userRef = React.useRef(user);
    userRef.current = user;

    const refreshUser = useCallback(async () => {
        try {
            const updatedUserData = await authService.getMe();
            if (updatedUserData) {
                setUser(updatedUserData);
            } else if (userRef.current) {
                await logout();
            }
        } catch (error) {
            console.error('[AuthContext] No se pudo refrescar la información del usuario:', error);
            if (error.response && error.response.status === 401) {
                await logout();
            }
        }
    }, [logout]);

    const register = async (userData) => {
        try {
            const newUserData = await authService.register(userData);
            if (newUserData && newUserData.token) {
                setUser(newUserData);
                await notificationService.registerForPushNotificationsAsync();
            } else {
                throw new Error('El registro fue exitoso pero no se recibieron datos de usuario válidos.');
            }
            return newUserData;
        } catch (error) {
            console.error('[AuthContext] Error durante el registro:', error);
            throw error;
        }
    };

    return (
        <AuthContext.Provider value={{ user, clientId, gymName, gymLogo, gymColor, loading, login, logout, refreshUser, register, setGymContext, sessionAlertVisible, handleSessionExpiredConfirm, activeView, availableViews, setActiveView, viewPrefLoaded }}>
            {children}
        </AuthContext.Provider>
    );
};

export const useAuth = () => useContext(AuthContext);