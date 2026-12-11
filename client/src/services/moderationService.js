import api from './api';

export const getFlaggedPosts = async ({ page = 1, limit = 10, ...filters } = {}) => {
    const res = await api.get('/moderation/posts/flagged', { params: { page, limit, ...filters } });
    return res.data.data;
};

export const updatePostStatus = async (postId, { status, reason, penalize_author = false }) => {
    const body = { status };
    if (reason) body.reason = reason;
    if (status !== 'ACTIVE') body.penalize_author = penalize_author;
    const res = await api.patch(`/moderation/posts/${postId}/status`, body);
    return res.data.data;
};

export const getReports = async ({ status = 'PENDING', page = 1, limit = 10, ...filters } = {}) => {
    const res = await api.get('/moderation/reports', { params: { status, page, limit, ...filters } });
    return res.data.data;
};

export const resolveReport = async (reportId, { status, reason, penalize_author = false }) => {
    const body = { status };
    if (reason) body.reason = reason;
    if (status === 'RESOLVED_REMOVED') body.penalize_author = penalize_author;
    const res = await api.patch(`/moderation/reports/${reportId}`, body);
    return res.data.data;
};

export const warnUser = async (userId, { points = 10, reason } = {}) => {
    const res = await api.post(`/moderation/users/${userId}/warn`, { points, reason });
    return res.data.data;
};

export const getUserWarnings = async (userId, { page = 1, limit = 10 } = {}) => {
    const res = await api.get(`/moderation/users/${userId}/warnings`, { params: { page, limit } });
    return res.data.data;
};

export const getWarnings = async ({ page = 1, limit = 20 } = {}) => {
    const res = await api.get('/moderation/warnings', { params: { page, limit } });
    return res.data.data;
};

export const reverseWarning = async (warningId) => {
    const res = await api.post(`/moderation/warnings/${warningId}/reverse`);
    return res.data.data;
};

export const getStats = async () => {
    const res = await api.get('/moderation/stats');
    return res.data.data;
};

export const getAuditLog = async ({ page = 1, limit = 20, ...filters } = {}) => {
    const res = await api.get('/moderation/audit', { params: { page, limit, ...filters } });
    return res.data.data;
};

export const suspendUser = async (userId, { reason, duration_hours = 72 } = {}) => {
    const res = await api.post(`/moderation/users/${userId}/suspension`, { reason, duration_hours });
    return res.data.data;
};

export const liftSuspension = async (userId) => {
    const res = await api.delete(`/moderation/users/${userId}/suspension`);
    return res.data.data;
};

export const getAppeals = async ({ status = 'PENDING', page = 1, limit = 10 } = {}) => {
    const res = await api.get('/moderation/appeals', { params: { status, page, limit } });
    return res.data.data;
};

export const decideAppeal = async (appealId, { decision, reason }) => {
    const res = await api.post(`/moderation/appeals/${appealId}/decision`, { decision, reason });
    return res.data.data;
};
