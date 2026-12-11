import api from './api';

export const getFlaggedPosts = async ({ page = 1, limit = 10 } = {}) => {
    const res = await api.get('/moderation/posts/flagged', { params: { page, limit } });
    return res.data.data;
};

export const updatePostStatus = async (postId, { status, penalize_author = false }) => {
    const body = status === 'ACTIVE' ? { status } : { status, penalize_author };
    const res = await api.patch(`/moderation/posts/${postId}/status`, body);
    return res.data.data;
};

export const getReports = async ({ status = 'PENDING', page = 1, limit = 10 } = {}) => {
    const res = await api.get('/moderation/reports', { params: { status, page, limit } });
    return res.data.data;
};

export const resolveReport = async (reportId, { status, penalize_author = false }) => {
    const body = status === 'RESOLVED_REMOVED' ? { status, penalize_author } : { status };
    const res = await api.patch(`/moderation/reports/${reportId}`, body);
    return res.data.data;
};

export const warnUser = async (userId, { points = 10, reason } = {}) => {
    const res = await api.post(`/moderation/users/${userId}/warn`, { points, reason });
    return res.data.data;
};

