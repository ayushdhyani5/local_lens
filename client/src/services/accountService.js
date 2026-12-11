import api from './api';

export const getModerationStatus = async () => {
    const res = await api.get('/account/moderation');
    return res.data.data;
};

export const getMyAppeals = async ({ page = 1, limit = 20 } = {}) => {
    const res = await api.get('/appeals/mine', { params: { page, limit } });
    return res.data.data;
};

export const submitAppeal = async (postId, { reason }) => {
    const res = await api.post(`/posts/${postId}/appeal`, { reason });
    return res.data.data;
};
