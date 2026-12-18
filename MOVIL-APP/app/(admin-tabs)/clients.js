import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import {
    StyleSheet,
    FlatList,
    View,
    TextInput,
    TouchableOpacity,
    useColorScheme,
    Pressable,
    Text,
    ScrollView,
    Switch,
    Button,
    Platform,
    Modal,
    RefreshControl,
    Image,
    useWindowDimensions,
    Keyboard,
} from 'react-native';
import GymLogoSpinner from '@/components/GymLogoSpinner';
import Animated, {
    FadeInUp,
    FadeInDown,
    FadeOutUp,
    useAnimatedStyle,
    useSharedValue,
    withTiming,
} from 'react-native-reanimated';
import { useCachedFocusEffect } from '@/hooks/useCachedFocusEffect';
import { useEntranceEpoch, shouldPlayEntrance } from '@/hooks/useEntranceEpoch';
import { TabView, TabBar } from 'react-native-tab-view'; // <-- Importamos TabView
import { ThemedView } from '@/components/ThemedView';
import { ThemedText } from '@/components/ThemedText';
import { useAuth } from '../../contexts/AuthContext';
import apiClient from '../../services/apiClient';
import { Colors } from '@/constants/Colors';
import { Ionicons, FontAwesome, Octicons, FontAwesome5, FontAwesome6 } from '@expo/vector-icons';
import { format, parseISO, isValid, isBefore, startOfDay, addMonths, addYears } from 'date-fns';
import BillingModalContent from '@/components/admin/BillingModalContent';
import CajaModal from '@/components/admin/CajaModal';
import CreditsPlanSaleBlock from '@/components/admin/CreditsPlanSaleBlock';
import CustomAlert from '@/components/CustomAlert';
import FilterModal from '@/components/FilterModal';
import ClientStatsModal from '@/components/admin/ClientStatsModal';
import ProfesorReviewsModal from '@/components/admin/ProfesorReviewsModal';
import UpgradePlanModal from '../../components/admin/UpgradePlanModal';
import QrScannerModal from '../../components/profesor/QrScannerModal';
import KeyboardAwareSheet from '@/components/KeyboardAwareSheet';
import SheetDatePicker from '@/components/SheetDatePicker';
import WebDatePicker from '@/components/WebDatePicker';
import OrdenMedicaAdminModal from '@/components/admin/OrdenMedicaAdminModal';
import ReceptionQrModal from '@/components/admin/ReceptionQrModal';
import * as ImagePicker from 'expo-image-picker';

// --- COMPONENTE: Tarjeta de Estadística ---
const StatCard = ({ label, value, icon, color, action, actionLabel, isValueHidden, onToggleHidden, styles, style  }) => {
     const safeStyles = styles || {}; 
     const { gymColor } = useAuth();

    return (
        <View style={[safeStyles.statCard, style, ]}>
            <View style={safeStyles.statHeader}>
                <Text style={safeStyles.statLabel}>{label}</Text>
                {onToggleHidden && (
                    <TouchableOpacity onPress={onToggleHidden} style={{ padding: 4 }}>
                        <Ionicons 
                            name={isValueHidden ? "eye-off" : "eye"} 
                            size={20} 
                            color={safeStyles.statLabel?.color || '#666'} 
                        />
                    </TouchableOpacity>
                )}
            </View>
            
            <View style={safeStyles.statContent}>
                <View style={[safeStyles.iconCircle, { backgroundColor: color + '20' }]}> 
                    {icon}
                </View>
                <Text style={[safeStyles.statValue, { color: color }]}>
                    {isValueHidden ? '••••••' : value}
                </Text>
            </View>

            {action && (
                <TouchableOpacity style={[safeStyles.statAction, { backgroundColor: color + '15' }]} onPress={action}>
                    <Text style={[safeStyles.statActionText, { color: color }]}>{actionLabel}</Text>
                    <Ionicons name="chevron-forward" size={12} color={color} />
                </TouchableOpacity>
            )}
        </View>
    );
};

const formatDateUTC = (dateString) => {
    if (!dateString) return '';
    const date = new Date(dateString);
    const day = String(date.getUTCDate()).padStart(2, '0');
    const month = String(date.getUTCMonth() + 1).padStart(2, '0');
    const year = date.getUTCFullYear();
    return `${day}/${month}/${year}`;
};

const UserCardItem = React.memo(({
    item,
    dynamicStyles,
    gymColor,
    colorScheme,
    handleOpenBillingModal,
    handleOpenCreditsModal,
    handleQuickRemovePaseLibre,
    handleQuickRemoveMembresia,
    handleUploadQrIngreso,
    setSelectedMedicalOrderClient,
    handleOpenEditModal,
    handleDeleteClient,
    handleOpenStatsModal,
    getTypeName,
    setSelectedProfesorForReviews,
    animationIndex = 0,
    entranceEpoch = 'admin-users',
}) => {
    const [isExpanded, setIsExpanded] = useState(false);
    const chevronProgress = useSharedValue(0);
    const hasCredits = Object.values(item.creditosPorTipo || {}).some(amount => amount > 0);
    const today = startOfDay(new Date()); 
    const paseLibreDate = item.paseLibreHasta ? parseISO(item.paseLibreHasta) : null;
    const isPaseLibreActive = paseLibreDate && isValid(paseLibreDate) && !isBefore(paseLibreDate, today);
    const isPaseLibreExpired = paseLibreDate && isValid(paseLibreDate) && isBefore(paseLibreDate, today);
    const membresiaDate = item.membresiaHasta ? parseISO(item.membresiaHasta) : null;
    const isMembresiaActive = membresiaDate && isValid(membresiaDate) && !isBefore(membresiaDate, today);
    const isMembresiaExpired = membresiaDate && isValid(membresiaDate) && isBefore(membresiaDate, today);
    const balance = item.balance || 0;
    const isDebtor = balance < 0;
    const hasCredit = balance > 0;
    const entranceToken = `${entranceEpoch}:${item?._id || ''}`;
    const entering = shouldPlayEntrance(entranceToken)
        ? FadeInUp.delay(Math.min(Number(animationIndex) || 0, 8) * 45).duration(300)
        : undefined;

    useEffect(() => {
        chevronProgress.value = withTiming(isExpanded ? 1 : 0, { duration: 220 });
    }, [isExpanded, chevronProgress]);

    const chevronStyle = useAnimatedStyle(() => ({
        transform: [{ rotate: `${chevronProgress.value * 180}deg` }],
    }));

    return (
        <Animated.View entering={entering}>
        <View style={[dynamicStyles.card, !item.isActive && dynamicStyles.inactiveCard]}>
            <TouchableOpacity 
                activeOpacity={0.7} 
                onPress={() => setIsExpanded(!isExpanded)} 
                style={{ flexDirection: 'row', alignItems: 'center' }}
            >
                {item.fotoPerfil ? (
                    <Image source={{ uri: item.fotoPerfil }} style={{ width: 44, height: 44, borderRadius: 22, marginRight: 12, backgroundColor: '#eee' }} />
                ) : (
                    <View style={{ width: 44, height: 44, borderRadius: 22, marginRight: 12, backgroundColor: gymColor || '#007bff', justifyContent: 'center', alignItems: 'center' }}>
                        <Ionicons name="person" size={22} color="#fff" />
                    </View>
                )}
                <View style={{ flex: 1 }}>
                    <Text style={dynamicStyles.cardTitle}>{item.nombre} {item.apellido}</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4 }}>
                        <View style={[dynamicStyles.roleBadge, item.roles.includes('admin') ? dynamicStyles.adminBadge : (item.roles.includes('profesor') ? dynamicStyles.profesorBadge : dynamicStyles.clienteBadge)]}>
                            <Text style={dynamicStyles.roleText}>{item.roles.join(', ')}</Text>
                        </View>
                    </View>
                </View>
                <Animated.View style={[{ paddingLeft: 10 }, chevronStyle]}>
                    <Ionicons name="chevron-down" size={22} color={Colors[colorScheme].text} />
                </Animated.View>
            </TouchableOpacity>

            {isExpanded && (
                <Animated.View
                    entering={FadeInDown.duration(220)}
                    exiting={FadeOutUp.duration(160)}
                    style={{ marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: Colors[colorScheme].border }}
                >
                    <Text style={[dynamicStyles.cardSubtitle, { marginBottom: 8 }]}>{item.email}</Text>
                    
                    <View style={{flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap:'wrap', marginBottom: 10}}>
                        {item.roles.includes('cliente') && (
                            <View style={[
                                dynamicStyles.balanceBadge,
                                isDebtor ? dynamicStyles.debtBadge : (hasCredit ? dynamicStyles.creditBadge : dynamicStyles.paidBadge),
                            ]}>
                                <Ionicons
                                    name={isDebtor ? 'alert-circle' : (hasCredit ? 'wallet' : 'checkmark-circle')}
                                    size={12}
                                    color={isDebtor ? '#c0392b' : (hasCredit ? '#1a6fb5' : '#27ae60')}
                                    style={{ marginRight: 4 }}
                                />
                                <Text style={[
                                    dynamicStyles.balanceText,
                                    { color: isDebtor ? '#c0392b' : (hasCredit ? '#1a6fb5' : '#27ae60') },
                                ]}>
                                    {isDebtor
                                        ? `Debe: $${Math.abs(balance).toFixed(2)}`
                                        : hasCredit
                                            ? `A favor: $${balance.toFixed(2)}`
                                            : 'Al día'}
                                </Text>
                            </View>
                        )}
                        {item.roles.includes('cliente') && (
                            <View style={[dynamicStyles.balanceBadge, { backgroundColor: '#e8f4f8' }]}>
                                <FontAwesome6 name="clipboard-check" size={12} color="#007bff" style={{marginRight: 4}} />
                                <Text style={[dynamicStyles.balanceText, { color: '#007bff' }]}>
                                    Asistencias: {item.historialAsistencias?.length || 0}
                                </Text>
                            </View>
                        )}
                    </View>

                    {hasCredits && (
                        <View style={[dynamicStyles.creditsContainer, { paddingBottom: 8 }]}>
                            {Object.entries(item.creditosPorTipo || {}).map(([typeId, amount]) => {
                                if (amount > 0) {
                                    return (
                                        <View key={typeId} style={dynamicStyles.creditChip}>
                                            <Text style={dynamicStyles.creditText}>{getTypeName(typeId)}: {amount}</Text>
                                        </View>
                                    );
                                }
                                return null;
                            })}
                        </View>
                    )}

                    {isPaseLibreActive && (
                        <View style={[dynamicStyles.paseLibreContainer, { marginBottom: 8 }]}>
                            <Ionicons name="star" size={14} color="#fff" />
                            <Text style={dynamicStyles.paseLibreText}>
                               Acceso Libre hasta - {formatDateUTC(item.paseLibreHasta)}
                            </Text>
                        </View>
                    )}
                    {isPaseLibreExpired && (
                        <View style={[dynamicStyles.paseLibreContainer, { backgroundColor: '#e74c3c', marginBottom: 8 }]}> 
                            <Ionicons name="alert-circle" size={14} color="#fff" />
                            <Text style={dynamicStyles.paseLibreText}>
                                Acceso Libre Vencido - {formatDateUTC(item.paseLibreHasta)}
                            </Text>
                        </View>
                    )}
                    {isMembresiaActive && (
                        <View style={[dynamicStyles.paseLibreContainer, { backgroundColor: '#3498db', marginBottom: 8 }]}>
                            <Ionicons name="qr-code" size={14} color="#fff" />
                            <Text style={dynamicStyles.paseLibreText}>
                               Membresía (QR) hasta - {formatDateUTC(item.membresiaHasta)}
                            </Text>
                        </View>
                    )}
                    {isMembresiaExpired && (
                        <View style={[dynamicStyles.paseLibreContainer, { backgroundColor: '#e74c3c', marginBottom: 8 }]}> 
                            <Ionicons name="alert-circle" size={14} color="#fff" />
                            <Text style={dynamicStyles.paseLibreText}>
                                Membresía Vencida - {formatDateUTC(item.membresiaHasta)}
                            </Text>
                        </View>
                    )}

                    <View style={[dynamicStyles.actionsContainer, { marginTop: 6, justifyContent: 'space-around', flexWrap: 'wrap', paddingTop: 8, borderTopWidth: 1, borderTopColor: Colors[colorScheme].border }]}>
                        {item.roles.includes('cliente') && (
                            <TouchableOpacity style={dynamicStyles.actionButton} onPress={() => handleOpenBillingModal(item)}>
                                <Ionicons name="logo-usd" size={22} color='#28a745' />
                            </TouchableOpacity>
                        )}
                        {item.roles.includes('cliente') && (
                            <TouchableOpacity style={dynamicStyles.actionButton} onPress={() => handleOpenCreditsModal(item)}>
                                <Ionicons name="card" size={22} color={Colors[colorScheme].text} />
                            </TouchableOpacity>
                        )}
                        {(isPaseLibreActive || isPaseLibreExpired) && (
                            <TouchableOpacity style={dynamicStyles.actionButton} onPress={() => handleQuickRemovePaseLibre(item)}>
                                <Ionicons name="star" size={22} color="#e74c3c" />
                            </TouchableOpacity>
                        )}
                        {(isMembresiaActive || isMembresiaExpired) && (
                            <TouchableOpacity style={dynamicStyles.actionButton} onPress={() => handleQuickRemoveMembresia(item)}>
                                <Ionicons name="qr-code-outline" size={22} color="#e74c3c" />
                            </TouchableOpacity>
                        )}
                        {item.roles.includes('cliente') && (
                            <TouchableOpacity style={dynamicStyles.actionButton} onPress={() => handleUploadQrIngreso(item)}>
                                <Ionicons name="qr-code" size={22} color={item.qrIngresoUrl ? '#3498db' : Colors[colorScheme].text} />
                            </TouchableOpacity>
                        )}
                        {item.roles.includes('cliente') && (
                            <TouchableOpacity style={dynamicStyles.actionButton} onPress={() => setSelectedMedicalOrderClient(item)}>
                                <Ionicons name="document-text" size={22} color={(item.ordenMedicaUrl || item.ordenMedicaEntregada) ? '#28a745' : '#dc3545'} />
                            </TouchableOpacity>
                        )}
                        {item.roles.includes('cliente') && (
                            <TouchableOpacity style={dynamicStyles.actionButton} onPress={() => handleOpenStatsModal(item)}>
                                <Ionicons name="stats-chart" size={22} color="#8A2BE2" />
                            </TouchableOpacity>
                        )}
                        {item.roles.includes('profesor') && (
                            <TouchableOpacity style={dynamicStyles.actionButton} onPress={() => setSelectedProfesorForReviews(item)}>
                                <Ionicons name="star-half" size={22} color="#FFD700" />
                            </TouchableOpacity>
                        )}
                        <TouchableOpacity style={dynamicStyles.actionButton} onPress={() => handleOpenEditModal(item)}>
                            <FontAwesome name="user" size={22} color={Colors[colorScheme].text} />
                        </TouchableOpacity>
                        <TouchableOpacity style={dynamicStyles.actionButton} onPress={() => handleDeleteClient(item)}>
                            <Octicons name="trash" size={22} color={Colors[colorScheme].text} />
                        </TouchableOpacity>
                    </View>
                </Animated.View>
            )}
        </View>
        </Animated.View>
    );
});

