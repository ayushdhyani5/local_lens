import api from './api';

export const getNotifications = async ({ page = 1, limit = 20, unread } = {}) => {
    const params = { page, limit };
    if (unread) params.unread = 'true';
    const res = await api.get('/notifications', { params });
    return res.data.data;
};

export const getUnreadCount = async () => {
    const res = await api.get('/notifications/unread-count');
    return res.data.data.unread;
};

export const markNotificationRead = async (id) => {
    const res = await api.patch(`/notifications/${id}/read`);
    return res.data.data;
};

export const markAllNotificationsRead = async () => {
    const res = await api.post('/notifications/read-all');
    return res.data.data;
};
