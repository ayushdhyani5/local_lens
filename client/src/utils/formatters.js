
export const CATEGORIES = [
    { value: 'ALERT', label: 'Alert', emoji: '🚨', color: 'var(--cat-alert)' },
    { value: 'TRAFFIC', label: 'Traffic', emoji: '🚧', color: 'var(--cat-traffic)' },
    { value: 'NEWS', label: 'News', emoji: '📰', color: 'var(--cat-news)' },
    { value: 'EVENT', label: 'Event', emoji: '📅', color: 'var(--cat-event)' },
    { value: 'ANNOUNCEMENT', label: 'Announcement', emoji: '📢', color: 'var(--cat-announcement)' },
    { value: 'LOST_FOUND', label: 'Lost & Found', emoji: '🐾', color: 'var(--cat-lost-found)' },
    { value: 'COMMUNITY', label: 'Community', emoji: '🏘️', color: 'var(--cat-community)' },
];

export const getCategory = (value) =>
    CATEGORIES.find((c) => c.value === value) || {
        value,
        label: value,
        emoji: '📌',
        color: 'var(--primary)',
    };

export const timeAgo = (date) => {
    const seconds = Math.floor((Date.now() - new Date(date).getTime()) / 1000);
    if (seconds < 60) return 'just now';
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} h ago`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `${days} d ago`;
    return new Date(date).toLocaleDateString();
};

export const formatDistance = (km) => {
    const n = Number(km);
    if (Number.isNaN(n)) return '';
    return n < 1 ? `${Math.round(n * 1000)} m away` : `${n.toFixed(1)} km away`;
};

const STATUS_LABELS = {
    ACTIVE: 'Live',
    FLAGGED: 'Under review',
    PENDING_REVIEW: 'Pending review',
    REMOVED: 'Removed',
    REJECTED: 'Rejected',
};

export const getPostStatus = (post) => {
    if (post.status === 'ACTIVE' && post.expires_at && new Date(post.expires_at) <= new Date()) {
        return { key: 'EXPIRED', label: 'Expired' };
    }
    return { key: post.status, label: STATUS_LABELS[post.status] || post.status };
};

export const toLocalInput = (value) => {
    const d = new Date(value);
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 16);
};