const ManageClientsScreen = () => {
    const layout = useWindowDimensions();
    const { gymColor } = useAuth();
    const colorScheme = useColorScheme() ?? 'light';
    
    // 🔥 FIX TECLADO 1: Memorizar los estilos
    const dynamicStyles = useMemo(() => getStyles(colorScheme, gymColor), [colorScheme, gymColor]); 

    // --- ESTADOS TABVIEW ---
    const [index, setIndex] = useState(0);

    // --- ESTADOS GENERALES ---
    const [users, setUsers] = useState([]);
    const [classTypes, setClassTypes] = useState([]);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [subscriptionInfo, setSubscriptionInfo] = useState({ clientCount: 0, clientLimit: 100 });
    const [netToday, setNetToday] = useState(0);

    // Badge for Caja tab (pending payment tickets; full pendientes live inside Caja)
    const [pendingTransfers, setPendingTransfers] = useState([]);

    const routes = useMemo(() => [
        { key: 'clients', title: 'Usuarios' },
        { key: 'caja', title: 'Caja', badge: pendingTransfers.length },
    ], [pendingTransfers.length]);

    const [isRefreshing, setIsRefreshing] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    
    const [alertInfo, setAlertInfo] = useState({ visible: false, title: '', message: '', buttons: [] });
    const [selectedClient, setSelectedClient] = useState(null);
    const [selectedClientForStats, setSelectedClientForStats] = useState(null);
    const [selectedProfesorForReviews, setSelectedProfesorForReviews] = useState(null);
    const [creditsModalVisible, setCreditsModalVisible] = useState(false);
    const [billingModalVisible, setBillingModalVisible] = useState(false);
    const [showAddFormModal, setShowAddFormModal] = useState(false);
    const [showEditFormModal, setShowEditFormModal] = useState(false);
    const [sucursales, setSucursales] = useState([]);
    const [planData, setPlanData] = useState({ tipoClaseId: '', creditsToAdd: '0', isSubscription: false, autoRenewAmount: '8' });
    const [massEnrollFilters, setMassEnrollFilters] = useState({ tipoClaseId: '', diasDeSemana: [], fechaInicio: '', fechaFin: '' });
    const [availableSlotsByDay, setAvailableSlotsByDay] = useState({});
    const [selectedSlotsByDay, setSelectedSlotsByDay] = useState({});
    const [isLoadingSlots, setIsLoadingSlots] = useState(false);
     
    const [datePickerConfig, setDatePickerConfig] = useState({
        visible: false,
        field: null,
        currentValue: new Date(),
    });
    const datePickerCallbackRef = useRef(null);

    const [newClientData, setNewClientData] = useState({ nombre: '', apellido: '', email: '', contraseña: '', dni: '', fechaNacimiento: '', sexo: 'Otro', telefonoEmergencia: '', numeroTelefono: '', obraSocial: '', roles: ['cliente'], ordenMedicaRequerida: false, ordenMedicaEntregada: false });
    const [newClientDay, setNewClientDay] = useState('');
    const [newClientMonth, setNewClientMonth] = useState('');
    const [newClientYear, setNewClientYear] = useState('');

    const [editingClientData, setEditingClientData] = useState(null);
    const [editingClientDay, setEditingClientDay] = useState('');
    const [editingClientMonth, setEditingClientMonth] = useState('');
    const [editingClientYear, setEditingClientYear] = useState('');

    const [activeModal, setActiveModal] = useState(null);
    const [isScannerVisible, setScannerVisible] = useState(false);
    const [isReceptionQrVisible, setIsReceptionQrVisible] = useState(false);
    const [selectedMedicalOrderClient, setSelectedMedicalOrderClient] = useState(null);
    const [paseLibreData, setPaseLibreData] = useState({ desde: null, hasta: null });
    const [membresiaData, setMembresiaData] = useState({ desde: null, hasta: null });
    const [creditsModalTab, setCreditsModalTab] = useState('credits');
    const [postponeDays, setPostponeDays] = useState('14');
    const [postponeTargetKey, setPostponeTargetKey] = useState(null);
    const [postponeSubmitting, setPostponeSubmitting] = useState(false);
    const [paymentPackages, setPaymentPackages] = useState([]);
    const [cajaDiscounts, setCajaDiscounts] = useState([]);
    
    const [showStats, setShowStats] = useState(false);

    const fetchAllData = useCallback(async () => {
        try {
            const today = format(new Date(), 'yyyy-MM-dd');
            const [usersResponse, classTypesResponse, subInfoResponse, transfersResponse, sucursalesResponse, cajaResponse] = await Promise.all([
                apiClient.get('/users'),
                apiClient.get('/tipos-clase'),
                apiClient.get('/users/subscription-info'),
                apiClient.get('/payments/tickets/pending'),
                apiClient.get('/sucursales').catch(() => ({ data: [] })),
                apiClient.get('/caja/dashboard', { params: { from: today, to: today } }).catch(() => ({ data: null })),
            ]);

            setUsers(usersResponse.data.filter(u => u && Array.isArray(u.roles) && (u.roles.includes('cliente') || u.roles.includes('profesor') || u.roles.includes('admin'))));
            setClassTypes(classTypesResponse.data.tiposClase || []);
            setSubscriptionInfo(subInfoResponse.data);
            setPendingTransfers(transfersResponse.data || []);
            setSucursales(sucursalesResponse?.data || []);
            setNetToday(Number(cajaResponse?.data?.totals?.netToday) || 0);

        } catch (error) {
            console.error(error);
            setAlertInfo({ visible: true, title: 'Error', message: 'No se pudieron cargar los datos.' });
        } finally {
            setLoading(false);
            setIsRefreshing(false);
        }
    }, []);

    const { refresh } = useCachedFocusEffect(
        async ({ isInitial }) => {
            if (isInitial) setLoading(true);
            await fetchAllData();
        },
        { ttlMs: 45_000 }
    );

    const onRefresh = useCallback(async () => {
        setIsRefreshing(true);
        await refresh();
        setIsRefreshing(false);
    }, [refresh]);

    useEffect(() => {
        if (selectedClient) {
            const updatedClient = users.find(u => u._id === selectedClient._id);
            if (updatedClient && JSON.stringify(updatedClient) !== JSON.stringify(selectedClient)) setSelectedClient(updatedClient);
        }
    }, [users]);
    useEffect(() => {
        if (newClientDay.length === 2 && newClientMonth.length === 2 && newClientYear.length === 4) {
            const dateString = `${newClientYear}-${newClientMonth.padStart(2, '0')}-${newClientDay.padStart(2, '0')}`;
            setNewClientData(prev => ({ ...prev, fechaNacimiento: dateString }));
        }
    }, [newClientDay, newClientMonth, newClientYear]);
    useEffect(() => {
        if (editingClientDay.length === 2 && editingClientMonth.length === 2 && editingClientYear.length === 4) {
            const dateString = `${editingClientYear}-${editingClientMonth.padStart(2, '0')}-${editingClientDay.padStart(2, '0')}`;
            setEditingClientData(prev => ({ ...prev, fechaNacimiento: dateString }));
        }
    }, [editingClientDay, editingClientMonth, editingClientYear]);

    // --- HANDLERS EXISTENTES ---
    const handleUpgradePlan = async () => { setIsSubmitting(true); try { const response = await apiClient.put('/users/upgrade-plan'); setAlertInfo({ visible: true, title: '¡Plan Ampliado!', message: `Tu límite de clientes ha sido aumentado a ${response.data.newLimit}.`, buttons: [{ text: 'OK', onPress: () => setAlertInfo({ visible: false }) }] }); setActiveModal(null); await fetchAllData(); } catch (error) { setAlertInfo({ visible: true, title: 'Error', message: error.response?.data?.message || 'No se pudo ampliar el plan.', buttons: [{ text: 'OK', onPress: () => setAlertInfo({ visible: false }) }] }); } finally { setIsSubmitting(false); } };
    const handleAddClientSubmit = async () => { setLoading(true); try { if (!newClientData.nombre || !newClientData.email || !newClientData.contraseña) throw new Error('Por favor, ingresa todos los campos obligatorios.'); await apiClient.post('/auth/register', newClientData); setAlertInfo({ visible: true, title: 'Éxito', message: 'Socio registrado correctamente.'}); setActiveModal(null); await fetchAllData(); } catch (error) { let errorMessage = 'Ocurrió un error inesperado.'; if (error.response?.data?.message) errorMessage = error.response.data.message; else if (error.message) errorMessage = error.message; if (error.response?.status === 403) setActiveModal('upgrade'); else setAlertInfo({ visible: true, title: 'Error de Registro', message: errorMessage }); } finally { setLoading(false); } };
    const handleOpenBillingModal = (client) => { setSelectedClient(client); setBillingModalVisible(true); };
    const handleOpenCreditsModal = (client) => { 
        setSelectedClient(client); 
        setPlanData({ tipoClaseId: '', creditsToAdd: '0', isSubscription: false, autoRenewAmount: '8' }); 
        setMassEnrollFilters({ tipoClaseId: '', diasDeSemana: [], fechaInicio: '', fechaFin: '' }); 
        setAvailableSlotsByDay({});
        setSelectedSlotsByDay({});
        setPostponeDays('14');
        setPostponeTargetKey(null); 
        if (client.paseLibreDesde && client.paseLibreHasta) {
            setPaseLibreData({
                desde: client.paseLibreDesde.substring(0, 10),
                hasta: client.paseLibreHasta.substring(0, 10)
            });
        } else {
            setPaseLibreData({ desde: null, hasta: null });
        }
        if (client.membresiaDesde && client.membresiaHasta) {
            setMembresiaData({
                desde: client.membresiaDesde.substring(0, 10),
                hasta: client.membresiaHasta.substring(0, 10)
            });
        } else {
            setMembresiaData({ desde: null, hasta: null });
        }
        setCreditsModalTab('credits'); 
        setCreditsModalVisible(true);
        Promise.all([
            apiClient.get('/payments/packages').catch(() => ({ data: [] })),
            apiClient.get('/caja/discounts').catch(() => ({ data: [] })),
        ]).then(([pkgRes, discRes]) => {
            setPaymentPackages(Array.isArray(pkgRes.data) ? pkgRes.data : (pkgRes.data?.packages || []));
            setCajaDiscounts(Array.isArray(discRes.data) ? discRes.data : []);
        });
    };

    const showCreditsAlert = (title, message, extraButtons) => {
        const buttons = (extraButtons && extraButtons.length
            ? extraButtons
            : [{ text: 'OK', style: 'primary' }]
        ).map((b) => ({
            ...b,
            onPress: () => {
                setAlertInfo((p) => ({ ...p, visible: false }));
                b.onPress?.();
            },
        }));
        setAlertInfo({ visible: true, title, message, buttons });
    };

    const packagesForCreditsTab = useMemo(() => {
        const list = (paymentPackages || []).filter((p) => p.isActive !== false);
        if (creditsModalTab === 'credits') {
            return list.filter((p) => !p.isPaseLibre && !p.isMembresia);
        }
        if (creditsModalTab === 'freeAccess') {
            return list.filter((p) => p.isPaseLibre);
        }
        if (creditsModalTab === 'membership') {
            return list.filter((p) => p.isMembresia);
        }
        return [];
    }, [paymentPackages, creditsModalTab]);

    const customSaleItemCredits = useMemo(() => {
        if (!planData.tipoClaseId || !(Number(planData.creditsToAdd) > 0)) return null;
        return {
            tipoClaseId: planData.tipoClaseId,
            creditsAmount: Number(planData.creditsToAdd),
        };
    }, [planData.tipoClaseId, planData.creditsToAdd]);

    const customSaleItemPase = useMemo(() => {
        if (!paseLibreData.desde || !paseLibreData.hasta) return null;
        return { desde: paseLibreData.desde, hasta: paseLibreData.hasta };
    }, [paseLibreData.desde, paseLibreData.hasta]);

    const customSaleItemMembresia = useMemo(() => {
        if (!membresiaData.desde || !membresiaData.hasta) return null;
        return { desde: membresiaData.desde, hasta: membresiaData.hasta };
    }, [membresiaData.desde, membresiaData.hasta]);

    const selectedHorariosPorDia = useMemo(() => {
        return (massEnrollFilters.diasDeSemana || [])
            .filter((day) => selectedSlotsByDay[day])
            .map((day) => ({
                dia: day,
                horaInicio: selectedSlotsByDay[day].horaInicio,
                horaFin: selectedSlotsByDay[day].horaFin,
                nombre: selectedSlotsByDay[day].nombre,
            }));
    }, [selectedSlotsByDay, massEnrollFilters.diasDeSemana]);

    const customSaleItemHorario = useMemo(() => {
        if (selectedHorariosPorDia.length === 0 || !massEnrollFilters.tipoClaseId || !massEnrollFilters.fechaInicio) return null;
        return {
            tipoClaseId: massEnrollFilters.tipoClaseId,
            diasDeSemana: selectedHorariosPorDia.map((h) => h.dia),
            horariosPorDia: selectedHorariosPorDia.map(({ dia, horaInicio, horaFin }) => ({ dia, horaInicio, horaFin })),
            fechaInicio: massEnrollFilters.fechaInicio,
            fechaFin: massEnrollFilters.fechaFin || massEnrollFilters.fechaInicio,
            horaInicio: selectedHorariosPorDia[0].horaInicio,
            horaFin: selectedHorariosPorDia[0].horaFin,
            name: `Horario fijo (${selectedHorariosPorDia.map((h) => `${h.dia.substring(0, 3)} ${h.horaInicio}`).join(', ')})`,
        };
    }, [selectedHorariosPorDia, massEnrollFilters]);

    const handleOpenEditModal = (client) => { const clientRoles = Array.isArray(client.roles) && client.roles.length > 0 ? client.roles : ['cliente']; setEditingClientData({ ...client, roles: clientRoles, ordenMedicaRequerida: client.ordenMedicaRequerida || false, ordenMedicaEntregada: client.ordenMedicaEntregada || false, todasLasSucursales: client.todasLasSucursales !== undefined ? client.todasLasSucursales : true, sucursales: (client.sucursales || []).map(s => typeof s === 'object' ? s._id : s) }); if (client.fechaNacimiento && isValid(parseISO(client.fechaNacimiento))) { const date = parseISO(client.fechaNacimiento); setEditingClientDay(format(date, 'dd')); setEditingClientMonth(format(date, 'MM')); setEditingClientYear(format(date, 'yyyy')); } else { setEditingClientDay(''); setEditingClientMonth(''); setEditingClientYear(''); } setShowEditFormModal(true); };
    const handleOpenAddModal = () => { setNewClientData({ nombre: '', apellido: '', email: '', contraseña: '', dni: '', fechaNacimiento: '', sexo: 'Otro', telefonoEmergencia: '', numeroTelefono: '', obraSocial: '', roles: ['cliente'], ordenMedicaRequerida: false, ordenMedicaEntregada: false, puedeGestionarEjercicios: false }); setNewClientDay(''); setNewClientMonth(''); setNewClientYear(''); setShowAddFormModal(true); };
    const handleDeleteClient = (client) => { setAlertInfo({ visible: true, title: "Eliminar Socio", message: `¿Estás seguro de que quieres eliminar a ${client.nombre} ${client.apellido}?`, buttons: [ { text: "Cancelar", style: "cancel", onPress: () => setAlertInfo({ visible: false }) }, { text: "Eliminar", style: "destructive", onPress: async () => { setAlertInfo({ visible: false }); try { await apiClient.delete(`/users/${client._id}`); setAlertInfo({ visible: true, title: 'Éxito', message: 'Socio eliminado correctamente.', buttons: [{ text: 'OK', style: 'primary', onPress: () => setAlertInfo({ visible: false }) }] }); fetchAllData(); } catch (error) { setAlertInfo({ visible: true, title: 'Error', message: error.response?.data?.message || 'No se pudo eliminar al socio.', buttons: [{ text: 'OK', style: 'primary', onPress: () => setAlertInfo({ visible: false }) }] }); } } } ] }); };
    const handlePlanSubmit = async () => { if (!selectedClient || !planData.tipoClaseId) { setAlertInfo({ visible: true, title: 'Error', message: 'Por favor, selecciona un tipo de Turno.', buttons: [{ text: 'OK', style: 'primary', onPress: () => setAlertInfo({ visible: false }) }] }); return; } const payload = { tipoClaseId: planData.tipoClaseId, creditsToAdd: Number(planData.creditsToAdd) || 0, isSubscription: planData.isSubscription, autoRenewAmount: Number(planData.autoRenewAmount) || 0, }; try { await apiClient.put(`/users/${selectedClient._id}/plan`, payload); setAlertInfo({ visible: true, title: 'Éxito', message: 'El plan del socio ha sido actualizado.', buttons: [{ text: 'OK', style: 'primary', onPress: () => setAlertInfo({ visible: false }) }] }); fetchAllData(); } catch (error) { setAlertInfo({ visible: true, title: 'Error', message: error.response?.data?.message || 'No se pudo actualizar el plan.', buttons: [{ text: 'OK', style: 'primary', onPress: () => setAlertInfo({ visible: false }) }] }); } };
    const postponeTargets = useMemo(() => {
        if (!selectedClient) return [];
        const items = [];
        (selectedClient.vencimientosDetallados || []).forEach((batch, index) => {
            if (!batch?.fechaVencimiento || !(batch.cantidad > 0)) return;
            const batchId = batch._id || batch.idCarga;
            if (!batchId) return;
            const typeId = (batch.tipoClaseId?._id || batch.tipoClaseId)?.toString();
            const typeName = classTypes.find((t) => t._id === typeId)?.nombre || 'Crédito';
            const dateLabel = (() => {
                try {
                    const d = typeof batch.fechaVencimiento === 'string'
                        ? parseISO(batch.fechaVencimiento)
                        : new Date(batch.fechaVencimiento);
                    return isValid(d) ? format(d, 'dd/MM/yyyy') : '—';
                } catch {
                    return '—';
                }
            })();
            items.push({
                key: `credit:${batchId}`,
                target: { type: 'credit_batch', batchId: String(batchId) },
                title: typeName,
                subtitle: `${batch.cantidad} crédito(s) · vence ${dateLabel}`,
            });
        });
        if (selectedClient.paseLibreHasta) {
            const d = parseISO(String(selectedClient.paseLibreHasta).substring(0, 10));
            items.push({
                key: 'pase',
                target: { type: 'pase' },
                title: 'Acceso libre',
                subtitle: `Vence ${isValid(d) ? format(d, 'dd/MM/yyyy') : '—'}`,
            });
        }
        if (selectedClient.membresiaHasta) {
            const d = parseISO(String(selectedClient.membresiaHasta).substring(0, 10));
            items.push({
                key: 'membresia',
                target: { type: 'membresia' },
                title: 'Membresía',
                subtitle: `Vence ${isValid(d) ? format(d, 'dd/MM/yyyy') : '—'}`,
            });
        }
        return items;
    }, [selectedClient, classTypes]);

    const handlePostponeVencimientos = async () => {
        if (!selectedClient) return;
        const days = Number(postponeDays);
        if (!Number.isFinite(days) || days === 0) {
            setAlertInfo({
                visible: true,
                title: 'Error',
                message: 'Indicá cuántos días posponer (distinto de 0).',
                buttons: [{ text: 'OK', style: 'primary', onPress: () => setAlertInfo({ visible: false }) }],
            });
            return;
        }
        const selected = postponeTargets.find((t) => t.key === postponeTargetKey);
        if (!selected) {
            setAlertInfo({
                visible: true,
                title: 'Error',
                message: 'Elegí el crédito o plan que querés posponer.',
                buttons: [{ text: 'OK', style: 'primary', onPress: () => setAlertInfo({ visible: false }) }],
            });
            return;
        }
        setPostponeSubmitting(true);
        try {
            const { data } = await apiClient.put(`/users/${selectedClient._id}/postpone-vencimientos`, {
                days,
                target: selected.target,
            });
            setAlertInfo({
                visible: true,
                title: 'Éxito',
                message: data?.message || 'Vencimiento actualizado.',
                buttons: [{ text: 'OK', style: 'primary', onPress: () => setAlertInfo({ visible: false }) }],
            });
            setPostponeTargetKey(null);
            fetchAllData();
        } catch (error) {
            setAlertInfo({
                visible: true,
                title: 'Error',
                message: error.response?.data?.message || 'No se pudo posponer el vencimiento.',
                buttons: [{ text: 'OK', style: 'primary', onPress: () => setAlertInfo({ visible: false }) }],
            });
        } finally {
            setPostponeSubmitting(false);
        }
    };
    const findAvailableSlots = async () => {
        const { tipoClaseId, diasDeSemana, fechaInicio, fechaFin } = massEnrollFilters;
        if (!tipoClaseId || diasDeSemana.length === 0 || !fechaInicio) {
            setAlertInfo({ visible: true, title: 'Error', message: 'Completa todos los filtros para buscar horarios.', buttons: [{ text: 'OK', style: 'primary', onPress: () => setAlertInfo({ visible: false }) }] });
            return;
        }
        setIsLoadingSlots(true);
        try {
            const params = { tipoClaseId, diasDeSemana: diasDeSemana.join(','), fechaInicio, groupByDay: 'true' };
            if (fechaFin) { params.fechaFin = fechaFin; }
            const response = await apiClient.get('/classes/available-slots', { params });
            const slotsByDay = response.data?.slotsByDay || {};
            setAvailableSlotsByDay(slotsByDay);
            setSelectedSlotsByDay({});
            const totalSlots = Object.values(slotsByDay).reduce((sum, arr) => sum + (Array.isArray(arr) ? arr.length : 0), 0);
            if (totalSlots === 0) {
                setAlertInfo({ visible: true, title: 'Sin resultados', message: 'No se encontraron horarios disponibles para esa combinación.', buttons: [{ text: 'OK', style: 'primary', onPress: () => setAlertInfo({ visible: false }) }] });
            }
        } catch (error) {
            setAlertInfo({ visible: true, title: 'Error', message: 'No se pudieron buscar los horarios.', buttons: [{ text: 'OK', style: 'primary', onPress: () => setAlertInfo({ visible: false }) }] });
        } finally {
            setIsLoadingSlots(false);
        }
    };
    const handleMassEnrollSubmit = async () => {
        if (!selectedClient || selectedHorariosPorDia.length === 0) {
            setAlertInfo({ visible: true, title: 'Error', message: 'Seleccioná al menos un horario para inscribir.', buttons: [{ text: 'OK', style: 'primary', onPress: () => setAlertInfo({ visible: false }) }] });
            return;
        }
        const { tipoClaseId, fechaInicio, fechaFin } = massEnrollFilters;
        const horariosPorDia = selectedHorariosPorDia.map(({ dia, horaInicio, horaFin }) => ({ dia, horaInicio, horaFin }));
        const payload = {
            tipoClaseId,
            diasDeSemana: horariosPorDia.map((h) => h.dia),
            horariosPorDia,
            fechaInicio,
            horaInicio: horariosPorDia[0].horaInicio,
            horaFin: horariosPorDia[0].horaFin,
        };
        if (fechaFin) { payload.fechaFin = fechaFin; }
        const summary = horariosPorDia.map((h) => `${h.dia} ${h.horaInicio}hs`).join(', ');
        setAlertInfo({
            visible: true,
            title: "Confirmar Inscripción Masiva",
            message: `¿Inscribir a ${selectedClient.nombre} en este plan?\n${summary}`,
            buttons: [
                { text: "Cancelar", style: "cancel", onPress: () => setAlertInfo({ visible: false }) },
                {
                    text: "Inscribir",
                    style: "primary",
                    onPress: async () => {
                        setAlertInfo({ visible: false });
                        try {
                            await apiClient.post(`/users/${selectedClient._id}/subscribe-to-plan`, payload);
                            setAlertInfo({ visible: true, title: 'Éxito', message: 'El socio ha sido inscrito en el plan.', buttons: [{ text: 'OK', style: 'primary', onPress: () => setAlertInfo({ visible: false }) }] });
                            setSelectedSlotsByDay({});
                            setAvailableSlotsByDay({});
                            fetchAllData();
                        } catch (error) {
                            setAlertInfo({ visible: true, title: 'Error', message: error.response?.data?.message || 'No se pudo procesar la inscripción.', buttons: [{ text: 'OK', style: 'primary', onPress: () => setAlertInfo({ visible: false }) }] });
                        }
                    }
                }
            ]
        });
    };
    const handleDaySelection = (day) => { const currentDays = massEnrollFilters.diasDeSemana; const newDays = currentDays.includes(day) ? currentDays.filter(d => d !== day) : [...currentDays, day]; setMassEnrollFilters(prev => ({ ...prev, diasDeSemana: newDays })); };
    const handleNewClientChange = (name, value) => setNewClientData(prev => ({ ...prev, [name]: value }));
    const handleEditingClientChange = (name, value) => setEditingClientData(prev => ({ ...prev, [name]: value }));
    const handleUpdateClientSubmit = async () => { if (!editingClientData) return; const updatePayload = { nombre: editingClientData.nombre, apellido: editingClientData.apellido, email: editingClientData.email, dni: editingClientData.dni, sexo: editingClientData.sexo, fechaNacimiento: editingClientData.fechaNacimiento, numeroTelefono: editingClientData.numeroTelefono, telefonoEmergencia: editingClientData.telefonoEmergencia, obraSocial: editingClientData.obraSocial, roles: editingClientData.roles, direccion: editingClientData.direccion, ordenMedicaRequerida: editingClientData.ordenMedicaRequerida, ordenMedicaEntregada: editingClientData.ordenMedicaEntregada, puedeGestionarEjercicios: editingClientData.puedeGestionarEjercicios, todasLasSucursales: editingClientData.todasLasSucursales, sucursales: editingClientData.sucursales || [] }; try { await apiClient.put(`/users/${editingClientData._id}`, updatePayload); setAlertInfo({ visible: true, title: 'Éxito', message: 'Socio actualizado correctamente.' }); setShowEditFormModal(false); fetchAllData(); } catch (error) { setAlertInfo({ visible: true, title: 'Error', message: error.response?.data?.message || 'No se pudo actualizar al socio.' }); } };
    const handleToggleMedicalOrder = (user) => { const newStatus = !user.ordenMedicaEntregada; const actionText = newStatus ? "marcar como ENTREGADA" : "marcar como PENDIENTE"; setAlertInfo({ visible: true, title: `Confirmar Orden Médica`, message: `¿Estás seguro de que quieres ${actionText} la orden médica de ${user.nombre} ${user.apellido}?`, buttons: [ { text: "Cancelar", style: "cancel", onPress: () => setAlertInfo({ visible: false }) }, { text: "Confirmar", style: "primary", onPress: async () => { setAlertInfo({ visible: false }); try { await apiClient.put(`/users/${user._id}`, { ordenMedicaEntregada: newStatus }); setUsers(currentUsers => currentUsers.map(u => u._id === user._id ? { ...u, ordenMedicaEntregada: newStatus } : u)); setAlertInfo({ visible: true, title: 'Éxito', message: 'El estado de la orden médica ha sido actualizado.', buttons: [{ text: 'OK', style: 'primary', onPress: () => setAlertInfo({ visible: false }) }] }); } catch (error) { setAlertInfo({ visible: true, title: 'Error', message: error.response?.data?.message || 'No se pudo actualizar el estado.', buttons: [{ text: 'OK', style: 'primary', onPress: () => setAlertInfo({ visible: false }) }] }); } } } ] }); };
    
    const getModalConfig = useMemo(() => { const classTypeOptions = [{ _id: '', nombre: 'Selecciona un tipo' }, ...classTypes]; switch (activeModal) { case 'creditsClassType': return { title: 'Seleccionar Tipo de Turno', options: classTypeOptions, onSelect: (id) => setPlanData(prev => ({ ...prev, tipoClaseId: id })), selectedValue: planData.tipoClaseId }; case 'massEnrollClassType': return { title: 'Seleccionar Tipo de Turno', options: classTypeOptions, onSelect: (id) => setMassEnrollFilters(prev => ({ ...prev, tipoClaseId: id, diasDeSemana: [] })), selectedValue: massEnrollFilters.tipoClaseId }; default: return null; } }, [activeModal, classTypes, newClientData.roles, editingClientData?.roles, planData.tipoClaseId, massEnrollFilters.tipoClaseId]);
    const getDisplayName = (id, type) => { if (!id) return 'Seleccionar'; if (type === 'classType') return classTypes.find(t => t._id === id)?.nombre || 'Seleccionar'; if (type === 'role') return id.charAt(0).toUpperCase() + id.slice(1); return 'Seleccionar'; };
    
    // 🔥 FIX TECLADO 2: Mejorado buscador
    const filteredData = useMemo(() => { 
        if (!searchTerm) return users; 
        const cleanSearchTerm = searchTerm.trim().toLowerCase();
        const normalizeText = (text) => {
            if (!text) return '';
            return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
        };
        const normalizedSearchTerm = normalizeText(cleanSearchTerm);

        return users.filter(user => {
            const fullName = normalizeText(`${user.nombre} ${user.apellido}`);
            const email = normalizeText(user.email);
            return fullName.includes(normalizedSearchTerm) || email.includes(normalizedSearchTerm);
        }); 
    }, [users, searchTerm]);

    const getTypeName = (typeId) => { const classType = classTypes.find(t => t._id === typeId); return classType?.nombre || 'Desconocido'; };
    const closeDatePicker = useCallback(() => {
        setDatePickerConfig((prev) => ({ ...prev, visible: false }));
        datePickerCallbackRef.current = null;
    }, []);

    const showDatePickerFor = useCallback((field, initialDateString, onChangeCallback) => {
        Keyboard.dismiss();
        let initialDate = new Date();
        if (initialDateString) {
            const parsed = parseISO(initialDateString);
            if (isValid(parsed)) initialDate = parsed;
        }
        datePickerCallbackRef.current = onChangeCallback;
        setDatePickerConfig({
            visible: true,
            field,
            currentValue: initialDate,
        });
    }, []);

    const confirmSheetDate = useCallback((date) => {
        const cb = datePickerCallbackRef.current;
        closeDatePicker();
        if (date instanceof Date && isValid(date)) {
            cb?.(format(date, 'yyyy-MM-dd'));
        }
    }, [closeDatePicker]);

    const renderDateField = (label, value, onChange) => {
        const displayValue = value ? format(parseISO(value), 'dd/MM/yyyy') : `Seleccionar ${label.toLowerCase()}`;

        if (Platform.OS === 'web') {
            return (
                <View style={dynamicStyles.dateFieldContainer}>
                    <ThemedText style={dynamicStyles.creditsLabel}>{label}</ThemedText>
                    <WebDatePicker
                        selected={value ? parseISO(value) : null}
                        onChange={(date) => {
                            if (date instanceof Date && isValid(date)) {
                                onChange(format(date, 'yyyy-MM-dd'));
                            }
                        }}
                        dateFormat="dd/MM/yyyy"
                        customInput={
                            <View style={dynamicStyles.dateInputTouchable}>
                                <Text style={dynamicStyles.dateInputText}>{displayValue}</Text>
                                <Ionicons name="calendar-outline" size={20} color={Colors[colorScheme].text} />
                            </View>
                        }
                    />
                </View>
            );
        }

        return (
            <View style={dynamicStyles.dateFieldContainer}>
                <ThemedText style={dynamicStyles.creditsLabel}>{label}</ThemedText>
                <TouchableOpacity
                    onPress={() => showDatePickerFor(label, value, onChange)}
                    style={dynamicStyles.dateInputTouchable}
                >
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                        <Text style={dynamicStyles.dateInputText}>{displayValue}</Text>
                        <Ionicons name="calendar-outline" size={20} color={Colors[colorScheme].text} />
                    </View>
                </TouchableOpacity>
            </View>
        );
    };
    const handlePaseLibreDateChange = (field, dateString) => { setPaseLibreData(prev => ({ ...prev, [field]: dateString })); };
    const handleQuickAddMembership = (months) => { const today = new Date(); const startStr = format(today, 'yyyy-MM-dd'); const endStr = format(months === 12 ? addYears(today, 1) : addMonths(today, months), 'yyyy-MM-dd'); setPaseLibreData({ desde: startStr, hasta: endStr }); };
    const handleSavePaseLibre = async () => {
        if (!selectedClient || !paseLibreData.desde || !paseLibreData.hasta) {
            return setAlertInfo({
                visible: true,
                title: 'Error',
                message: 'Debes seleccionar ambas fechas.',
                buttons: [{ text: 'OK', onPress: () => setAlertInfo((p) => ({ ...p, visible: false })) }],
            });
        }
        try {
            await apiClient.put(`/users/${selectedClient._id}/pase-libre`, {
                paseLibreDesde: paseLibreData.desde,
                paseLibreHasta: paseLibreData.hasta,
            });
            fetchAllData();
            setAlertInfo({
                visible: true,
                title: 'Éxito',
                message: 'Pase Libre actualizado.',
                buttons: [{ text: 'OK', onPress: () => setAlertInfo((p) => ({ ...p, visible: false })) }],
            });
        } catch (error) {
            setAlertInfo({
                visible: true,
                title: 'Error',
                message: 'No se pudo guardar el Pase Libre.',
                buttons: [{ text: 'OK', onPress: () => setAlertInfo((p) => ({ ...p, visible: false })) }],
            });
        }
    };
    const handleMembresiaDateChange = (field, dateString) => { setMembresiaData(prev => ({ ...prev, [field]: dateString })); };
    const handleQuickAddMembresia = (months) => { const today = new Date(); const startStr = format(today, 'yyyy-MM-dd'); const endStr = format(months === 12 ? addYears(today, 1) : addMonths(today, months), 'yyyy-MM-dd'); setMembresiaData({ desde: startStr, hasta: endStr }); };
    const handleSaveMembresia = async () => {
        if (!selectedClient || !membresiaData.desde || !membresiaData.hasta) {
            return setAlertInfo({
                visible: true,
                title: 'Error',
                message: 'Debes seleccionar ambas fechas.',
                buttons: [{ text: 'OK', onPress: () => setAlertInfo((p) => ({ ...p, visible: false })) }],
            });
        }
        try {
            await apiClient.put(`/users/${selectedClient._id}/membresia`, {
                membresiaDesde: membresiaData.desde,
                membresiaHasta: membresiaData.hasta,
            });
            fetchAllData();
            setAlertInfo({
                visible: true,
                title: 'Éxito',
                message: 'Membresía actualizada.',
                buttons: [{ text: 'OK', onPress: () => setAlertInfo((p) => ({ ...p, visible: false })) }],
            });
        } catch (error) {
            setAlertInfo({
                visible: true,
                title: 'Error',
                message: 'No se pudo guardar la Membresía.',
                buttons: [{ text: 'OK', onPress: () => setAlertInfo((p) => ({ ...p, visible: false })) }],
            });
        }
    };
    const handleMassEnrollDateChange = (field, dateString) => { setMassEnrollFilters(prev => ({ ...prev, [field]: dateString })); };
    const handleGeneralScan = async ({ data }) => { setScannerVisible(false); try { const response = await apiClient.post('/check-in/scan', { userId: data }); let messageDetail = 'No hay turnos pendientes para hoy.'; if (response.data.classes && response.data.classes.length > 0) { messageDetail = response.data.classes.map(c => `${c.nombre} ${c.horario}`).join('\n'); } else if (response.data.message.includes('finalizaron')) { messageDetail = 'Todos sus turnos de hoy ya finalizaron.'; } setAlertInfo({ visible: true, title: response.data.message, message: messageDetail, }); } catch (error) { setAlertInfo({ visible: true, title: 'Error de Check-in', message: error.response?.data?.message || 'No se pudo verificar al cliente.', }); } };
    const handleToggleUserStatus = async (user, newStatus) => { try { await apiClient.put(`/users/${user._id}/status`, { isActive: newStatus }); setUsers(currentUsers => currentUsers.map(u => u._id === user._id ? { ...u, isActive: newStatus } : u)); setEditingClientData(prev => ({ ...prev, isActive: newStatus })); setAlertInfo({ visible: true, title: 'Éxito', message: 'El estado del cliente ha sido actualizado.' }); } catch (error) { setAlertInfo({ visible: true, title: 'Error', message: error.response?.data?.message || 'No se pudo actualizar el estado.' }); setEditingClientData(prev => ({ ...prev, isActive: !newStatus })); } };
    const handleQuickRemovePaseLibre = (client) => { setAlertInfo({ visible: true, title: "Quitar Pase Libre", message: `¿Estás seguro de que quieres quitar el Pase Libre a ${client.nombre} ${client.apellido}?`, buttons: [ { text: "Cancelar", style: "cancel", onPress: () => setAlertInfo({ visible: false }) }, { text: "Quitar", style: "destructive", onPress: async () => { setAlertInfo({ visible: false }); try { await apiClient.delete(`/users/${client._id}/pase-libre`); setAlertInfo({ visible: true, title: 'Éxito', message: 'Pase Libre eliminado correctamente.', buttons: [{ text: 'OK', onPress: () => setAlertInfo({ visible: false }) }] }); fetchAllData(); } catch (error) { setAlertInfo({ visible: true, title: 'Error', message: error.response?.data?.message || 'No se pudo eliminar el Pase Libre.', buttons: [{ text: 'OK', onPress: () => setAlertInfo({ visible: false }) }] }); } } } ] }); };
    const handleQuickRemoveMembresia = (client) => { setAlertInfo({ visible: true, title: "Quitar Membresía", message: `¿Estás seguro de que quieres quitar la Membresía a ${client.nombre} ${client.apellido}?`, buttons: [ { text: "Cancelar", style: "cancel", onPress: () => setAlertInfo({ visible: false }) }, { text: "Quitar", style: "destructive", onPress: async () => { setAlertInfo({ visible: false }); try { await apiClient.delete(`/users/${client._id}/membresia`); setAlertInfo({ visible: true, title: 'Éxito', message: 'Membresía eliminada correctamente.', buttons: [{ text: 'OK', onPress: () => setAlertInfo({ visible: false }) }] }); fetchAllData(); } catch (error) { setAlertInfo({ visible: true, title: 'Error', message: error.response?.data?.message || 'No se pudo eliminar la Membresía.', buttons: [{ text: 'OK', onPress: () => setAlertInfo({ visible: false }) }] }); } } } ] }); };

    const handleUploadQrIngreso = async (client) => {
        try {
            const result = await ImagePicker.launchImageLibraryAsync({
                mediaTypes: ['images'],
                allowsEditing: true,
                aspect: [1, 1],
                quality: 0.8,
            });

            if (!result.canceled) {
                const imageUri = result.assets[0].uri;
                let filename = imageUri.split('/').pop() || 'qr.jpg';

                const formData = new FormData();
                if (Platform.OS === 'web') {
                    const response = await fetch(imageUri);
                    const blob = await response.blob();
                    formData.append('qrIngreso', blob, filename);
                } else {
                    const localUri = imageUri;
                    const match = /\.(\w+)$/.exec(filename);
                    const type = match ? `image/${match[1]}` : `image`;
                    formData.append('qrIngreso', {
                        uri: localUri,
                        name: filename,
                        type,
                    });
                }

                setAlertInfo({ visible: true, title: 'Subiendo...', message: 'Subiendo código QR...' });
                const response = await apiClient.post(`/users/${client._id}/qr-ingreso`, formData, {
                    headers: { 'Content-Type': 'multipart/form-data' },
                });
                
                setUsers(currentUsers => currentUsers.map(u => u._id === client._id ? { ...u, qrIngresoUrl: response.data.qrIngresoUrl } : u));
                setAlertInfo({ visible: true, title: 'Éxito', message: 'Código QR de ingreso actualizado.', buttons: [{ text: 'OK', onPress: () => setAlertInfo({ visible: false }) }] });
            }
        } catch (error) {
            setAlertInfo({ visible: true, title: 'Error', message: 'No se pudo subir el código QR.', buttons: [{ text: 'OK', onPress: () => setAlertInfo({ visible: false }) }] });
        }
    };

    const listEntranceEpoch = useEntranceEpoch('admin-users', searchTerm);

    // 🔥 FIX TECLADO 3: Envolvemos la tarjeta en useCallback
    const renderUserCard = useCallback(({ item, index }) => (
        <UserCardItem
            item={item}
            dynamicStyles={dynamicStyles}
            gymColor={gymColor}
            colorScheme={colorScheme}
            handleOpenBillingModal={handleOpenBillingModal}
            handleOpenCreditsModal={handleOpenCreditsModal}
            handleQuickRemovePaseLibre={handleQuickRemovePaseLibre}
            handleQuickRemoveMembresia={handleQuickRemoveMembresia}
            handleUploadQrIngreso={handleUploadQrIngreso}
            setSelectedMedicalOrderClient={setSelectedMedicalOrderClient}
            handleOpenEditModal={handleOpenEditModal}
            handleDeleteClient={handleDeleteClient}
            handleOpenStatsModal={setSelectedClientForStats}
            getTypeName={getTypeName}
            setSelectedProfesorForReviews={setSelectedProfesorForReviews}
            animationIndex={index}
            entranceEpoch={listEntranceEpoch}
        />
    ), [dynamicStyles, gymColor, colorScheme, handleOpenBillingModal, handleOpenCreditsModal, handleQuickRemovePaseLibre, handleQuickRemoveMembresia, handleUploadQrIngreso, setSelectedMedicalOrderClient, handleOpenEditModal, handleDeleteClient, setSelectedClientForStats, getTypeName, setSelectedProfesorForReviews, listEntranceEpoch]);

    // 🔥 FIX TECLADO 4: Extraemos las rutas fuera del SceneMap para que no se recreen al buscar
    const renderClientsRoute = () => (
        <View style={{flex: 1}}>
            <TouchableOpacity style={dynamicStyles.toggleStatsButton} onPress={() => setShowStats(!showStats)}>
                <ThemedText style={dynamicStyles.toggleStatsText}>{showStats ? 'Ocultar Estadísticas' : 'Ver Estadísticas'}</ThemedText>
                <Ionicons name={showStats ? "chevron-up" : "chevron-down"} size={16} color={gymColor} />
            </TouchableOpacity>

            {showStats && (
                <Animated.View
                    entering={FadeInDown.duration(220)}
                    exiting={FadeOutUp.duration(160)}
                    style={dynamicStyles.statsContainer}
                >
                    <StatCard label="Clientes Activos" value={`${subscriptionInfo.clientCount} / ${subscriptionInfo.clientLimit}`} icon={<Ionicons name="people" size={18} color={gymColor} />} color={Colors[colorScheme].text} action={() => setActiveModal('upgrade')} actionLabel="Ampliar" styles={dynamicStyles} style={{ flex: 1 }} />
                    <StatCard
                        label="Neto del día"
                        value={`$${Number(netToday || 0).toLocaleString('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`}
                        icon={<FontAwesome5 name="chart-line" size={16} color={netToday >= 0 ? '#1e7e34' : '#e74c3c'} />}
                        color={netToday >= 0 ? '#1e7e34' : '#e74c3c'}
                        styles={dynamicStyles}
                        style={{ flex: 1.3 }}
                    />
                </Animated.View>
            )}
            
            <View style={dynamicStyles.searchInputContainer}>
                <TextInput
                    style={dynamicStyles.searchInput}
                    placeholder="Buscar usuario..."
                    placeholderTextColor={Colors[colorScheme].icon}
                    value={searchTerm}
                    onChangeText={setSearchTerm}
                    // 🔥 Mejoras para el teclado móvil
                    autoCapitalize="none"
                    autoCorrect={false}
                    spellCheck={false}
                />
                <FontAwesome5 name="search" size={16} color={Colors[colorScheme].icon} style={dynamicStyles.searchIcon} />
            </View>
            
            <FlatList
                key={listEntranceEpoch}
                data={filteredData}
                renderItem={renderUserCard}
                keyExtractor={(item) => item._id}
                contentContainerStyle={{ paddingBottom: 100 }}
                ListEmptyComponent={<ThemedText style={dynamicStyles.emptyText}>No se encontraron usuarios.</ThemedText>}
                refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} tintColor={gymColor} />}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="none"
            />
            
            <TouchableOpacity style={dynamicStyles.fabScanner} onPress={() => setIsReceptionQrVisible(true)}>
                <Ionicons name="qr-code" size={28} color="#fff" />
            </TouchableOpacity>
            <TouchableOpacity style={dynamicStyles.fab} onPress={handleOpenAddModal}>
                <Ionicons name="add" size={32} color="#fff" />
            </TouchableOpacity>
        </View>
    );

    const renderCajaRoute = () => (
        <CajaModal
            embedded
            visible={routes[index]?.key === 'caja'}
            clients={users.filter((u) => u?.roles?.includes('cliente'))}
            onRefresh={fetchAllData}
        />
    );

    // 🔥 FIX TECLADO 5: Función estable de enrutamiento
    const renderScene = ({ route }) => {
        switch (route.key) {
            case 'clients': return renderClientsRoute();
            case 'caja': return renderCajaRoute();
            default: return null;
        }
    };

    if (loading) {
        return <ThemedView style={dynamicStyles.centered}><GymLogoSpinner size="large" color={gymColor} /></ThemedView>;
    }

    return (
        <ThemedView style={dynamicStyles.container} >
            

           
            <TabView 
                navigationState={{ index, routes }} 
                renderScene={renderScene} 
                onIndexChange={setIndex} 
                initialLayout={{ width: layout.width }} 
                renderTabBar={props => (
                    <TabBar 
                        {...props} 
                        style={{ backgroundColor: gymColor, paddingTop: Platform.OS === 'android' ? 10 : 0, borderBottomLeftRadius: 20, borderBottomRightRadius: 20, elevation: 4, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.15, shadowRadius: 4, marginBottom: 8 }} 
                        indicatorStyle={{ backgroundColor: '#ffffff', height: 3 }} 
                        renderLabel={({ route, focused }) => (
                            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                <Text style={{ 
                                    color: focused ? '#ffffff' : 'rgba(255,255,255,0.7)', 
                                    fontSize: 13, 
                                    fontWeight: 'bold', 
                                    textTransform: 'none' 
                                }}>
                                    {route.title}
                                </Text>
                                
                                {/* Badge de notificación leyendo directamente de la ruta */}
                                {route.badge > 0 && (
                                    <View style={{
                                        backgroundColor: '#e74c3c',
                                        minWidth: 18,
                                        height: 18,
                                        borderRadius: 9,
                                        justifyContent: 'center',
                                        alignItems: 'center',
                                        marginLeft: 6,
                                        paddingHorizontal: 4,
                                        borderWidth: 1,
                                        borderColor: gymColor // Borde del mismo color del fondo para que resalte
                                    }}>
                                        <Text style={{ color: '#fff', fontSize: 10, fontWeight: 'bold' }}>
                                            {route.badge}
                                        </Text>
                                    </View>
                                )}
                            </View>
                        )}
                    />
                )} 
            />

            {/* --- MODALES EXISTENTES (Intactos) --- */}
            <UpgradePlanModal visible={activeModal === 'upgrade'} onClose={() => setActiveModal(null)} onConfirm={handleUpgradePlan} currentCount={subscriptionInfo.clientCount} currentLimit={subscriptionInfo.clientLimit} gymColor={gymColor} />

            <Modal
                visible={showAddFormModal}
                transparent
                animationType="slide"
                onRequestClose={() => setShowAddFormModal(false)}
                statusBarTranslucent
                presentationStyle="overFullScreen"
            >
                <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' }}>
                    <KeyboardAwareSheet
                        onDismiss={() => setShowAddFormModal(false)}
                        backgroundColor={Colors[colorScheme].background}
                        borderRadius={20}
                        style={dynamicStyles.billingSheet}
                    >
                        <View style={dynamicStyles.creditsRoot}>
                            <View style={[dynamicStyles.creditsHeader, { backgroundColor: gymColor || '#1a5276' }]}>
                                <View style={{ flex: 1, paddingRight: 10 }}>
                                    <Text style={dynamicStyles.creditsHeaderKicker}>Nuevo usuario</Text>
                                    <Text style={dynamicStyles.creditsHeaderTitle} numberOfLines={1}>
                                        {`${newClientData.nombre || ''} ${newClientData.apellido || ''}`.trim() || 'Registrar socio'}
                                    </Text>
                                </View>
                                <TouchableOpacity onPress={() => setShowAddFormModal(false)} style={dynamicStyles.creditsCloseBtn} hitSlop={10}>
                                    <Ionicons name="close" size={22} color="#fff" />
                                </TouchableOpacity>
                            </View>

                            <ScrollView
                                keyboardShouldPersistTaps="handled"
                                keyboardDismissMode="interactive"
                                showsVerticalScrollIndicator={false}
                                contentContainerStyle={dynamicStyles.creditsScroll}
                            >
                                <View style={dynamicStyles.creditsCard}>
                                    <Text style={dynamicStyles.creditsCardTitle}>Datos personales</Text>
                                    <Text style={dynamicStyles.creditsCardSub}>Nombre, acceso y documento.</Text>

                                    <Text style={dynamicStyles.creditsLabel}>Nombre</Text>
                                    <TextInput
                                        style={dynamicStyles.creditsInput}
                                        value={newClientData.nombre}
                                        onChangeText={(text) => handleNewClientChange('nombre', text)}
                                        placeholder="Nombre"
                                        placeholderTextColor={Colors[colorScheme].icon}
                                    />
                                    <Text style={dynamicStyles.creditsLabel}>Apellido</Text>
                                    <TextInput
                                        style={dynamicStyles.creditsInput}
                                        value={newClientData.apellido}
                                        onChangeText={(text) => handleNewClientChange('apellido', text)}
                                        placeholder="Apellido"
                                        placeholderTextColor={Colors[colorScheme].icon}
                                    />
                                    <Text style={dynamicStyles.creditsLabel}>Email</Text>
                                    <TextInput
                                        style={dynamicStyles.creditsInput}
                                        keyboardType="email-address"
                                        autoCapitalize="none"
                                        value={newClientData.email}
                                        onChangeText={(text) => handleNewClientChange('email', text)}
                                        placeholder="email@ejemplo.com"
                                        placeholderTextColor={Colors[colorScheme].icon}
                                    />
                                    <Text style={dynamicStyles.creditsLabel}>Contraseña</Text>
                                    <TextInput
                                        style={dynamicStyles.creditsInput}
                                        secureTextEntry
                                        value={newClientData.contraseña}
                                        onChangeText={(text) => handleNewClientChange('contraseña', text)}
                                        placeholder="Contraseña"
                                        placeholderTextColor={Colors[colorScheme].icon}
                                    />
                                    <Text style={dynamicStyles.creditsLabel}>DNI</Text>
                                    <TextInput
                                        style={dynamicStyles.creditsInput}
                                        keyboardType="numeric"
                                        value={newClientData.dni}
                                        onChangeText={(text) => handleNewClientChange('dni', text)}
                                        placeholder="Documento"
                                        placeholderTextColor={Colors[colorScheme].icon}
                                    />
                                    <Text style={dynamicStyles.creditsLabel}>Fecha de nacimiento</Text>
                                    <View style={dynamicStyles.profileDateRow}>
                                        <TextInput
                                            style={[dynamicStyles.creditsInput, dynamicStyles.profileDatePart]}
                                            placeholder="DD"
                                            placeholderTextColor={Colors[colorScheme].icon}
                                            value={newClientDay}
                                            onChangeText={setNewClientDay}
                                            keyboardType="number-pad"
                                            maxLength={2}
                                        />
                                        <TextInput
                                            style={[dynamicStyles.creditsInput, dynamicStyles.profileDatePart]}
                                            placeholder="MM"
                                            placeholderTextColor={Colors[colorScheme].icon}
                                            value={newClientMonth}
                                            onChangeText={setNewClientMonth}
                                            keyboardType="number-pad"
                                            maxLength={2}
                                        />
                                        <TextInput
                                            style={[dynamicStyles.creditsInput, dynamicStyles.profileDatePartWide]}
                                            placeholder="AAAA"
                                            placeholderTextColor={Colors[colorScheme].icon}
                                            value={newClientYear}
                                            onChangeText={setNewClientYear}
                                            keyboardType="number-pad"
                                            maxLength={4}
                                        />
                                    </View>
                                </View>

                                <View style={[dynamicStyles.creditsCard, { marginTop: 12 }]}>
                                    <Text style={dynamicStyles.creditsCardTitle}>Contacto</Text>
                                    <Text style={dynamicStyles.creditsCardSub}>Teléfonos y obra social.</Text>

                                    <Text style={dynamicStyles.creditsLabel}>Teléfono</Text>
                                    <TextInput
                                        style={dynamicStyles.creditsInput}
                                        keyboardType="phone-pad"
                                        value={newClientData.numeroTelefono}
                                        onChangeText={(text) => handleNewClientChange('numeroTelefono', text)}
                                        placeholder="Teléfono"
                                        placeholderTextColor={Colors[colorScheme].icon}
                                    />
                                    <Text style={dynamicStyles.creditsLabel}>Teléfono de emergencia</Text>
                                    <TextInput
                                        style={dynamicStyles.creditsInput}
                                        keyboardType="phone-pad"
                                        value={newClientData.telefonoEmergencia}
                                        onChangeText={(text) => handleNewClientChange('telefonoEmergencia', text)}
                                        placeholder="Emergencia"
                                        placeholderTextColor={Colors[colorScheme].icon}
                                    />
                                    <Text style={dynamicStyles.creditsLabel}>Obra social</Text>
                                    <TextInput
                                        style={dynamicStyles.creditsInput}
                                        value={newClientData.obraSocial}
                                        onChangeText={(text) => handleNewClientChange('obraSocial', text)}
                                        placeholder="Obra social"
                                        placeholderTextColor={Colors[colorScheme].icon}
                                    />
                                </View>

                                <View style={[dynamicStyles.creditsCard, { marginTop: 12 }]}>
                                    <Text style={dynamicStyles.creditsCardTitle}>Rol</Text>
                                    <Text style={dynamicStyles.creditsCardSub}>Tipo de cuenta del nuevo usuario. Podés elegir más de uno.</Text>

                                    <Text style={dynamicStyles.creditsLabel}>Seleccionar roles</Text>
                                    <View style={dynamicStyles.roleChipRow}>
                                        {ROLE_OPTIONS.map((opt) => {
                                            const selected = (newClientData.roles || []).includes(opt.id);
                                            return (
                                                <TouchableOpacity
                                                    key={`add_role_${opt.id}`}
                                                    style={[dynamicStyles.roleChip, selected && dynamicStyles.roleChipSelected]}
                                                    onPress={() => handleNewClientChange('roles', toggleRoleSelection(newClientData.roles, opt.id))}
                                                    activeOpacity={0.8}
                                                >
                                                    <Ionicons name={selected ? 'checkmark-circle' : 'ellipse-outline'} size={16} color={selected ? '#fff' : Colors[colorScheme].icon} />
                                                    <Text style={[dynamicStyles.roleChipText, selected && dynamicStyles.roleChipTextSelected]}>{opt.label}</Text>
                                                </TouchableOpacity>
                                            );
                                        })}
                                    </View>
                                </View>

                                <TouchableOpacity
                                    style={[dynamicStyles.creditsPrimaryBtn, { backgroundColor: gymColor || '#1a5276', marginTop: 16 }]}
                                    onPress={handleAddClientSubmit}
                                    activeOpacity={0.85}
                                >
                                    <Ionicons name="person-add-outline" size={18} color="#fff" />
                                    <Text style={dynamicStyles.creditsPrimaryBtnText}>Registrar socio</Text>
                                </TouchableOpacity>
                            </ScrollView>
                        </View>
                    </KeyboardAwareSheet>
                <CustomAlert
                    inline
                    visible={alertInfo.visible}
                    title={alertInfo.title}
                    message={alertInfo.message}
                    buttons={alertInfo.buttons}
                    onClose={() => setAlertInfo((prev) => ({ ...prev, visible: false }))}
                    gymColor={gymColor}
                />
                </View>
            </Modal>

            <Modal
                visible={showEditFormModal}
                transparent
                animationType="slide"
                onRequestClose={() => setShowEditFormModal(false)}
                statusBarTranslucent
                presentationStyle="overFullScreen"
            >
                <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' }}>
                <KeyboardAwareSheet
                    onDismiss={() => setShowEditFormModal(false)}
                    backgroundColor={Colors[colorScheme].background}
                    borderRadius={20}
                    style={dynamicStyles.billingSheet}
                >
                    {editingClientData && (
                        <View style={dynamicStyles.creditsRoot}>
                            <View style={[dynamicStyles.creditsHeader, { backgroundColor: gymColor || '#1a5276' }]}>
                                <View style={{ flex: 1, paddingRight: 10 }}>
                                    <Text style={dynamicStyles.creditsHeaderKicker}>Editar perfil</Text>
                                    <Text style={dynamicStyles.creditsHeaderTitle} numberOfLines={1}>
                                        {`${editingClientData.nombre || ''} ${editingClientData.apellido || ''}`.trim() || 'Socio'}
                                    </Text>
                                </View>
                                <TouchableOpacity onPress={() => setShowEditFormModal(false)} style={dynamicStyles.creditsCloseBtn} hitSlop={10}>
                                    <Ionicons name="close" size={22} color="#fff" />
                                </TouchableOpacity>
                            </View>

                            <ScrollView
                                keyboardShouldPersistTaps="handled"
                                keyboardDismissMode="interactive"
                                showsVerticalScrollIndicator={false}
                                contentContainerStyle={dynamicStyles.creditsScroll}
                            >
                                <View style={dynamicStyles.creditsCard}>
                                    <Text style={dynamicStyles.creditsCardTitle}>Datos personales</Text>
                                    <Text style={dynamicStyles.creditsCardSub}>Nombre, documento y fecha de nacimiento.</Text>

                                    <Text style={dynamicStyles.creditsLabel}>Nombre</Text>
                                    <TextInput
                                        style={dynamicStyles.creditsInput}
                                        value={editingClientData.nombre}
                                        onChangeText={(text) => handleEditingClientChange('nombre', text)}
                                        placeholderTextColor={Colors[colorScheme].icon}
                                    />
                                    <Text style={dynamicStyles.creditsLabel}>Apellido</Text>
                                    <TextInput
                                        style={dynamicStyles.creditsInput}
                                        value={editingClientData.apellido}
                                        onChangeText={(text) => handleEditingClientChange('apellido', text)}
                                        placeholderTextColor={Colors[colorScheme].icon}
                                    />
                                    <Text style={dynamicStyles.creditsLabel}>Email</Text>
                                    <TextInput
                                        style={dynamicStyles.creditsInput}
                                        keyboardType="email-address"
                                        autoCapitalize="none"
                                        value={editingClientData.email}
                                        onChangeText={(text) => handleEditingClientChange('email', text)}
                                        placeholderTextColor={Colors[colorScheme].icon}
                                    />
                                    <Text style={dynamicStyles.creditsLabel}>DNI</Text>
                                    <TextInput
                                        style={dynamicStyles.creditsInput}
                                        keyboardType="numeric"
                                        value={editingClientData.dni}
                                        onChangeText={(text) => handleEditingClientChange('dni', text)}
                                        placeholderTextColor={Colors[colorScheme].icon}
                                    />
                                    <Text style={dynamicStyles.creditsLabel}>Fecha de nacimiento</Text>
                                    <View style={dynamicStyles.profileDateRow}>
                                        <TextInput
                                            style={[dynamicStyles.creditsInput, dynamicStyles.profileDatePart]}
                                            placeholder="DD"
                                            placeholderTextColor={Colors[colorScheme].icon}
                                            value={editingClientDay}
                                            onChangeText={setEditingClientDay}
                                            keyboardType="number-pad"
                                            maxLength={2}
                                        />
                                        <TextInput
                                            style={[dynamicStyles.creditsInput, dynamicStyles.profileDatePart]}
                                            placeholder="MM"
                                            placeholderTextColor={Colors[colorScheme].icon}
                                            value={editingClientMonth}
                                            onChangeText={setEditingClientMonth}
                                            keyboardType="number-pad"
                                            maxLength={2}
                                        />
                                        <TextInput
                                            style={[dynamicStyles.creditsInput, dynamicStyles.profileDatePartWide]}
                                            placeholder="AAAA"
                                            placeholderTextColor={Colors[colorScheme].icon}
                                            value={editingClientYear}
                                            onChangeText={setEditingClientYear}
                                            keyboardType="number-pad"
                                            maxLength={4}
                                        />
                                    </View>
                                </View>

                                <View style={[dynamicStyles.creditsCard, { marginTop: 12 }]}>
                                    <Text style={dynamicStyles.creditsCardTitle}>Contacto</Text>
                                    <Text style={dynamicStyles.creditsCardSub}>Teléfonos y obra social.</Text>

                                    <Text style={dynamicStyles.creditsLabel}>Teléfono</Text>
                                    <TextInput
                                        style={dynamicStyles.creditsInput}
                                        keyboardType="phone-pad"
                                        value={editingClientData.numeroTelefono}
                                        onChangeText={(text) => handleEditingClientChange('numeroTelefono', text)}
                                        placeholderTextColor={Colors[colorScheme].icon}
                                    />
                                    <Text style={dynamicStyles.creditsLabel}>Teléfono de emergencia</Text>
                                    <TextInput
                                        style={dynamicStyles.creditsInput}
                                        keyboardType="phone-pad"
                                        value={editingClientData.telefonoEmergencia}
                                        onChangeText={(text) => handleEditingClientChange('telefonoEmergencia', text)}
                                        placeholderTextColor={Colors[colorScheme].icon}
                                    />
                                    <Text style={dynamicStyles.creditsLabel}>Obra social</Text>
                                    <TextInput
                                        style={dynamicStyles.creditsInput}
                                        value={editingClientData.obraSocial}
                                        onChangeText={(text) => handleEditingClientChange('obraSocial', text)}
                                        placeholderTextColor={Colors[colorScheme].icon}
                                    />
                                </View>

                                <View style={[dynamicStyles.creditsCard, { marginTop: 12 }]}>
                                    <Text style={dynamicStyles.creditsCardTitle}>Acceso y permisos</Text>
                                    <Text style={dynamicStyles.creditsCardSub}>Rol, estado de cuenta y sucursales.</Text>

                                    <Text style={dynamicStyles.creditsLabel}>Roles</Text>
                                    <View style={dynamicStyles.roleChipRow}>
                                        {ROLE_OPTIONS.map((opt) => {
                                            const selected = (editingClientData.roles || []).includes(opt.id);
                                            return (
                                                <TouchableOpacity
                                                    key={`edit_role_${opt.id}`}
                                                    style={[dynamicStyles.roleChip, selected && dynamicStyles.roleChipSelected]}
                                                    onPress={() => handleEditingClientChange('roles', toggleRoleSelection(editingClientData.roles, opt.id))}
                                                    activeOpacity={0.8}
                                                >
                                                    <Ionicons name={selected ? 'checkmark-circle' : 'ellipse-outline'} size={16} color={selected ? '#fff' : Colors[colorScheme].icon} />
                                                    <Text style={[dynamicStyles.roleChipText, selected && dynamicStyles.roleChipTextSelected]}>{opt.label}</Text>
                                                </TouchableOpacity>
                                            );
                                        })}
                                    </View>

                                    <View style={dynamicStyles.profileSwitchRow}>
                                        <View style={{ flex: 1, paddingRight: 12 }}>
                                            <Text style={dynamicStyles.profileSwitchTitle}>Cuenta activa</Text>
                                            <Text style={dynamicStyles.profileSwitchSub}>Permite o bloquea el ingreso a la app.</Text>
                                        </View>
                                        <Switch
                                            value={editingClientData.isActive}
                                            onValueChange={(value) => handleToggleUserStatus(editingClientData, value)}
                                            trackColor={{ false: '#767577', true: gymColor || '#1a5276' }}
                                            thumbColor="#f4f3f4"
                                        />
                                    </View>

                                    <View style={dynamicStyles.profileSwitchRow}>
                                        <View style={{ flex: 1, paddingRight: 12 }}>
                                            <Text style={dynamicStyles.profileSwitchTitle}>Todas las sucursales</Text>
                                            <Text style={dynamicStyles.profileSwitchSub}>Puede tomar turnos en cualquier sede.</Text>
                                        </View>
                                        <Switch
                                            value={editingClientData.todasLasSucursales !== undefined ? editingClientData.todasLasSucursales : true}
                                            onValueChange={(val) => handleEditingClientChange('todasLasSucursales', val)}
                                            trackColor={{ false: '#767577', true: gymColor || '#1a5276' }}
                                            thumbColor="#f4f3f4"
                                        />
                                    </View>

                                    {editingClientData.todasLasSucursales === false && sucursales && sucursales.length > 0 && (
                                        <View style={dynamicStyles.profileBranchBox}>
                                            <Text style={dynamicStyles.creditsLabel}>Sucursales permitidas</Text>
                                            {sucursales.map((suc) => {
                                                const isSelected = (editingClientData.sucursales || []).some((s) => (typeof s === 'object' ? s._id : s) === suc._id);
                                                return (
                                                    <TouchableOpacity
                                                        key={suc._id}
                                                        style={dynamicStyles.profileBranchRow}
                                                        onPress={() => {
                                                            const current = editingClientData.sucursales || [];
                                                            const exists = current.some((s) => (typeof s === 'object' ? s._id : s) === suc._id);
                                                            const updated = exists
                                                                ? current.filter((s) => (typeof s === 'object' ? s._id : s) !== suc._id)
                                                                : [...current, suc._id];
                                                            handleEditingClientChange('sucursales', updated);
                                                        }}
                                                        activeOpacity={0.8}
                                                    >
                                                        <Ionicons
                                                            name={isSelected ? 'checkbox' : 'square-outline'}
                                                            size={22}
                                                            color={isSelected ? (gymColor || '#1a5276') : Colors[colorScheme].icon}
                                                            style={{ marginRight: 10 }}
                                                        />
                                                        <Text style={dynamicStyles.profileBranchText}>{suc.nombre}</Text>
                                                    </TouchableOpacity>
                                                );
                                            })}
                                        </View>
                                    )}
                                </View>

                                <TouchableOpacity
                                    style={[dynamicStyles.creditsPrimaryBtn, { backgroundColor: gymColor || '#1a5276', marginTop: 16 }]}
                                    onPress={handleUpdateClientSubmit}
                                    activeOpacity={0.85}
                                >
                                    <Ionicons name="save-outline" size={18} color="#fff" />
                                    <Text style={dynamicStyles.creditsPrimaryBtnText}>Guardar cambios</Text>
                                </TouchableOpacity>
                            </ScrollView>
                        </View>
                    )}
                </KeyboardAwareSheet>
                <CustomAlert
                    inline
                    visible={alertInfo.visible}
                    title={alertInfo.title}
                    message={alertInfo.message}
                    buttons={alertInfo.buttons}
                    onClose={() => setAlertInfo((prev) => ({ ...prev, visible: false }))}
                    gymColor={gymColor}
                />
                </View>
            </Modal>

            <Modal
                visible={billingModalVisible}
                transparent
                animationType="slide"
                onRequestClose={() => setBillingModalVisible(false)}
                statusBarTranslucent
                presentationStyle="overFullScreen"
            >
                <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' }}>
                    <KeyboardAwareSheet
                        onDismiss={() => setBillingModalVisible(false)}
                        backgroundColor={Colors[colorScheme].background}
                        borderRadius={20}
                        style={dynamicStyles.billingSheet}
                    >
                        {selectedClient && (
                            <BillingModalContent
                                client={selectedClient}
                                onClose={() => setBillingModalVisible(false)}
                                onRefresh={fetchAllData}
                                sucursales={sucursales}
                            />
                        )}
                    </KeyboardAwareSheet>
                    <CustomAlert
                        inline
                        visible={alertInfo.visible}
                        title={alertInfo.title}
                        message={alertInfo.message}
                        buttons={alertInfo.buttons}
                        onClose={() => setAlertInfo((prev) => ({ ...prev, visible: false }))}
                        gymColor={gymColor}
                    />
                </View>
            </Modal>
        
            <Modal
                visible={creditsModalVisible && !datePickerConfig.visible}
                transparent
                animationType="slide"
                onRequestClose={() => setCreditsModalVisible(false)}
                statusBarTranslucent
                presentationStyle="overFullScreen"
            >
                <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' }}>
                <KeyboardAwareSheet
                    onDismiss={() => setCreditsModalVisible(false)}
                    backgroundColor={Colors[colorScheme].background}
                    borderRadius={20}
                    style={dynamicStyles.billingSheet}
                >
                    <View style={dynamicStyles.creditsRoot}>
                        <View style={[dynamicStyles.creditsHeader, { backgroundColor: gymColor || '#1a5276' }]}>
                            <View style={{ flex: 1, paddingRight: 10 }}>
                                <Text style={dynamicStyles.creditsHeaderKicker}>Gestionar plan</Text>
                                <Text style={dynamicStyles.creditsHeaderTitle} numberOfLines={1}>
                                    {`${selectedClient?.nombre || ''} ${selectedClient?.apellido || ''}`.trim() || 'Socio'}
                                </Text>
                            </View>
                            <TouchableOpacity onPress={() => setCreditsModalVisible(false)} style={dynamicStyles.creditsCloseBtn} hitSlop={10}>
                                <Ionicons name="close" size={22} color="#fff" />
                            </TouchableOpacity>
                        </View>

                        <View style={dynamicStyles.creditsTabBar}>
                            {[
                                { id: 'credits', label: 'Créditos', icon: 'ticket-outline' },
                                { id: 'freeAccess', label: 'Libre', icon: 'infinite-outline' },
                                { id: 'membership', label: 'Membresía', icon: 'id-card-outline' },
                                { id: 'fixedSchedule', label: 'Horario', icon: 'calendar-outline' },
                                { id: 'postpone', label: 'Posponer', icon: 'time-outline' },
                            ].map((tab) => {
                                const selected = creditsModalTab === tab.id;
                                return (
                                    <TouchableOpacity
                                        key={tab.id}
                                        style={[dynamicStyles.creditsTabBtn, selected && { backgroundColor: gymColor || '#1a5276' }]}
                                        onPress={() => setCreditsModalTab(tab.id)}
                                        activeOpacity={0.85}
                                    >
                                        <Ionicons name={tab.icon} size={14} color={selected ? '#fff' : Colors[colorScheme].text} />
                                        <Text style={[dynamicStyles.creditsTabText, selected && { color: '#fff' }]} numberOfLines={1}>
                                            {tab.label}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>

                        <ScrollView
                            keyboardShouldPersistTaps="handled"
                            keyboardDismissMode="interactive"
                            showsVerticalScrollIndicator={false}
                            contentContainerStyle={dynamicStyles.creditsScroll}
                        >
                            {creditsModalTab === 'credits' && (
                                <View style={dynamicStyles.creditsCard}>
                                    <Text style={dynamicStyles.creditsCardTitle}>Carga de créditos</Text>
                                    <Text style={dynamicStyles.creditsCardSub}>Sumá o restá créditos por tipo de turno.</Text>

                                    {selectedClient && Object.values(selectedClient.creditosPorTipo || {}).some(amount => amount > 0) && (
                                        <View style={dynamicStyles.creditsChipsWrap}>
                                            {Object.entries(selectedClient.creditosPorTipo || {}).map(([typeId, amount]) => {
                                                if (amount > 0) {
                                                    return (
                                                        <View key={typeId} style={[dynamicStyles.creditChip, { backgroundColor: (gymColor || '#1a5276') + '18', borderColor: (gymColor || '#1a5276') + '44' }]}>
                                                            <Text style={[dynamicStyles.creditText, { color: gymColor || '#1a5276' }]}>{getTypeName(typeId)}: {amount}</Text>
                                                        </View>
                                                    );
                                                }
                                                return null;
                                            })}
                                        </View>
                                    )}

                                    <Text style={dynamicStyles.creditsLabel}>Tipo de turno</Text>
                                    <TouchableOpacity style={dynamicStyles.creditsSelect} onPress={() => setActiveModal('creditsClassType')}>
                                        <ThemedText style={dynamicStyles.filterButtonText}>{getDisplayName(planData.tipoClaseId, 'classType')}</ThemedText>
                                        <Ionicons name="chevron-down" size={16} color={Colors[colorScheme].text} />
                                    </TouchableOpacity>

                                    <Text style={dynamicStyles.creditsLabel}>Créditos a modificar (+/-)</Text>
                                    <TextInput
                                        style={dynamicStyles.creditsInput}
                                        value={planData.creditsToAdd}
                                        onChangeText={text => setPlanData(prev => ({ ...prev, creditsToAdd: text }))}
                                        placeholder="Ej: 8 o -2"
                                        placeholderTextColor={Colors[colorScheme].icon}
                                        autoCapitalize="none"
                                        autoCorrect={false}
                                    />

                                    <CreditsPlanSaleBlock
                                        key={`sale-credits-${selectedClient?._id}`}
                                        kind="credits"
                                        clientId={selectedClient?._id}
                                        packages={packagesForCreditsTab}
                                        discounts={cajaDiscounts}
                                        sucursales={sucursales}
                                        customItem={customSaleItemCredits}
                                        accent={gymColor || '#1a5276'}
                                        colors={Colors[colorScheme]}
                                        onAlert={showCreditsAlert}
                                        onSuccess={() => {
                                            fetchAllData();
                                        }}
                                    />

                                    <TouchableOpacity
                                        style={[dynamicStyles.creditsPrimaryBtn, { backgroundColor: gymColor || '#1a5276', marginTop: 16 }]}
                                        onPress={handlePlanSubmit}
                                        activeOpacity={0.85}
                                    >
                                        <Ionicons name="checkmark-circle-outline" size={18} color="#fff" />
                                        <Text style={dynamicStyles.creditsPrimaryBtnText}>Aplicar sin cobro</Text>
                                    </TouchableOpacity>
                                </View>
                            )}

                            {creditsModalTab === 'freeAccess' && (
                                <View style={dynamicStyles.creditsCard}>
                                    <Text style={dynamicStyles.creditsCardTitle}>Acceso libre</Text>
                                    <Text style={dynamicStyles.creditsCardSub}>Turnos ilimitados + QR de ingreso.</Text>

                                    <Text style={dynamicStyles.creditsLabel}>Duración rápida (desde hoy)</Text>
                                    <View style={dynamicStyles.quickRow}>
                                        {[
                                            { label: '+1 Mes', months: 1 },
                                            { label: '+3 Meses', months: 3 },
                                            { label: '+6 Meses', months: 6 },
                                            { label: '+1 Año', months: 12 },
                                        ].map((item) => (
                                            <TouchableOpacity
                                                key={item.label}
                                                style={[dynamicStyles.quickChip, { backgroundColor: gymColor || '#1a5276' }]}
                                                onPress={() => handleQuickAddMembership(item.months)}
                                            >
                                                <Text style={dynamicStyles.quickChipText}>{item.label}</Text>
                                            </TouchableOpacity>
                                        ))}
                                    </View>

                                    <View style={[dynamicStyles.row, dynamicStyles.dateRowElevated]}>
                                        <View style={{ flex: 1, marginRight: 6 }}>
                                            {renderDateField('Desde', paseLibreData.desde, (val) => handlePaseLibreDateChange('desde', val))}
                                        </View>
                                        <View style={{ flex: 1, marginLeft: 6 }}>
                                            {renderDateField('Hasta', paseLibreData.hasta, (val) => handlePaseLibreDateChange('hasta', val))}
                                        </View>
                                    </View>

                                    <CreditsPlanSaleBlock
                                        key={`sale-pase-${selectedClient?._id}`}
                                        kind="pase"
                                        clientId={selectedClient?._id}
                                        packages={packagesForCreditsTab}
                                        discounts={cajaDiscounts}
                                        sucursales={sucursales}
                                        customItem={customSaleItemPase}
                                        accent={gymColor || '#1a5276'}
                                        colors={Colors[colorScheme]}
                                        onAlert={showCreditsAlert}
                                        onSuccess={() => {
                                            fetchAllData();
                                        }}
                                    />

                                    <TouchableOpacity
                                        style={[dynamicStyles.creditsPrimaryBtn, dynamicStyles.creditsPrimaryBtnLow, { backgroundColor: gymColor || '#1a5276' }]}
                                        onPress={handleSavePaseLibre}
                                        activeOpacity={0.85}
                                    >
                                        <Ionicons name="infinite-outline" size={18} color="#fff" />
                                        <Text style={dynamicStyles.creditsPrimaryBtnText}>Activar sin cobro</Text>
                                    </TouchableOpacity>
                                </View>
                            )}

                            {creditsModalTab === 'membership' && (
                                <View style={dynamicStyles.creditsCard}>
                                    <Text style={dynamicStyles.creditsCardTitle}>Membresía</Text>
                                    <Text style={dynamicStyles.creditsCardSub}>Acceso solo por QR (sin turnos).</Text>

                                    <Text style={dynamicStyles.creditsLabel}>Duración rápida (desde hoy)</Text>
                                    <View style={dynamicStyles.quickRow}>
                                        {[
                                            { label: '+1 Mes', months: 1 },
                                            { label: '+3 Meses', months: 3 },
                                            { label: '+6 Meses', months: 6 },
                                            { label: '+1 Año', months: 12 },
                                        ].map((item) => (
                                            <TouchableOpacity
                                                key={item.label}
                                                style={[dynamicStyles.quickChip, { backgroundColor: gymColor || '#1a5276' }]}
                                                onPress={() => handleQuickAddMembresia(item.months)}
                                            >
                                                <Text style={dynamicStyles.quickChipText}>{item.label}</Text>
                                            </TouchableOpacity>
                                        ))}
                                    </View>

                                    <View style={[dynamicStyles.row, dynamicStyles.dateRowElevated]}>
                                        <View style={{ flex: 1, marginRight: 6 }}>
                                            {renderDateField('Desde', membresiaData.desde, (val) => handleMembresiaDateChange('desde', val))}
                                        </View>
                                        <View style={{ flex: 1, marginLeft: 6 }}>
                                            {renderDateField('Hasta', membresiaData.hasta, (val) => handleMembresiaDateChange('hasta', val))}
                                        </View>
                                    </View>

                                    <CreditsPlanSaleBlock
                                        key={`sale-membresia-${selectedClient?._id}`}
                                        kind="membresia"
                                        clientId={selectedClient?._id}
                                        packages={packagesForCreditsTab}
                                        discounts={cajaDiscounts}
                                        sucursales={sucursales}
                                        customItem={customSaleItemMembresia}
                                        accent={gymColor || '#1a5276'}
                                        colors={Colors[colorScheme]}
                                        onAlert={showCreditsAlert}
                                        onSuccess={() => {
                                            fetchAllData();
                                        }}
                                    />

                                    <TouchableOpacity
                                        style={[dynamicStyles.creditsPrimaryBtn, dynamicStyles.creditsPrimaryBtnLow, { backgroundColor: gymColor || '#1a5276' }]}
                                        onPress={handleSaveMembresia}
                                        activeOpacity={0.85}
                                    >
                                        <Ionicons name="id-card-outline" size={18} color="#fff" />
                                        <Text style={dynamicStyles.creditsPrimaryBtnText}>Activar sin cobro</Text>
                                    </TouchableOpacity>
                                </View>
                            )}

                            {creditsModalTab === 'fixedSchedule' && (
                                <View style={dynamicStyles.creditsCard}>
                                    <Text style={dynamicStyles.creditsCardTitle}>Horario fijo</Text>
                                    <Text style={dynamicStyles.creditsCardSub}>Buscá e inscribí al socio en un plan recurrente.</Text>

                                    <Text style={dynamicStyles.creditsLabel}>Tipo de turno</Text>
                                    <TouchableOpacity style={dynamicStyles.creditsSelect} onPress={() => setActiveModal('massEnrollClassType')}>
                                        <ThemedText style={dynamicStyles.filterButtonText}>{getDisplayName(massEnrollFilters.tipoClaseId, 'classType')}</ThemedText>
                                        <Ionicons name="chevron-down" size={16} color={Colors[colorScheme].text} />
                                    </TouchableOpacity>

                                    <Text style={dynamicStyles.creditsLabel}>Días de la semana</Text>
                                    <View style={dynamicStyles.weekDayContainer}>
                                        {['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'].map(day => (
                                            <TouchableOpacity
                                                key={day}
                                                onPress={() => handleDaySelection(day)}
                                                style={[dynamicStyles.dayChip, massEnrollFilters.diasDeSemana.includes(day) && dynamicStyles.dayChipSelected]}
                                            >
                                                <Text style={massEnrollFilters.diasDeSemana.includes(day) ? dynamicStyles.dayChipTextSelected : dynamicStyles.dayChipText}>
                                                    {day.substring(0, 3)}
                                                </Text>
                                            </TouchableOpacity>
                                        ))}
                                    </View>

                                    <View style={[dynamicStyles.row, dynamicStyles.dateRowElevated]}>
                                        <View style={{ flex: 1, marginRight: 6 }}>
                                            {renderDateField('Desde', massEnrollFilters.fechaInicio, (val) => handleMassEnrollDateChange('fechaInicio', val))}
                                        </View>
                                        <View style={{ flex: 1, marginLeft: 6 }}>
                                            {renderDateField('Hasta', massEnrollFilters.fechaFin, (val) => handleMassEnrollDateChange('fechaFin', val))}
                                        </View>
                                    </View>

                                    <TouchableOpacity
                                        style={[dynamicStyles.creditsPrimaryBtn, { backgroundColor: gymColor || '#1a5276', opacity: isLoadingSlots ? 0.7 : 1 }]}
                                        onPress={findAvailableSlots}
                                        disabled={isLoadingSlots}
                                        activeOpacity={0.85}
                                    >
                                        <Ionicons name="search-outline" size={18} color="#fff" />
                                        <Text style={dynamicStyles.creditsPrimaryBtnText}>{isLoadingSlots ? 'Buscando...' : 'Buscar horarios'}</Text>
                                    </TouchableOpacity>

                                    {Object.keys(availableSlotsByDay).length > 0 && (massEnrollFilters.diasDeSemana || []).map((day) => {
                                        const daySlots = availableSlotsByDay[day] || [];
                                        const selectedForDay = selectedSlotsByDay[day] || null;
                                        return (
                                            <View key={`day_group_${day}`} style={{ marginTop: 12 }}>
                                                <Text style={[dynamicStyles.creditsLabel, { marginBottom: 6 }]}>
                                                    {day} {selectedForDay ? `· ${selectedForDay.horaInicio}–${selectedForDay.horaFin}hs` : ''}
                                                </Text>
                                                {daySlots.length === 0 ? (
                                                    <Text style={{ fontSize: 13, color: Colors[colorScheme].icon, fontStyle: 'italic', marginBottom: 4 }}>
                                                        Sin turnos disponibles para {day}.
                                                    </Text>
                                                ) : (
                                                    daySlots.map((slot, index) => {
                                                        let teacherText = 'Sin profesor asignado';
                                                        let teacherIdForKey = 'sin-profe';

                                                        if (slot.profesores && slot.profesores.length > 0) {
                                                            teacherText = slot.profesores.map(p => p ? `${p.nombre} ${p.apellido || ''}`.trim() : '').join(', ');
                                                            teacherIdForKey = slot.profesores.map(p => p._id).join('_');
                                                        } else if (slot.profesor && slot.profesor.nombre) {
                                                            teacherText = `${slot.profesor.nombre} ${slot.profesor.apellido || ''}`.trim();
                                                            teacherIdForKey = slot.profesor._id;
                                                        }

                                                        const dataId = `${day}-${slot.nombre}-${slot.tipoClase?._id}-${slot.horaInicio}-${teacherIdForKey}`;
                                                        let isSelected = false;
                                                        if (selectedForDay) {
                                                            let selTeacherId = 'sin-profe';
                                                            if (selectedForDay.profesores?.length > 0) { selTeacherId = selectedForDay.profesores.map(p => p._id).join('_'); }
                                                            else if (selectedForDay.profesor?._id) { selTeacherId = selectedForDay.profesor._id; }
                                                            const selDataId = `${day}-${selectedForDay.nombre}-${selectedForDay.tipoClase?._id}-${selectedForDay.horaInicio}-${selTeacherId}`;
                                                            isSelected = dataId === selDataId;
                                                        }

                                                        return (
                                                            <TouchableOpacity
                                                                key={`slot_${day}_${index}_${dataId}`}
                                                                style={[dynamicStyles.slotItem, isSelected && dynamicStyles.slotItemSelected]}
                                                                onPress={() => {
                                                                    setSelectedSlotsByDay((prev) => {
                                                                        const next = { ...prev };
                                                                        if (isSelected) {
                                                                            delete next[day];
                                                                        } else {
                                                                            next[day] = slot;
                                                                        }
                                                                        return next;
                                                                    });
                                                                }}
                                                            >
                                                                <Text style={isSelected ? dynamicStyles.slotTextSelected : dynamicStyles.slotText}>
                                                                    {slot.nombre || 'Turno'} · {teacherText} · {slot.horaInicio}–{slot.horaFin}hs
                                                                </Text>
                                                            </TouchableOpacity>
                                                        );
                                                    })
                                                )}
                                            </View>
                                        );
                                    })}

                                    {customSaleItemHorario && (
                                        <CreditsPlanSaleBlock
                                            key={`sale-horario-${selectedClient?._id}-${selectedHorariosPorDia.map(h => `${h.dia}-${h.horaInicio}`).join('_')}`}
                                            kind="horario_fijo"
                                            clientId={selectedClient?._id}
                                            packages={[]}
                                            discounts={cajaDiscounts}
                                            sucursales={sucursales}
                                            customItem={customSaleItemHorario}
                                            showPackages={false}
                                            accent={gymColor || '#1a5276'}
                                            colors={Colors[colorScheme]}
                                            onAlert={showCreditsAlert}
                                            onSuccess={() => {
                                                fetchAllData();
                                                setSelectedSlotsByDay({});
                                                setAvailableSlotsByDay({});
                                            }}
                                        />
                                    )}

                                    {selectedHorariosPorDia.length > 0 && (
                                        <TouchableOpacity
                                            style={[dynamicStyles.creditsPrimaryBtn, { backgroundColor: gymColor || '#1a5276', marginTop: 16 }]}
                                            onPress={handleMassEnrollSubmit}
                                            activeOpacity={0.85}
                                        >
                                            <Ionicons name="person-add-outline" size={18} color="#fff" />
                                            <Text style={dynamicStyles.creditsPrimaryBtnText}>Inscribir sin cobro</Text>
                                        </TouchableOpacity>
                                    )}
                                </View>
                            )}

                            {creditsModalTab === 'postpone' && (
                                <View style={dynamicStyles.creditsCard}>
                                    <Text style={dynamicStyles.creditsCardTitle}>Posponer vencimiento</Text>
                                    <Text style={dynamicStyles.creditsCardSub}>
                                        Elegí un lote de créditos (o acceso libre / membresía) y cuántos días moverlo.
                                    </Text>

                                    <Text style={dynamicStyles.creditsLabel}>Qué posponer</Text>
                                    {postponeTargets.length === 0 ? (
                                        <Text style={{ color: Colors[colorScheme].icon, fontSize: 13, paddingVertical: 8 }}>
                                            Este socio no tiene vencimientos activos para posponer.
                                        </Text>
                                    ) : (
                                        postponeTargets.map((item) => {
                                            const selected = postponeTargetKey === item.key;
                                            return (
                                                <TouchableOpacity
                                                    key={item.key}
                                                    style={{
                                                        flexDirection: 'row',
                                                        alignItems: 'center',
                                                        gap: 10,
                                                        paddingVertical: 12,
                                                        borderBottomWidth: StyleSheet.hairlineWidth,
                                                        borderBottomColor: Colors[colorScheme].border,
                                                    }}
                                                    onPress={() => setPostponeTargetKey(item.key)}
                                                    activeOpacity={0.8}
                                                >
                                                    <Ionicons
                                                        name={selected ? 'radio-button-on' : 'radio-button-off'}
                                                        size={22}
                                                        color={selected ? (gymColor || '#1a5276') : Colors[colorScheme].icon}
                                                    />
                                                    <View style={{ flex: 1 }}>
                                                        <Text style={{ color: Colors[colorScheme].text, fontSize: 15, fontWeight: '700' }}>
                                                            {item.title}
                                                        </Text>
                                                        <Text style={{ color: Colors[colorScheme].icon, fontSize: 12, marginTop: 2 }}>
                                                            {item.subtitle}
                                                        </Text>
                                                    </View>
                                                </TouchableOpacity>
                                            );
                                        })
                                    )}

                                    <Text style={[dynamicStyles.creditsLabel, { marginTop: 14 }]}>Días a posponer</Text>
                                    <View style={dynamicStyles.quickRow}>
                                        {[7, 14, 21, 30, 45, 60].map((days) => {
                                            const selected = String(days) === String(postponeDays);
                                            return (
                                                <TouchableOpacity
                                                    key={days}
                                                    style={[
                                                        dynamicStyles.quickChip,
                                                        {
                                                            backgroundColor: selected
                                                                ? (gymColor || '#1a5276')
                                                                : Colors[colorScheme].cardBackground,
                                                            borderWidth: 1,
                                                            borderColor: selected
                                                                ? (gymColor || '#1a5276')
                                                                : Colors[colorScheme].border,
                                                        },
                                                    ]}
                                                    onPress={() => setPostponeDays(String(days))}
                                                >
                                                    <Text
                                                        style={[
                                                            dynamicStyles.quickChipText,
                                                            !selected && { color: Colors[colorScheme].text },
                                                        ]}
                                                    >
                                                        +{days}d
                                                    </Text>
                                                </TouchableOpacity>
                                            );
                                        })}
                                    </View>
                                    <TextInput
                                        style={dynamicStyles.creditsInput}
                                        value={postponeDays}
                                        onChangeText={setPostponeDays}
                                        placeholder="O ingresá otra cantidad de días"
                                        placeholderTextColor={Colors[colorScheme].icon}
                                        keyboardType="numeric"
                                    />

                                    <TouchableOpacity
                                        style={[
                                            dynamicStyles.creditsPrimaryBtn,
                                            {
                                                backgroundColor: gymColor || '#1a5276',
                                                marginTop: 16,
                                                opacity: postponeSubmitting || !postponeTargetKey ? 0.7 : 1,
                                            },
                                        ]}
                                        onPress={handlePostponeVencimientos}
                                        disabled={postponeSubmitting || !postponeTargetKey}
                                        activeOpacity={0.85}
                                    >
                                        {postponeSubmitting ? (
                                            <GymLogoSpinner size="small" color="#fff" />
                                        ) : (
                                            <>
                                                <Ionicons name="time-outline" size={18} color="#fff" />
                                                <Text style={dynamicStyles.creditsPrimaryBtnText}>
                                                    Posponer {postponeDays || 0} día(s)
                                                </Text>
                                            </>
                                        )}
                                    </TouchableOpacity>
                                </View>
                            )}
                        </ScrollView>
                    </View>
                </KeyboardAwareSheet>
                {['creditsClassType', 'massEnrollClassType'].includes(activeModal) && getModalConfig && (
                    <FilterModal
                        embedded
                        visible
                        onClose={() => setActiveModal(null)}
                        onSelect={(id) => { getModalConfig.onSelect(id); setActiveModal(null); }}
                        title={getModalConfig.title}
                        options={getModalConfig.options}
                        selectedValue={getModalConfig.selectedValue}
                        theme={{ colors: Colors[colorScheme], gymColor }}
                    />
                )}
                <CustomAlert
                    inline
                    visible={alertInfo.visible}
                    title={alertInfo.title}
                    message={alertInfo.message}
                    buttons={alertInfo.buttons}
                    onClose={() => setAlertInfo((prev) => ({ ...prev, visible: false }))}
                    gymColor={gymColor}
                />
                </View>
            </Modal>

            <SheetDatePicker
                visible={datePickerConfig.visible}
                value={datePickerConfig.currentValue}
                title="Seleccionar Fecha"
                gymColor={gymColor}
                onClose={closeDatePicker}
                onConfirm={confirmSheetDate}
            />

            {getModalConfig && !showAddFormModal && !showEditFormModal && !creditsModalVisible && (
                <FilterModal
                    visible={!!activeModal}
                    onClose={() => setActiveModal(null)}
                    onSelect={(id) => { getModalConfig.onSelect(id); setActiveModal(null); }}
                    title={getModalConfig.title}
                    options={getModalConfig.options}
                    selectedValue={getModalConfig.selectedValue}
                    theme={{ colors: Colors[colorScheme], gymColor }}
                />
            )}
            <QrScannerModal visible={isScannerVisible} onClose={() => setScannerVisible(false)} onBarcodeScanned={handleGeneralScan} />  
            <ReceptionQrModal visible={isReceptionQrVisible} onClose={() => setIsReceptionQrVisible(false)} gymColor={gymColor} />
            <OrdenMedicaAdminModal visible={!!selectedMedicalOrderClient} onClose={() => setSelectedMedicalOrderClient(null)} client={selectedMedicalOrderClient} gymColor={gymColor} />
            
            <ClientStatsModal 
                visible={!!selectedClientForStats} 
                onClose={() => setSelectedClientForStats(null)} 
                gymColor={gymColor} 
                apiClient={apiClient} 
                userId={selectedClientForStats?._id} 
                userName={`${selectedClientForStats?.nombre || ''} ${selectedClientForStats?.apellido || ''}`} 
            />

            <ProfesorReviewsModal 
                visible={!!selectedProfesorForReviews} 
                onClose={() => setSelectedProfesorForReviews(null)} 
                gymColor={gymColor} 
                apiClient={apiClient} 
                profesorId={selectedProfesorForReviews?._id} 
                profesorName={`${selectedProfesorForReviews?.nombre || ''} ${selectedProfesorForReviews?.apellido || ''}`} 
            />

            {!showAddFormModal && !showEditFormModal && !creditsModalVisible && !billingModalVisible && (
                <CustomAlert
                    visible={alertInfo.visible}
                    title={alertInfo.title}
                    message={alertInfo.message}
                    buttons={alertInfo.buttons}
                    onClose={() => setAlertInfo((prev) => ({ ...prev, visible: false }))}
                    gymColor={gymColor}
                />
            )}

        </ThemedView>
    );
}

// Roles a user can hold. A user may combine several (e.g. admin + profesor).
const ROLE_OPTIONS = [
    { id: 'cliente', label: 'Cliente' },
    { id: 'profesor', label: 'Profesional' },
    { id: 'admin', label: 'Admin' },
];

// Toggle a role in the list; never allow an empty role list (a user needs at least one role).
const toggleRoleSelection = (current, role) => {
    const list = Array.isArray(current) ? current : [];
    if (list.includes(role)) {
        return list.length > 1 ? list.filter((r) => r !== role) : list;
    }
    return [...list, role];
};

const getStyles = (colorScheme, gymColor) => StyleSheet.create({
    
    modalOverlayWrapper: { ...StyleSheet.absoluteFillObject, zIndex: 1000, },
    container: { flex: 1 },
    headerContainer: {
        backgroundColor: gymColor,
        paddingVertical: 18,
        paddingHorizontal: 20,
        alignItems: 'center',
        borderBottomLeftRadius: 20,
        borderBottomRightRadius: 20,
        marginBottom: 12,
        elevation: 4,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.15,
        shadowRadius: 4
    },
    headerTitle: { fontSize: 18, fontWeight: 'bold', color: '#fff', },
    centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
    
    toggleStatsButton: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', paddingVertical: 8, backgroundColor: Colors[colorScheme].background, borderBottomWidth: 1, borderBottomColor: Colors[colorScheme].border, },
    toggleStatsText: { fontSize: 14, color: Colors[colorScheme].text, fontWeight: '600', marginRight: 5, },

    statsContainer: { flexDirection: 'row', paddingHorizontal: 15, paddingTop: 15, justifyContent: 'space-between', gap: 12 },

    statCard: { backgroundColor: Colors[colorScheme].cardBackground, borderRadius: 14, padding: 14, elevation: 3, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, justifyContent: 'space-between', borderWidth: 1, borderColor: Colors[colorScheme].border },
    statHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
    statLabel: { fontSize: 11, color: Colors[colorScheme].icon, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5 },
    statContent: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
    iconCircle: { width: 32, height: 32, borderRadius: 16, justifyContent: 'center', alignItems: 'center' },
    statValue: { fontSize: 18, fontWeight: 'bold', letterSpacing: 0.5 },
    statAction: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4, paddingHorizontal: 8, borderRadius: 6, alignSelf: 'flex-start' },
    statActionText: { fontSize: 10, fontWeight: 'bold', marginRight: 4 },

    searchInputContainer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', margin: 15, height: 50, borderColor: Colors[colorScheme].border, borderWidth: 1, borderRadius: 10, paddingHorizontal: 15, backgroundColor: Colors[colorScheme].cardBackground, color: Colors[colorScheme].text, fontSize: 16 }, 
    searchInput: { height: 50, color: Colors[colorScheme].text, fontSize: 16 },
    searchIcon: { marginRight: 15, },
    card: { backgroundColor: Colors[colorScheme].cardBackground, borderRadius: 14, padding: 18, marginVertical: 6, marginHorizontal: 15, elevation: 2, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.1, shadowRadius: 3, borderWidth: 1, borderColor: Colors[colorScheme].border },
    inactiveCard: { opacity: 0.6, backgroundColor: Colors[colorScheme].background, },
    cardTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 5, },
    userInfo: { flex: 1, marginRight: 10 },
    cardTitle: { fontSize: 16, fontWeight: 'bold', color: Colors[colorScheme].text },
    cardSubtitle: { fontSize: 12, color: Colors[colorScheme].text, opacity: 0.7, marginTop: 2 },
    actionsContainer: { flexDirection: 'row', alignItems: 'center' },
    actionButton: { marginLeft: 12, },
    fab: { position: 'absolute', width: 60, height: 60, alignItems: 'center', justifyContent: 'center', right: 20, bottom: 20, backgroundColor: gymColor || '#1a5276', borderRadius: 30, elevation: 8,shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.2, shadowRadius: 1.41,  },
    emptyText: { textAlign: 'center', marginTop: 50, fontSize: 16 },
    roleBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, overflow: 'hidden' },
    roleText: { fontSize: 10, fontWeight: 'bold', textTransform: 'capitalize', color: '#000' },
    clienteBadge: { backgroundColor: '#e0f3ffff' },
    profesorBadge: { backgroundColor: '#d1e7dd' },
    adminBadge: { backgroundColor: '#eff7d3ff' },
    balanceBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, flexDirection: 'row', alignItems: 'center', },
    debtBadge: { backgroundColor: '#fdf2f2', borderColor: '#e74c3c', borderWidth: 1 },
    paidBadge: { backgroundColor: '#f0fdf4', borderColor: '#27ae60', borderWidth: 1 },
    creditBadge: { backgroundColor: '#eef6fc', borderColor: '#1a6fb5', borderWidth: 1 },
    balanceText: { fontSize: 10, fontWeight: 'bold' },
    creditsContainer: { flexDirection: 'row', flexWrap: 'wrap', paddingTop: 8, },
    creditChip: {
        backgroundColor: (gymColor || '#1a5276') + '15',
        borderRadius: 8,
        paddingHorizontal: 8,
        paddingVertical: 4,
        marginRight: 5,
        marginBottom: 4,
        borderWidth: 1,
        borderColor: (gymColor || '#1a5276') + '33',
    },
    creditText: { color: gymColor || '#1a5276', fontSize: 11, fontWeight: '700' },
    modalOverlay: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.5)' },
    modalView: { maxHeight: '92%', width: '100%', padding: 20, elevation: 5 },
    billingSheet: {
        width: '100%',
        height: '92%',
        maxHeight: '92%',
        overflow: 'hidden',
    },
    creditsRoot: { flex: 1, width: '100%', backgroundColor: Colors[colorScheme].background },
    creditsHeader: { flexDirection: 'row', alignItems: 'center', paddingVertical: 18, paddingHorizontal: 18 },
    creditsHeaderKicker: { color: '#fff', opacity: 0.8, fontSize: 12, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 4 },
    creditsHeaderTitle: { color: '#fff', fontSize: 20, fontWeight: '700' },
    creditsCloseBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' },
    creditsTabBar: {
        flexDirection: 'row',
        marginHorizontal: 12,
        marginTop: 12,
        marginBottom: 4,
        padding: 4,
        borderRadius: 12,
        backgroundColor: colorScheme === 'dark' ? '#1c1f20' : '#f4f6f7',
        borderWidth: 1,
        borderColor: Colors[colorScheme].border,
        gap: 4,
    },
    creditsTabBtn: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
        paddingVertical: 8,
        paddingHorizontal: 2,
        borderRadius: 10,
    },
    creditsTabText: { fontSize: 10, fontWeight: '700', color: Colors[colorScheme].text, textAlign: 'center' },
    creditsScroll: { padding: 14, paddingBottom: 36 },
    creditsCard: {
        backgroundColor: colorScheme === 'dark' ? '#1c1f20' : '#f4f6f7',
        borderRadius: 16,
        padding: 16,
        borderWidth: 1,
        borderColor: Colors[colorScheme].border,
        ...(Platform.OS === 'web' ? { overflow: 'visible' } : {}),
    },
    creditsCardTitle: { fontSize: 16, fontWeight: '700', color: Colors[colorScheme].text },
    creditsCardSub: { fontSize: 13, color: Colors[colorScheme].text, opacity: 0.6, marginTop: 4, marginBottom: 14 },
    creditsLabel: { fontSize: 12, fontWeight: '600', color: Colors[colorScheme].text, opacity: 0.7, marginBottom: 6 },
    creditsSelect: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        height: 48,
        borderColor: Colors[colorScheme].border,
        borderWidth: 1,
        borderRadius: 12,
        paddingHorizontal: 12,
        marginBottom: 14,
        backgroundColor: Colors[colorScheme].background,
    },
    creditsInput: {
        height: 48,
        borderColor: Colors[colorScheme].border,
        borderWidth: 1,
        borderRadius: 12,
        paddingHorizontal: 14,
        marginBottom: 14,
        color: Colors[colorScheme].text,
        fontSize: 15,
        backgroundColor: Colors[colorScheme].background,
    },
    creditsPrimaryBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        paddingVertical: 13,
        borderRadius: 12,
        marginTop: 4,
    },
    creditsPrimaryBtnText: { color: '#fff', fontWeight: '700', fontSize: 14 },
    creditsChipsWrap: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 12, gap: 6 },
    quickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
    quickChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999 },
    quickChipText: { color: '#fff', fontSize: 12, fontWeight: '700' },
    profileDateRow: { flexDirection: 'row', gap: 8, marginBottom: 0 },
    profileDatePart: { flex: 1, marginBottom: 0, textAlign: 'center' },
    profileDatePartWide: { flex: 1.4, marginBottom: 0, textAlign: 'center' },
    profileSwitchRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 12,
        borderTopWidth: 1,
        borderTopColor: Colors[colorScheme].border,
        marginTop: 4,
    },
    profileSwitchTitle: { fontSize: 14, fontWeight: '700', color: Colors[colorScheme].text, marginBottom: 2 },
    profileSwitchSub: { fontSize: 12, color: Colors[colorScheme].text, opacity: 0.55, lineHeight: 16 },
    profileBranchBox: {
        marginTop: 8,
        padding: 12,
        borderRadius: 12,
        backgroundColor: Colors[colorScheme].background,
        borderWidth: 1,
        borderColor: Colors[colorScheme].border,
    },
    profileBranchRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
    profileBranchText: { fontSize: 15, color: Colors[colorScheme].text, flex: 1 },
    centeredModalCard: {
        width: '100%',
        maxWidth: 520,
        maxHeight: '88%',
        backgroundColor: Colors[colorScheme].background,
        borderRadius: 20,
        overflow: 'hidden',
        elevation: 8,
        zIndex: 2,
    },
    closeButton: { position: 'absolute', top: 15, right: 15, zIndex: 10, },
    modalTitle: { fontSize: 20, fontWeight: 'bold', marginBottom: 20, textAlign: 'center', color: Colors[colorScheme].text, paddingTop: 10 },
    inputLabel: { fontSize: 14, marginBottom: 6, color: Colors[colorScheme].text, opacity: 0.8 },
    input: { height: 45, borderColor: Colors[colorScheme].border, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, marginBottom: 15, color: Colors[colorScheme].text, fontSize: 14, backgroundColor: Colors[colorScheme].background },
    modalActions: { marginTop: 20, flexDirection: 'row', justifyContent: 'center' },
    dateInputContainer: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 15 },
    dateInput: { borderWidth: 1, borderColor: Colors[colorScheme].border, padding: 12, borderRadius: 8, fontSize: 16, color: Colors[colorScheme].text, backgroundColor: Colors[colorScheme].background, textAlign: 'center', flex: 1, marginHorizontal: 4, },
    section: { marginBottom: 15, borderTopWidth: 1, borderTopColor: Colors[colorScheme].border, paddingTop: 15 },
    sectionTitle: { fontSize: 16, fontWeight: '600', marginBottom: 15, color: Colors[colorScheme].text },
    planItem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10, },
    planText: { fontSize: 14, color: Colors[colorScheme].text, flex: 1 },
    switchContainer: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 15, paddingVertical: 5 },
    weekDayContainer: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', marginBottom: 15 },
    dayChip: {
        paddingVertical: 8,
        paddingHorizontal: 10,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: Colors[colorScheme].border,
        margin: 4,
        backgroundColor: Colors[colorScheme].background,
    },
    dayChipSelected: { backgroundColor: gymColor || '#1a5276', borderColor: gymColor || '#1a5276' },
    roleChipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 4 },
    roleChip: {
        flexDirection: 'row', alignItems: 'center', gap: 6,
        paddingVertical: 8, paddingHorizontal: 12, borderRadius: 20,
        borderWidth: 1, borderColor: Colors[colorScheme].icon,
    },
    roleChipSelected: { backgroundColor: gymColor || '#1a5276', borderColor: gymColor || '#1a5276' },
    roleChipText: { fontSize: 13, fontWeight: '600', color: Colors[colorScheme].text },
    roleChipTextSelected: { color: '#fff' },
    dayChipText: { fontSize: 12, fontWeight: '600', color: Colors[colorScheme].text },
    dayChipTextSelected: { color: '#FFFFFF', fontWeight: '700' },
    slotItem: {
        padding: 14,
        marginTop: 10,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: Colors[colorScheme].border,
        backgroundColor: Colors[colorScheme].background,
    },
    slotItemSelected: { borderColor: gymColor || '#1a5276', backgroundColor: (gymColor || '#1a5276') + '12' },
    slotText: { textAlign: 'left', fontSize: 13, color: Colors[colorScheme].text, lineHeight: 18 },
    slotTextSelected: { textAlign: 'left', fontSize: 13, fontWeight: '700', color: gymColor || '#1a5276', lineHeight: 18 },
    switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 15, paddingVertical: 10, },
    buttonWrapper: { borderRadius: 8, overflow: 'hidden', marginTop: 10, },
    filterButton: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', height: 45, borderColor: Colors[colorScheme].border, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, marginBottom: 15, backgroundColor: Colors[colorScheme].background, },
    filterButtonText: { fontSize: 14, color: Colors[colorScheme].text, },
    counterContainer: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 15, backgroundColor: Colors[colorScheme].cardBackground, borderRadius: 8, elevation: 1, shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 2, borderWidth: 1, borderColor: Colors[colorScheme].border, height: 60},
    counterLabel: { fontSize: 12, color: Colors[colorScheme].text },
    counterText: { fontSize: 16, fontWeight: 'bold', color: Colors[colorScheme].text },
    overLimitText: { color: '#e74c3c' },
    upgradeButton: { flexDirection: 'row', alignItems: 'center', backgroundColor: gymColor, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 5, },
    upgradeButtonText: { color: '#fff', fontWeight: 'bold', marginLeft: 8, fontSize: 12 },
    fabScanner: { position: 'absolute', width: 60, height: 60, alignItems: 'center', justifyContent: 'center', right: 90, bottom: 20, backgroundColor:'#7f8c8d', borderRadius: 30, elevation: 8, },
    paseLibreContainer: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#00ce9bff', borderRadius: 4, paddingHorizontal: 8, paddingVertical: 4, marginTop: 6, alignSelf: 'flex-start', },
    paseLibreText: { color: '#fff', fontSize: 10, fontWeight: 'bold', marginLeft: 4, },
    dateFieldContainer: { marginBottom: 2 },
    dateInputTouchable: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        height: 48,
        backgroundColor: Colors[colorScheme].background,
        borderColor: Colors[colorScheme].border,
        borderWidth: 1,
        borderRadius: 12,
        paddingHorizontal: 12,
        width: '100%',
    },
    dateInputText: { fontSize: 15, color: Colors[colorScheme].text, flex: 1 },
    dateRowElevated: {
        zIndex: 40,
        position: 'relative',
        marginBottom: 8,
        ...(Platform.OS === 'web' ? { overflow: 'visible' } : {}),
    },
    creditsPrimaryBtnLow: {
        zIndex: 1,
        position: 'relative',
        elevation: 0,
    },
    row: { flexDirection: 'row', justifyContent: 'space-between', },
    iosPickerOverlay: { justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' },
    iosPickerContainer: { backgroundColor: Colors[colorScheme].background, borderTopLeftRadius: 15, borderTopRightRadius: 15, paddingBottom: 20, paddingHorizontal: 10 },
    iosPickerHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 15, borderBottomWidth: 1, borderBottomColor: Colors[colorScheme].border, marginBottom: 10, },

    // --- NUEVOS ESTILOS: TRANSFERENCIAS Y VISOR DE IMÁGENES ---
    button: { flex: 1, paddingVertical: 12, borderRadius: 5, alignItems: 'center', justifyContent: 'center' },
    cancelButton: { backgroundColor: '#6c757d' },
    buttonText: { color: '#fff', fontSize: 14, fontWeight: 'bold' },
    viewReceiptButton: { flexDirection: 'row', alignItems: 'center', padding: 10, backgroundColor: gymColor + '10', borderRadius: 5, alignSelf: 'flex-start' },
    
    imageViewerOverlay: { flex: 1, backgroundColor: '#000', justifyContent: 'center', alignItems: 'center' },
    imageViewerClose: { position: 'absolute', top: 40, right: 20, zIndex: 20 },
    imageViewerImage: { width: '100%', height: '80%' },
});

export default ManageClientsScreen;