import api from './api';

export const REPORT_REASONS = [
    { value: 'SPAM', label: 'Spam' },
    { value: 'MISINFORMATION', label: 'Misinformation' },
    { value: 'HARASSMENT', label: 'Harassment' },
    { value: 'HATE_SPEECH', label: 'Hate speech' },
    { value: 'INAPPROPRIATE_CONTENT', label: 'Inappropriate content' },
    { value: 'OUTDATED_INFO', label: 'Outdated info' },
    { value: 'OTHER', label: 'Other' },
];

export const reportPost = async (postId, { reason, description }) => {
    const res = await api.post(`/posts/${postId}/report`, { reason, description });
    return res.data.data;
};
