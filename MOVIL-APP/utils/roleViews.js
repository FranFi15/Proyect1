// Maps a user's roles to the app "views" (tab groups) they can open.
// A user can hold several roles (e.g. admin + profesor); each role grants one view.
// Priority decides the default view when the user has no saved preference.

export const VIEW_PRIORITY = ['admin', 'profesor', 'cliente'];

export const VIEW_GROUP = {
    admin: '(admin-tabs)',
    profesor: '(profesor-tabs)',
    cliente: '(tabs)',
};

export const VIEW_LABEL = {
    admin: 'Admin',
    profesor: 'Profesional',
    cliente: 'Cliente',
};

export const VIEW_ICON = {
    admin: 'shield-checkmark-outline',
    profesor: 'fitness-outline',
    cliente: 'person-outline',
};

export const getAvailableViews = (roles) => {
    const list = Array.isArray(roles) ? roles : [];
    const views = VIEW_PRIORITY.filter((view) => list.includes(view));
    // Users with no staff role are regular clients.
    return views.length > 0 ? views : ['cliente'];
};

export const resolveActiveView = (roles, preferredView) => {
    const available = getAvailableViews(roles);
    return available.includes(preferredView) ? preferredView : available[0];
};
