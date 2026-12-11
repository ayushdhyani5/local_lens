import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import {
    getNotifications,
    markNotificationRead,
    markAllNotificationsRead,
} from '../services/notificationService';
import { timeAgo } from '../utils/formatters';
import BackButton from '../components/common/BackButton';
import Pagination from '../components/common/Pagination';
import './Notifications.css';

const PAGE_SIZE = 15;

const TYPE_LABELS = {
    POST_APPROVED: 'Approved',
    POST_REJECTED: 'Not approved',
    POST_REMOVED: 'Removed',
    POST_RESTORED: 'Restored',
    POST_HELD: 'Under review',
    POST_REPORTED: 'Post reported',
    APPEAL_ACCEPTED: 'Appeal accepted',
    APPEAL_REJECTED: 'Appeal rejected',
    USER_WARNED: 'Warning',
    USER_SUSPENDED: 'Suspended',
    SUSPENSION_LIFTED: 'Suspension lifted',
};

function Notifications() {
    const queryClient = useQueryClient();
    const [page, setPage] = useState(1);
    const [unreadOnly, setUnreadOnly] = useState(false);
    const [busy, setBusy] = useState(false);

    const { data, isPending, isError, error, isFetching } = useQuery({
        queryKey: ['notifications', 'list', page, unreadOnly],
        queryFn: () => getNotifications({ page, limit: PAGE_SIZE, unread: unreadOnly || undefined }),
        placeholderData: keepPreviousData,
    });

    const notifications = data?.notifications ?? [];
    const pagination = data?.pagination;

    const invalidate = () => {
        queryClient.invalidateQueries({ queryKey: ['notifications'] });
    };

    const handleMarkRead = async (n) => {
        if (n.is_read) return;
        try {
            await markNotificationRead(n.id);
            invalidate();
        } catch {
            // non-fatal
        }
    };

    const handleMarkAll = async () => {
        setBusy(true);
        try {
            await markAllNotificationsRead();
            invalidate();
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="notifications">
            <div className="page-header">
                <BackButton />
                <h1>
                    <Bell size={20} /> Notifications
                </h1>
                <button
                    type="button"
                    className="notif-mark-all"
                    onClick={handleMarkAll}
                    disabled={busy}
                >
                    <CheckCheck size={15} /> Mark all read
                </button>
            </div>

            <div className="mod-filters" role="group" aria-label="Filter notifications">
                <button
                    type="button"
                    className={!unreadOnly ? 'active' : ''}
                    onClick={() => { setUnreadOnly(false); setPage(1); }}
                >
                    All
                </button>
                <button
                    type="button"
                    className={unreadOnly ? 'active' : ''}
                    onClick={() => { setUnreadOnly(true); setPage(1); }}
                >
                    Unread
                </button>
            </div>

            {isPending && <p className="mod-loading">Loading notifications…</p>}

            {isError && (
                <div className="mod-message error">{error.message || 'Could not load notifications.'}</div>
            )}

            {!isPending && !isError && notifications.length === 0 && (
                <div className="mod-empty">You're all caught up. No notifications.</div>
            )}

            {notifications.length > 0 && (
                <ul className="notif-list">
                    {notifications.map((n) => {
                        const inner = (
                            <>
                                <span className={`notif-dot ${n.is_read ? 'read' : ''}`} aria-hidden="true" />
                                <div className="notif-body">
                                    <div className="notif-top">
                                        <span className="notif-type">
                                            {TYPE_LABELS[n.type] || n.type}
                                        </span>
                                        <span className="notif-time">{timeAgo(n.created_at)}</span>
                                    </div>
                                    <strong className="notif-title">{n.title}</strong>
                                    <p className="notif-message">{n.message}</p>
                                    {n.post_title && (
                                        <span className="notif-post">Post: {n.post_title}</span>
                                    )}
                                </div>
                            </>
                        );

                        const cls = `notif-item ${n.is_read ? '' : 'unread'}`;
                        return (
                            <li key={n.id} className={cls} onClick={() => handleMarkRead(n)}>
                                {n.link ? (
                                    <Link to={n.link} className="notif-link" onClick={() => handleMarkRead(n)}>
                                        {inner}
                                    </Link>
                                ) : (
                                    inner
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}

            <Pagination pagination={pagination} onChange={setPage} disabled={isFetching} />
        </div>
    );
}

export default Notifications;
