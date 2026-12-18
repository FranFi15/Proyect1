import React, { useState } from 'react';
import {
    View,
    Text,
    TouchableOpacity,
    Modal,
    Pressable,
    StyleSheet,
    useColorScheme,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../contexts/AuthContext';
import { Colors } from '@/constants/Colors';
import { ThemedText } from '@/components/ThemedText';
import { VIEW_ICON, VIEW_LABEL } from '../utils/roleViews';

// Renders a single "Cambiar vista" menu button that opens a modal to switch between
// the views the user is entitled to (e.g. Admin / Profesional / Cliente).
// Hidden for users with a single view.
export default function RoleViewSwitcher({ buttonStyle, textStyle, iconColor, accentColor }) {
    const { availableViews, activeView, setActiveView } = useAuth();
    const [visible, setVisible] = useState(false);
    const colorScheme = useColorScheme() ?? 'light';
    const colors = Colors[colorScheme];
    const accent = accentColor || '#1a5276';

    if (!availableViews || availableViews.length < 2) return null;

    const handleSelect = (view) => {
        setVisible(false);
        if (view !== activeView) {
            setActiveView(view);
        }
    };

    return (
        <>
            <TouchableOpacity style={buttonStyle} onPress={() => setVisible(true)} activeOpacity={0.7}>
                <Ionicons name="swap-horizontal-outline" size={24} color={iconColor} />
                <ThemedText style={textStyle}>Cambiar rol</ThemedText>
            </TouchableOpacity>

            <Modal
                visible={visible}
                transparent
                animationType="fade"
                onRequestClose={() => setVisible(false)}
            >
                <Pressable style={styles.backdrop} onPress={() => setVisible(false)}>
                    <Pressable
                        style={[
                            styles.card,
                            {
                                backgroundColor: colors.cardBackground,
                                borderColor: colorScheme === 'dark' ? '#333' : '#e5e7eb',
                            },
                        ]}
                        onPress={(e) => e.stopPropagation()}
                    >
                        <View style={styles.header}>
                            <View style={[styles.headerIconWrap, { backgroundColor: `${accent}18` }]}>
                                <Ionicons name="swap-horizontal" size={22} color={accent} />
                            </View>
                            <View style={{ flex: 1 }}>
                                <Text style={[styles.title, { color: colors.text }]}>Cambiar rol</Text>
                                <Text style={[styles.subtitle, { color: colors.icon }]}>
                                    Elegí con qué rol querés usar la app
                                </Text>
                            </View>
                            <TouchableOpacity onPress={() => setVisible(false)} hitSlop={10}>
                                <Ionicons name="close" size={22} color={colors.icon} />
                            </TouchableOpacity>
                        </View>

                        <View style={styles.optionsList}>
                            {availableViews.map((view) => {
                                const selected = view === activeView;
                                return (
                                    <TouchableOpacity
                                        key={view}
                                        style={[
                                            styles.optionRow,
                                            {
                                                borderColor: selected ? accent : (colorScheme === 'dark' ? '#333' : '#e5e7eb'),
                                                backgroundColor: selected ? `${accent}14` : 'transparent',
                                            },
                                        ]}
                                        onPress={() => handleSelect(view)}
                                        activeOpacity={0.75}
                                    >
                                        <View style={[styles.optionIcon, { backgroundColor: selected ? accent : `${colors.icon}18` }]}>
                                            <Ionicons
                                                name={VIEW_ICON[view]}
                                                size={20}
                                                color={selected ? '#fff' : colors.text}
                                            />
                                        </View>
                                        <View style={{ flex: 1 }}>
                                            <Text style={[styles.optionLabel, { color: colors.text }]}>
                                                {VIEW_LABEL[view]}
                                            </Text>
                                            {selected && (
                                                <Text style={[styles.optionSub, { color: accent }]}>
                                                    Vista actual
                                                </Text>
                                            )}
                                        </View>
                                        <Ionicons
                                            name={selected ? 'checkmark-circle' : 'chevron-forward'}
                                            size={20}
                                            color={selected ? accent : colors.icon}
                                        />
                                    </TouchableOpacity>
                                );
                            })}
                        </View>

                        <TouchableOpacity
                            style={[styles.cancelBtn, { borderColor: colorScheme === 'dark' ? '#333' : '#e5e7eb' }]}
                            onPress={() => setVisible(false)}
                            activeOpacity={0.75}
                        >
                            <Text style={[styles.cancelText, { color: colors.text }]}>Cancelar</Text>
                        </TouchableOpacity>
                    </Pressable>
                </Pressable>
            </Modal>
        </>
    );
}

const styles = StyleSheet.create({
    backdrop: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.5)',
        justifyContent: 'center',
        alignItems: 'center',
        padding: 20,
    },
    card: {
        width: '100%',
        maxWidth: 380,
        borderRadius: 18,
        padding: 18,
        borderWidth: 1,
        elevation: 8,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.2,
        shadowRadius: 12,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 16,
        gap: 12,
    },
    headerIconWrap: {
        width: 40,
        height: 40,
        borderRadius: 12,
        justifyContent: 'center',
        alignItems: 'center',
    },
    title: {
        fontSize: 17,
        fontWeight: '700',
    },
    subtitle: {
        fontSize: 13,
        marginTop: 2,
    },
    optionsList: {
        gap: 10,
    },
    optionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 12,
        borderRadius: 12,
        borderWidth: 1.5,
        gap: 12,
    },
    optionIcon: {
        width: 38,
        height: 38,
        borderRadius: 10,
        justifyContent: 'center',
        alignItems: 'center',
    },
    optionLabel: {
        fontSize: 15,
        fontWeight: '600',
    },
    optionSub: {
        fontSize: 12,
        fontWeight: '600',
        marginTop: 2,
    },
    cancelBtn: {
        marginTop: 14,
        paddingVertical: 11,
        borderRadius: 10,
        borderWidth: 1,
        alignItems: 'center',
    },
    cancelText: {
        fontSize: 14,
        fontWeight: '600',
    },
});
